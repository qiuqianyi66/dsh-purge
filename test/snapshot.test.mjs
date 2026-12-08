// test/snapshot.test.mjs — F1 快照模块的单测（有牙齿）
// 跑法：D:\nodejs24\node.exe --test test/snapshot.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

import {
  createSnapshot,
  listSnapshots,
  pruneSnapshots,
  verifySnapshot,
  snapshotRoot,
  makeSnapshotId,
} from "../lib/snapshot.js";

async function tmpHome(label) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `dshp-snap-${label}-`));
  return dir;
}

async function writeFiles(home, map) {
  const made = [];
  for (const [name, content] of Object.entries(map)) {
    const fp = path.join(home, name);
    await fs.mkdir(path.dirname(fp), { recursive: true });
    await fs.writeFile(fp, content, "utf8");
    made.push(fp);
  }
  return made;
}

const sha = (s) => createHash("sha256").update(s).digest("hex");

test("建快照：清单哈希与原件一致，存档名不冲突", async () => {
  const home = await tmpHome("basic");
  const files = await writeFiles(home, {
    "a/one.js": "AAA",
    "b/one.js": "BBB", // 同名不同目录，必须不互相覆盖
    "c/three.js": "CCC",
  });

  const r = await createSnapshot({ dshHome: home, files, reason: "apply", version: "1.2.15", keep: 5 });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.fileCount, 3);

  const manifest = JSON.parse(await fs.readFile(path.join(r.dir, "manifest.json"), "utf8"));
  assert.equal(manifest.files.length, 3);
  assert.equal(new Set(manifest.files.map((f) => f.stored)).size, 3, "存档名必须唯一");

  const byPath = new Map(manifest.files.map((f) => [f.path, f]));
  assert.equal(byPath.get(files[0]).sha256, sha("AAA"));
  assert.equal(byPath.get(files[1]).sha256, sha("BBB"));
  assert.equal(byPath.get(files[2]).sha256, sha("CCC"));

  const v = await verifySnapshot({ dshHome: home, id: r.id });
  assert.equal(v.ok, true, JSON.stringify(v.bad));
});

test("两代并存：按新→旧排序，互不覆盖", async () => {
  const home = await tmpHome("two");
  const files = await writeFiles(home, { "x.js": "v1" });
  const a = await createSnapshot({ dshHome: home, files, version: "1.2.15" });
  await fs.writeFile(files[0], "v2", "utf8");
  const b = await createSnapshot({ dshHome: home, files, version: "1.2.15" });

  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.notEqual(a.id, b.id);

  const list = await listSnapshots({ dshHome: home });
  assert.equal(list.length, 2);
  assert.equal(list[0].id, b.id, "最新在前");

  // 第一代里存的仍然是 v1 的哈希
  const m1 = JSON.parse(await fs.readFile(path.join(a.dir, "manifest.json"), "utf8"));
  assert.equal(m1.files[0].sha256, sha("v1"));
});

test("滚动清理：keep=1 删最旧，最新一份仍可校验", async () => {
  const home = await tmpHome("prune");
  const files = await writeFiles(home, { "x.js": "v1" });
  const a = await createSnapshot({ dshHome: home, files, prune: false });
  await fs.writeFile(files[0], "v2", "utf8");
  const b = await createSnapshot({ dshHome: home, files, prune: false });
  assert.notEqual(a.id, b.id);

  const pruned = await pruneSnapshots({ dshHome: home, keep: 1 });
  assert.deepEqual(pruned.removed, [a.id]);

  const list = await listSnapshots({ dshHome: home });
  assert.equal(list.length, 1);
  assert.equal(list[0].id, b.id);
  const v = await verifySnapshot({ dshHome: home, id: b.id });
  assert.equal(v.ok, true);
});

test("字节上限：只留最新一份，不出现刚建就被删", async () => {
  const home = await tmpHome("bytes");
  const files = await writeFiles(home, { "x.js": "0123456789" });
  const a = await createSnapshot({ dshHome: home, files, prune: false });
  const b = await createSnapshot({ dshHome: home, files, prune: false });
  assert.equal(b.ok, true);

  const pruned = await pruneSnapshots({ dshHome: home, keep: 5, maxBytes: 1 });
  assert.deepEqual(pruned.removed, [a.id]);

  const list = await listSnapshots({ dshHome: home });
  assert.equal(list.length, 1, "超过字节上限时也要保留最新一份");
  assert.equal(list[0].id, b.id);
  assert.ok(!list.some((s) => s.id === a.id));
});

test("写失败不留半份：第 2 个文件复制抛错，目录不出现、上一代不动", async () => {
  const home = await tmpHome("fail");
  const files = await writeFiles(home, { "a.js": "A", "b.js": "B" });
  const first = await createSnapshot({ dshHome: home, files, prune: false });

  let copied = 0;
  const io = {
    copyFile: async (src, dst, flags) => {
      copied += 1;
      if (copied === 2) throw new Error("EBUSY: injected");
      return fs.copyFile(src, dst, flags);
    },
  };
  const bad = await createSnapshot({ dshHome: home, files, prune: false, io });
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, "snapshot_failed");

  const list = await listSnapshots({ dshHome: home });
  assert.equal(list.length, 1, "失败不能多出一份");
  assert.equal(list[0].id, first.id);

  const root = snapshotRoot(home);
  const names = await fs.readdir(root);
  assert.equal(names.filter((n) => n.startsWith(".")).length, 0, "临时目录必须清干净");
});

test("输入不存在：不建空目录", async () => {
  const home = await tmpHome("empty");
  const r = await createSnapshot({ dshHome: home, files: [path.join(home, "nope.js")] });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "no_input_files");
  const root = snapshotRoot(home);
  const list = await listSnapshots({ dshHome: home }).catch(() => []);
  assert.equal(list.length, 0);
  const dirExists = await fs.stat(root).then(() => true).catch(() => false);
  if (dirExists) {
    const names = await fs.readdir(root);
    assert.equal(names.length, 0, "不能留空快照目录");
  }
});

test("版本号进目录名要安全：空格/括号/斜杠都不得带进去", async () => {
  const home = await tmpHome("ver");
  const files = await writeFiles(home, { "x.js": "X" });
  const r = await createSnapshot({ dshHome: home, files, version: "1.2.15 (rc.5)/beta" });
  assert.equal(r.ok, true);
  assert.match(path.basename(r.dir), /^[0-9]{8}-[0-9]{6}-[0-9A-Za-z._-]+$/, path.basename(r.dir));
  assert.ok(!/[ ()/]/.test(path.basename(r.dir)));
});

test("篡改检测：改一个字节必须报 hash_mismatch", async () => {
  const home = await tmpHome("tamper");
  const files = await writeFiles(home, { "x.js": "ORIGINAL" });
  const r = await createSnapshot({ dshHome: home, files });

  const manifest = JSON.parse(await fs.readFile(path.join(r.dir, "manifest.json"), "utf8"));
  const stored = path.join(r.dir, manifest.files[0].stored);
  await fs.writeFile(stored, "TAMPERED", "utf8");

  const v = await verifySnapshot({ dshHome: home, id: r.id });
  assert.equal(v.ok, false);
  assert.equal(v.bad[0].reason, "hash_mismatch");
});

test("id 生成：同一秒内重复调用要有稳定格式", () => {
  const id = makeSnapshotId(new Date("2026-12-06T21:37:53"), "1.2.15");
  assert.equal(id, "20261206-213753-1.2.15");
});
