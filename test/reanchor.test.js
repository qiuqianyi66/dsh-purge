// test/reanchor.test.js — 重锚候选搜索（lib/reanchor.js）+ 覆盖写路径 + CLI 走一遍
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { similarity, candidateWindows, sliceLines, countOccurrences, patternLineCount } from "../lib/reanchor.js";
import { writeAnchorOverride, clearAnchorOverride, readAnchorOverrides } from "../lib/anchor-overrides.js";

const BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "dsh-purge.js");
const tmp = (label) => fs.mkdtempSync(path.join(os.tmpdir(), `dshp-reanchor-${label}-`));

test("similarity: 同文 1 分，无关接近 0，空串 0", () => {
  assert.equal(similarity("hello world", "hello world"), 1);
  assert.ok(similarity("hello world", "something else entirely") < 0.2);
  assert.equal(similarity("", "x"), 0);
});

test("candidateWindows: 在改写过的文件里找回原句（带行号）", () => {
  const original = "A sandbox escalation approves this complete program for one execution only.";
  const file = [
    "line one",
    "line two",
    "A sandbox escalation approves this complete program for one execution only, with approval.",
    "line four",
  ].join("\n");
  const wins = candidateWindows({ text: file, pattern: original });
  assert.equal(wins.length >= 1, true, "应找到候选");
  assert.equal(wins[0].startLine, 3);
  assert.ok(wins[0].score > 0.7);
});

test("candidateWindows: 多行 pattern 按同样的行数开窗", () => {
  const pattern = "first line here\nsecond line here";
  const file = ["noise", "first line here", "second line here", "tail"].join("\n");
  const wins = candidateWindows({ text: file, pattern });
  assert.equal(wins[0].startLine, 2);
  assert.equal(wins[0].endLine, 3);
  assert.equal(patternLineCount(pattern), 2);
});

test("sliceLines 1-based 闭区间；countOccurrences 数得清唯一性", () => {
  const text = "a\nb\nc\nd";
  assert.equal(sliceLines(text, 2, 3), "b\nc");
  assert.equal(sliceLines(text, 0, 2), "a\nb");
  assert.equal(sliceLines(text, 4, 2), "");
  assert.equal(countOccurrences("x yy x yy x", "yy"), 2);
  assert.equal(countOccurrences("abcabc", "abc"), 2);
  assert.equal(countOccurrences("abc", ""), 0);
});

test("writeAnchorOverride 写出的文件能被 readAnchorOverrides 读回（同形）", () => {
  const home = tmp("write");
  const w = writeAnchorOverride(home, 57, { pattern: "new host text", replacement: "replaced" });
  assert.equal(w.ok, true);
  const rep = readAnchorOverrides(home);
  assert.equal(rep.ok, true);
  assert.deepEqual(rep.ids, [57]);
  assert.equal(rep.entries.get(57)[0].pattern, "new host text");
  assert.equal(rep.entries.get(57)[0].replace, "replaced");

  // 同 pattern 重复写 = 覆盖，不堆重复
  writeAnchorOverride(home, 57, { pattern: "new host text", replacement: "replaced v2" });
  const again = readAnchorOverrides(home);
  assert.equal(again.entries.get(57).length, 1);
  assert.equal(again.entries.get(57)[0].replace, "replaced v2");

  // 空 pattern / 空 replacement 拒写
  assert.equal(writeAnchorOverride(home, 57, { pattern: "", replacement: "x" }).ok, false);
  assert.equal(writeAnchorOverride(home, 57, { pattern: "x", replacement: "" }).ok, false);

  // 清掉后 read 就没了
  const c = clearAnchorOverride(home, 57);
  assert.equal(c.removed, 1);
  assert.equal(readAnchorOverrides(home).ids.length, 0);
});

test("CLI reanchor apply：先预览、--yes 才写；--lines 必须唯一", () => {
  const home = tmp("cli");
  const file = path.join(home, "host.js");
  fs.writeFileSync(file, "alpha\nbeta\ngamma alpha\n", "utf8");

  const run = (args, extra = {}) => {
    try {
      const out = execFileSync(process.execPath, [BIN, ...args], {
        env: { ...process.env, DSH_HOME: home },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      return { code: 0, out };
    } catch (e) {
      return { code: e.status ?? 1, out: String(e.stdout || ""), err: String(e.stderr || "") };
    }
  };

  // 预览：不写文件
  const dry = run(["reanchor", "apply", "60", "--file", file, "--lines", "2-2", "--replace", "BETA", "--json"]);
  assert.equal(dry.code, 0, dry.err);
  const preview = JSON.parse(dry.out);
  assert.equal(preview.dryRun, true);
  assert.equal(fs.existsSync(path.join(home, "dsh-purge", "anchor-overrides.json")), false, "预览不能写盘");

  // 重复片段：必须拒绝
  const dup = run(["reanchor", "apply", "60", "--file", file, "--lines", "1-1", "--replace", "X", "--yes"]);
  assert.notEqual(dup.code, 0, "重复内容不能被当成唯一锚点");

  // 唯一 + --yes → 写入
  const ok = run(["reanchor", "apply", "60", "--file", file, "--lines", "2-2", "--replace", "BETA", "--yes", "--json"]);
  assert.equal(ok.code, 0, ok.err);
  const written = JSON.parse(ok.out);
  assert.equal(written.written.ok, true);
  const rep = readAnchorOverrides(home);
  assert.ok(rep.ids.includes(60));
  assert.equal(rep.entries.get(60).some((e) => e.pattern === "beta" && e.replace === "BETA"), true);

  // clear 之后覆盖消失
  const cleared = run(["reanchor", "clear", "60", "--json"]);
  assert.equal(cleared.code, 0, cleared.err);
  assert.equal(readAnchorOverrides(home).ids.includes(60), false);
});
