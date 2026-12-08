// lib/snapshot.js — 备份代际（F1 第一刀）
//
// 现状问题：core.backupAll 只在 `<file>.dshpurge.bak` 不存在时创建，之后永不刷新。
// 于是"备份"实际是"第一次打补丁前"，连着改两次就回不到中间态，宿主升级后这份还可能过期。
//
// 本模块只做一件事：在写盘前把目标文件复制成**带时间戳、带清单、可校验**的一代快照。
// 不参与补丁命中判定，不改 apply 流程，不被 import 时不产生任何副作用。
//
// 目录：`$DSH_HOME/dsh-purge/snapshots/<yyyyMMdd-HHmmss>-<version>/`
//   manifest.json   清单（原件绝对路径 / 存档名 / sha256 / size / mtime）
//   f0001-<base>    存档本体（按序号前缀避免同名冲突）
//
// 约束：
//   · 先写临时目录、写完 manifest 再改名，失败不留半份；
//   · 保留份数与总字节双上限，超限按最旧滚动删；
//   · 永不覆盖已有快照（目录名冲突时加序号）。

import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

export const SNAPSHOT_DIR = "snapshots";
export const SNAPSHOT_TOOL = "dsh-purge/snapshot@1";
export const DEFAULT_KEEP = 5;
export const DEFAULT_MAX_BYTES = 2 * 1024 * 1024 * 1024;

export function snapshotRoot(dshHome) {
  return path.join(String(dshHome || ""), "dsh-purge", SNAPSHOT_DIR);
}

function pad(n, w = 2) {
  return String(n).padStart(w, "0");
}

