/**
 * 备份清点（lib/backup-inventory.js）。
 *
 * 牙齿在哪：
 *   - 三个数（个数 / 字节 / 目录数）必须同时对，只对一个是假绿
 *   - 「过期」判定必须真的看本体在不在，不能一律为 0
 *   - 非 .dshpurge.bak 的文件、嵌套 node_modules 必须不计入，否则数字虚高
 *   - BAK_SUFFIX 必须与 core.js 写盘用的后缀字面量一致，改一边这条就红
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { summarizeBackups, BAK_SUFFIX } from "../lib/backup-inventory.js";

function tmpTree() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "purge-bak-"));
}

test("三个数一起对，且能识别本体已不在的过期备份", () => {
  const root = tmpTree();
  try {
    const a = path.join(root, "pkg-a", "lib");
    const b = path.join(root, "pkg-b");
    fs.mkdirSync(a, { recursive: true });
    fs.mkdirSync(b, { recursive: true });

    // 两个有效备份（本体还在）
    for (const [dir, name, len] of [[a, "x.js", 100], [b, "y.js", 50]]) {
      const fp = path.join(dir, name);
      fs.writeFileSync(fp, "patched");
      fs.writeFileSync(fp + BAK_SUFFIX, "b".repeat(len));
    }
    // 一个过期备份（本体已删）
    fs.writeFileSync(path.join(a, "gone.js" + BAK_SUFFIX), "c".repeat(10));
    // 干扰项：非 bak 后缀 + 嵌套 node_modules 里的 bak
    fs.writeFileSync(path.join(a, "noise.txt"), "n".repeat(999));
    const nm = path.join(root, "node_modules", "dep");
    fs.mkdirSync(nm, { recursive: true });
    fs.writeFileSync(path.join(nm, "z.js" + BAK_SUFFIX), "d".repeat(777));

    const r = summarizeBackups(root);
    assert.equal(r.count, 3, "只数 .dshpurge.bak，且跳过 node_modules");
    assert.equal(r.bytes, 160, "100 + 50 + 10 字节");
    assert.equal(r.bundles, 2, "分布在 2 个目录");
    assert.equal(r.stale, 1, "本体已不在的那个算过期");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("目录不存在 / 参数为空时返回零值，不抛错", () => {
  for (const v of [null, undefined, "", path.join(os.tmpdir(), "definitely-not-there-" + Date.now())]) {
    const r = summarizeBackups(v);
    assert.equal(r.count, 0);
    assert.equal(r.bytes, 0);
    assert.equal(r.bundles, 0);
    assert.equal(r.stale, 0);
  }
});

test("BAK_SUFFIX 与 core.js 写盘用的后缀字面量一致", () => {
  const coreSrc = fs.readFileSync(new URL("../lib/core.js", import.meta.url), "utf8");
  assert.ok(
    coreSrc.includes(`"${BAK_SUFFIX}"`) || coreSrc.includes(`'${BAK_SUFFIX}'`),
    `core.js 里找不到写死的后缀 ${BAK_SUFFIX}，两处已走散`
  );
});

test("core.js 仍通过 re-export 暴露 summarizeBackups（拆分不改变对外接口）", async () => {
  const core = await import("../lib/core.js");
  assert.equal(typeof core.summarizeBackups, "function");
  assert.equal(core.summarizeBackups, summarizeBackups, "必须是同一个函数引用，不是复制体");
});
