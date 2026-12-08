// test/backup-hook.test.mjs — F1 第二刀：apply 前快照挂钩
// 跑法：D:\nodejs24\node.exe --test test/backup-hook.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { snapshotBeforeWrite, pluginVersion } from "../lib/backup-hook.js";
import { listSnapshots } from "../lib/snapshot.js";

async function tmp(label) {
  return fs.mkdtemp(path.join(os.tmpdir(), `dshp-hook-${label}-`));
}

test("没有可备份文件：返回 no_input_files，不建空快照", async () => {
  const home = await tmp("empty");
  const r = await snapshotBeforeWrite({
    dshHome: home,
    files: [path.join(home, "missing.js"), path.join(home, "also-missing.js")],
  });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "no_input_files");
  const list = await listSnapshots({ dshHome: home });
  assert.equal(list.length, 0);
});

test("目录不算文件：只快照真实文件", async () => {
  const home = await tmp("dir");
  const dir = path.join(home, "a-dir");
  await fs.mkdir(dir, { recursive: true });
  const fp = path.join(home, "real.js");
  await fs.writeFile(fp, "hello", "utf8");

  const r = await snapshotBeforeWrite({ dshHome: home, files: [dir, fp], version: "1.2.15" });
  assert.equal(r.ok, true);
  assert.equal(r.fileCount, 1);
  const m = await listSnapshots({ dshHome: home });
  assert.equal(m.length, 1);
  assert.equal(m[0].version, "1.2.15");
});

test("重复路径去重：同一文件只存一份", async () => {
  const home = await tmp("dup");
  const fp = path.join(home, "x.js");
  await fs.writeFile(fp, "x", "utf8");
  const r = await snapshotBeforeWrite({ dshHome: home, files: [fp, fp, fp] });
  assert.equal(r.ok, true);
  assert.equal(r.fileCount, 1);
});

test("两次写盘前挂钩 = 两代快照，内容各自冻结", async () => {
  const home = await tmp("gen");
  const fp = path.join(home, "host.js");
  await fs.writeFile(fp, "v1", "utf8");
  const a = await snapshotBeforeWrite({ dshHome: home, files: [fp], version: "1.2.15" });
  await fs.writeFile(fp, "v2", "utf8");
  const b = await snapshotBeforeWrite({ dshHome: home, files: [fp], version: "1.2.15" });

  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  const list = await listSnapshots({ dshHome: home });
  assert.equal(list.length, 2, "第二次写盘前必须再留一代");
});

test("插件版本可读；读不到不抛错", () => {
  const v = pluginVersion();
  assert.match(v, /^\d+\.\d+\.\d+/);
  const bad = pluginVersion(new URL("file:///definitely/not/here.json"));
  assert.equal(bad, "");
});

test("快照根建不出来：吞成 snapshot_exception，不向 apply 抛", async () => {
  const home = await tmp("boom");
  // 把 <home>/dsh-purge 占成文件，mkdir 必失败
  await fs.writeFile(path.join(home, "dsh-purge"), "not a dir", "utf8");
  const fp = path.join(home, "f.js");
  await fs.writeFile(fp, "x", "utf8");

  const r = await snapshotBeforeWrite({ dshHome: home, files: [fp] });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "snapshot_exception");
  assert.ok(r.error, "要带原始错误信息，便于 selfcheck 留痕");
});