function safeVersion(version) {
  const raw = String(version || "").trim();
  if (!raw) return "unknown";
  return raw.replace(/[^0-9A-Za-z._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "unknown";
}

/** 快照 id：本地时间，便于人读；排序即时间顺序。 */
export function makeSnapshotId(now = new Date(), version = "") {
  const d = now instanceof Date ? now : new Date(now);
  const stamp = [
    d.getFullYear(),
    pad(d.getMonth() + 1),
    pad(d.getDate()),
  ].join("") + "-" + [pad(d.getHours()), pad(d.getMinutes()), pad(d.getSeconds())].join("");
  return `${stamp}-${safeVersion(version)}`;
}

async function sha256File(fp) {
  const buf = await fs.readFile(fp);
  return createHash("sha256").update(buf).digest("hex");
}

async function dirSize(dir) {
  let total = 0;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const fp = path.join(dir, e.name);
    if (e.isDirectory()) total += await dirSize(fp);
    else if (e.isFile()) total += (await fs.stat(fp)).size;
  }
  return total;
}

/**
 * 建一代快照。
 * @param {object} opts
 * @param {string} opts.dshHome   DSH home（快照根在 <dshHome>/dsh-purge/snapshots）
 * @param {string[]} opts.files   要备份的绝对路径；不存在的跳过
 * @param {string} [opts.reason]  apply / revert / uninstall / update / manual
 * @param {string} [opts.version] 插件或宿主版本，只用于目录名与清单
 * @param {string} [opts.hostVersion]
 * @param {number} [opts.keep]
 * @param {number} [opts.maxBytes]
 * @param {boolean} [opts.prune]  默认 true
 * @param {object} [opts.io]      测试注入：{ copyFile, writeFile, rename }
 */
export async function createSnapshot(opts = {}) {
  const io = opts.io || {};
  const copyFile = io.copyFile || fs.copyFile;
  const writeFile = io.writeFile || fs.writeFile;
  const rename = io.rename || fs.rename;

  const dshHome = String(opts.dshHome || "").trim();
  if (!dshHome) return { ok: false, reason: "no_dsh_home" };

  const wanted = Array.isArray(opts.files) ? opts.files.filter((f) => typeof f === "string" && f) : [];
  if (!wanted.length) return { ok: false, reason: "no_input_files" };

  const root = snapshotRoot(dshHome);
  await fs.mkdir(root, { recursive: true });

  // 先挑出真实存在的文件；全部不存在就不建空目录。
  const present = [];
  for (const fp of wanted) {
    try {
      const st = await fs.stat(fp);
      if (st.isFile()) present.push({ fp, size: st.size, mtimeMs: st.mtimeMs });
    } catch {
      /* ENOENT：跳过，清单里记 skipped */
    }
  }
  if (!present.length) return { ok: false, reason: "no_input_files", skipped: wanted.length };

  const baseId = makeSnapshotId(new Date(), opts.version);
  let id = baseId;
  for (let i = 2; i < 100; i += 1) {
    if (!(await exists(path.join(root, id)))) break;
    id = `${baseId}-${i}`;
  }

  const finalDir = path.join(root, id);
  const tmpDir = path.join(root, `.${id}.tmp-${process.pid}-${Math.random().toString(16).slice(2, 8)}`);
  await fs.mkdir(tmpDir, { recursive: false });

  const entries = [];
  try {
    for (let i = 0; i < present.length; i += 1) {
      const item = present[i];
      const stored = `f${String(i + 1).padStart(4, "0")}-${path.basename(item.fp)}`;
      await copyFile(item.fp, path.join(tmpDir, stored));
      entries.push({
        path: item.fp,
        stored,
        sha256: await sha256File(path.join(tmpDir, stored)),
        size: item.size,
        mtimeMs: Math.round(item.mtimeMs),
      });
    }

    const manifest = {
      tool: SNAPSHOT_TOOL,
      id,
      createdAt: new Date().toISOString(),
      reason: String(opts.reason || "apply"),
      version: String(opts.version || ""),
      hostVersion: String(opts.hostVersion || ""),
      fileCount: entries.length,
      totalBytes: entries.reduce((n, e) => n + e.size, 0),
      skipped: wanted.length - present.length,
      files: entries,
    };
    await writeFile(path.join(tmpDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");

    try {
      await rename(tmpDir, finalDir);
    } catch (e) {
      // 目标目录已存在（并发建同一秒）时换后缀重试一次。
      if (e && (e.code === "EEXIST" || e.code === "EPERM" || e.code === "EACCES")) {
        id = `${baseId}-${Date.now().toString(36)}`;
        await rename(tmpDir, path.join(root, id));
      } else {
        throw e;
      }
    }

    const result = { ok: true, id, dir: path.join(root, id), fileCount: entries.length, skipped: wanted.length - present.length, manifest };
    if (opts.prune === false) return result;

    const pruned = await pruneSnapshots({
      dshHome,
      keep: opts.keep,
      maxBytes: opts.maxBytes,
      protectedId: id,
    });
    return { ...result, pruned };
  } catch (e) {
    // 失败清理：绝不留半份，也不动上一代。
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    return { ok: false, reason: "snapshot_failed", error: String(e && e.message ? e.message : e), id };
  }
}

async function exists(fp) {
  try {
    await fs.stat(fp);
    return true;
  } catch {
    return false;
  }
}

/** 读一份 manifest；坏掉返回 null（调用方决定是跳过还是报错）。 */
async function readManifest(dir) {
  try {
    const raw = await fs.readFile(path.join(dir, "manifest.json"), "utf8");
    const m = JSON.parse(raw);
    if (!m || !Array.isArray(m.files)) return null;
    return m;
  } catch {
    return null;
  }
}

/** 列出快照，按新→旧。坏 manifest 的目录仍然列出，标 broken，不静默吞掉。 */
export async function listSnapshots(opts = {}) {
  const root = snapshotRoot(opts.dshHome);
  let names = [];
  try {
    names = await fs.readdir(root);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    if (name.startsWith(".")) continue; // 临时目录
    const dir = path.join(root, name);
    let st;
    try {
      st = await fs.stat(dir);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;
    const manifest = await readManifest(dir);
    let bytes = 0;
    try {
      bytes = await dirSize(dir);
    } catch {
      bytes = 0;
    }
    out.push({
      id: name,
      dir,
      createdAt: manifest?.createdAt || st.mtime.toISOString(),
      reason: manifest?.reason || "",
      version: manifest?.version || "",
      hostVersion: manifest?.hostVersion || "",
      fileCount: manifest?.fileCount ?? null,
      totalBytes: manifest?.totalBytes ?? null,
      bytes,
      broken: !manifest,
    });
  }
  out.sort((a, b) => String(b.id).localeCompare(String(a.id)));
  return out;
}

/**
 * 滚动清理：保留 keep 份且总字节不超 maxBytes。
 * 最新一份永远保留（哪怕它自己就超上限），否则会出现"刚建就被删"。
 */
export async function pruneSnapshots(opts = {}) {
  const keep = Number.isFinite(opts.keep) && opts.keep > 0 ? Math.floor(opts.keep) : DEFAULT_KEEP;
  const maxBytes = Number.isFinite(opts.maxBytes) && opts.maxBytes > 0 ? Math.floor(opts.maxBytes) : DEFAULT_MAX_BYTES;
  const list = await listSnapshots({ dshHome: opts.dshHome });
  if (!list.length) return { removed: [], kept: 0 };

  const newest = opts.protectedId || list[0].id;
  const removed = [];
  let total = list.reduce((n, s) => n + (s.bytes || 0), 0);

  for (let i = 0; i < list.length; i += 1) {
    const s = list[i];
    const beyondCount = i >= keep;
    const beyondBytes = total > maxBytes;
    if (!beyondCount && !beyondBytes) continue;
    if (s.id === newest) continue;
    await fs.rm(s.dir, { recursive: true, force: true });
    total -= s.bytes || 0;
    removed.push(s.id);
  }
  return { removed, kept: list.length - removed.length };
}

/** 校验一份快照：逐文件重算 sha256，比对 manifest。 */
export async function verifySnapshot(opts = {}) {
  const root = snapshotRoot(opts.dshHome);
  const dir = path.join(root, String(opts.id || ""));
  const manifest = await readManifest(dir);
  if (!manifest) return { ok: false, reason: "manifest_missing_or_broken" };
  const bad = [];
  for (const f of manifest.files) {
    const fp = path.join(dir, f.stored);
    try {
      const hash = await sha256File(fp);
      if (hash !== f.sha256) bad.push({ stored: f.stored, reason: "hash_mismatch" });
    } catch {
      bad.push({ stored: f.stored, reason: "missing" });
    }
  }
  return { ok: bad.length === 0, id: manifest.id, fileCount: manifest.fileCount, bad };
}
