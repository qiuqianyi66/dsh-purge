// lib/snapshot-restore.js — 单份快照回滚（F1 第三刀后端）
//
// 只做"从某一代快照把文件写回去"这一件事：
//   1. 先 verifySnapshot，任何一份存储文件 hash 不符就整份拒绝（不猜、不部分恢复）；
//   2. 目标路径只接受绝对路径，且不能落在快照根里（防 manifest 被改成自指）；
//   3. 逐文件走 `同目录 .tmp → write → rename`，并回报 before/after sha256；
//   4. dryRun 只算计划不落盘。
//
// 调用方职责：回滚前自己先 createSnapshot({reason:"restore"})，否则这次回滚不可撤销。

import fsp from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

import { snapshotRoot, verifySnapshot } from "./snapshot.js";

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

async function readManifest(dir) {
  try {
    const raw = await fsp.readFile(path.join(dir, "manifest.json"), "utf8");
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

function isInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * 只算计划：哪些文件会被写、当前是否存在。
 */
export async function planRestore(opts = {}) {
  const dshHome = String(opts.dshHome || "").trim();
  const id = String(opts.id || "").trim();
  if (!dshHome) return { ok: false, reason: "no_dsh_home" };
  if (!id) return { ok: false, reason: "no_snapshot_id" };

  const root = snapshotRoot(dshHome);
  const dir = path.join(root, id);
  const manifest = await readManifest(dir);
  if (!manifest) return { ok: false, reason: "manifest_missing_or_broken", id };

  const only = Array.isArray(opts.only) && opts.only.length ? new Set(opts.only.map((p) => path.resolve(p))) : null;
  const actions = [];
  const skipped = [];
  for (const f of manifest.files || []) {
    const target = path.resolve(String(f.path || ""));
    if (!f.path || !path.isAbsolute(String(f.path))) {
      skipped.push({ path: String(f.path || ""), reason: "unsafe_path" });
      continue;
    }
    if (isInside(target, root)) {
      skipped.push({ path: target, reason: "inside_snapshot_root" });
      continue;
    }
    if (only && !only.has(target)) continue;
    let exists = false;
    let currentSha = "";
    try {
      const cur = await fsp.readFile(target);
      exists = true;
      currentSha = sha256(cur);
    } catch {
      /* 目标不在：回滚应当把它建回来 */
    }
    actions.push({
      target,
      stored: f.stored,
      snapshotSha: f.sha256,
      exists,
      currentSha,
      changed: !exists || currentSha !== f.sha256,
    });
  }
  return { ok: true, id, dir, fileCount: actions.length, actions, skipped };
}

/**
 * 执行回滚。
 * @returns {Promise<{ok:boolean, id?:string, dryRun?:boolean, restored?:Array, failed?:Array, reason?:string}>}
 */
export async function restoreSnapshot(opts = {}) {
  const plan = await planRestore(opts);
  if (!plan.ok) return plan;

  const check = await verifySnapshot({ dshHome: opts.dshHome, id: plan.id });
  if (!check.ok) return { ok: false, id: plan.id, reason: "verify_failed", bad: check.bad };

  if (opts.dryRun) {
    return { ok: true, id: plan.id, dryRun: true, planned: plan.actions, skipped: plan.skipped };
  }

  const restored = [];
  const failed = [];
  for (const act of plan.actions) {
    const src = path.join(plan.dir, act.stored);
    const tmp = `${act.target}.dshp-restore.tmp-${process.pid}`;
    try {
      const buf = await fsp.readFile(src);
      const got = sha256(buf);
      if (got !== act.snapshotSha) {
        failed.push({ target: act.target, reason: "stored_hash_mismatch" });
        continue;
      }
      await fsp.mkdir(path.dirname(act.target), { recursive: true });
      await fsp.writeFile(tmp, buf);
      await fsp.rename(tmp, act.target);
      const after = sha256(await fsp.readFile(act.target));
      restored.push({
        target: act.target,
        before: act.currentSha || "",
        after,
        bytes: buf.length,
      });
    } catch (e) {
      await fsp.rm(tmp, { force: true }).catch(() => {});
      failed.push({ target: act.target, reason: "write_failed", error: String(e && e.message ? e.message : e) });
    }
  }

  return {
    ok: failed.length === 0,
    id: plan.id,
    restored,
    failed,
    skipped: plan.skipped,
    needsRestart: restored.length > 0,
  };
}

/** 维护区用：快照列表 + 每份占用/校验状态（只读）。 */
export async function inspectSnapshots(opts = {}) {
  const { listSnapshots } = await import("./snapshot.js");
  const list = await listSnapshots({ dshHome: opts.dshHome });
  const out = [];
  for (const s of list) {
    const v = await verifySnapshot({ dshHome: opts.dshHome, id: s.id });
    out.push({ ...s, verified: Boolean(v.ok), bad: v.bad || [], verifyReason: v.reason || "" });
  }
  return out;
}
