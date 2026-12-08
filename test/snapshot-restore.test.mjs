// test/snapshot-restore.test.mjs — F1 第三刀：单份快照回滚
// 跑法：D:\nodejs24\node.exe --test test/snapshot-restore.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

import { createSnapshot, snapshotRoot } from "../lib/snapshot.js";
import { planRestore, restoreSnapshot, inspectSnapshots } from "../lib/snapshot-restore.js";

const sha = (s) => createHash("sha256").update(s).digest("hex");

async function tmp(label) {
  return fs.mkdtemp(path.join(os.tmpdir(), `dshp-restore-${label}-`));
}

async function makeWorld(label) {
  const home = await tmp(label);
  const host = path.join(home, "host");
  await fs.mkdir(host, { recursive: true });
  const fp = path.join(host, "a.js");
  await fs.writeFile(fp, "v1", "utf8");
  const snap = await createSnapshot({ dshHome: home, files: [fp], version: "1.2.15" });
  assert.equal(snap.ok, true);
  return { home, host, fp, id: snap.id };
}

test("回滚：把 v2 写回 v1，并回报 before/after", async () => {
  const { home, fp, id } = await makeWorld("basic");
  await fs.writeFile(fp, "v2-changed", "utf8");

  const r = await restoreSnapshot({ dshHome: home, id });
  assert.equal(r.ok, true);
  assert.equal(r.restored.length, 1);
  assert.equal(r.restored[0].before, sha("v2-changed"));
  assert.equal(r.restored[0].after, sha("v1"));
  assert.equal(await fs.readFile(fp, "utf8"), "v1");
  assert.equal(r.needsRestart, true);
});

test("dryRun：只给计划，不动文件", async () => {
  const { home, fp, id } = await makeWorld("dry");
  await fs.writeFile(fp, "v2", "utf8");
  const r = await restoreSnapshot({ dshHome: home, id, dryRun: true });
  assert.equal(r.ok, true);
  assert.equal(r.dryRun, true);
  assert.equal(r.planned.length, 1);
  assert.equal(await fs.readFile(fp, "utf8"), "v2");
});

test("存储文件被篡改：整份拒绝，目标一个字不动", async () => {
  const { home, fp, id } = await makeWorld("tamper");
  const root = snapshotRoot(home);
  const stored = path.join(root, id, "f0001-a.js");
  await fs.writeFile(stored, "evil", "utf8");
  await fs.writeFile(fp, "v2", "utf8");

  const r = await restoreSnapshot({ dshHome: home, id });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "verify_failed");
  assert.equal(await fs.readFile(fp, "utf8"), "v2");
});

test("目标被删：回滚把它建回来", async () => {
  const { home, fp, id } = await makeWorld("gone");
  await fs.rm(fp);
  const r = await restoreSnapshot({ dshHome: home, id });
  assert.equal(r.ok, true);
  assert.equal(await fs.readFile(fp, "utf8"), "v1");
  assert.equal(r.restored[0].before, "");
});

test("only 过滤：只回滚点名的文件", async () => {
  const home = await tmp("only");
  const a = path.join(home, "a.js");
  const b = path.join(home, "b.js");
  await fs.writeFile(a, "a1", "utf8");
  await fs.writeFile(b, "b1", "utf8");
  const snap = await createSnapshot({ dshHome: home, files: [a, b] });
  await fs.writeFile(a, "a2", "utf8");
  await fs.writeFile(b, "b2", "utf8");

  const r = await restoreSnapshot({ dshHome: home, id: snap.id, only: [b] });
  assert.equal(r.ok, true);
  assert.equal(r.restored.length, 1);
  assert.equal(await fs.readFile(a, "utf8"), "a2");
  assert.equal(await fs.readFile(b, "utf8"), "b1");
});

test("manifest 坏掉 / id 不存在：拒绝且不猜", async () => {
  const home = await tmp("broken");
  const r1 = await restoreSnapshot({ dshHome: home, id: "nope" });
  assert.equal(r1.ok, false);
  assert.equal(r1.reason, "manifest_missing_or_broken");

  const r2 = await planRestore({ dshHome: home, id: "nope" });
  assert.equal(r2.ok, false);
});

test("维护区巡检：列表带 verified 标记，坏掉的一份不静默吞", async () => {
  const { home, id } = await makeWorld("inspect");
  const list = await inspectSnapshots({ dshHome: home });
  assert.equal(list.length, 1);
  assert.equal(list[0].id, id);
  assert.equal(list[0].verified, true);

  await fs.writeFile(path.join(snapshotRoot(home), id, "f0001-a.js"), "evil", "utf8");
  const after = await inspectSnapshots({ dshHome: home });
  assert.equal(after[0].verified, false);
  assert.equal(after[0].bad[0].reason, "hash_mismatch");
});

test("列表：创建原因保留、按时间倒序、校验原因单列", async () => {
  const home = await tmp("inspect");
  const host = path.join(home, "host");
  await fs.mkdir(host, { recursive: true });
  const fp = path.join(host, "a.js");
  await fs.writeFile(fp, "v1", "utf8");
  const a = await createSnapshot({ dshHome: home, files: [fp], reason: "apply", version: "1.2.15" });
  await fs.writeFile(fp, "v2", "utf8");
  const b = await createSnapshot({ dshHome: home, files: [fp], reason: "pre-restore", version: "1.2.15" });
  const list = await inspectSnapshots({ dshHome: home });
  assert.equal(list.length, 2);
  assert.equal(list[0].id, b.id);
  assert.equal(list[0].reason, "pre-restore");
  assert.equal(list[0].verified, true);
  assert.equal(list[0].verifyReason, "");
  assert.equal(list[1].reason, "apply");
});