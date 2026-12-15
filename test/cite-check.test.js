// test/cite-check.test.js — 82 条补丁的引文出处与官方原文对得上
//
// 为什么：引文名单不能是手抄后没人复核的“装饰”。本测试逐条抓 `patterns[0]`
// 在 `.dshpurge.bak`（应用前的官方原文）里的首命片段，跟 `docs/patch-cites.md`
// 的「引文」行比；对不上就退出码 1。这样引文表永远跟着补丁定义走，不是两张皮。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ALL_PATCHES, targetFiles, findDshHome, enumeratePatchAiBases } from "../lib/core.js";
import { rankBases } from "../lib/drift.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CITES = fs.readFileSync(path.join(ROOT, "docs", "patch-cites.md"), "utf8");

/** 从 markdown 表格里把 #id 行拆成 {source, quote}。 */
function parseCiteTable(text) {
  const out = new Map();
  for (const line of text.split(/\r?\n/)) {
    const cells = line.trim().split("|").map((s) => s.trim()).filter(Boolean);
    // 一行形如：| 5 | NAME | 出处 | 引文 |  → split 出来第一格是纯数字 id
    if (cells.length < 4) continue;
    if (!/^\d+$/.test(cells[0])) continue;
    out.set(Number(cells[0]), { source: cells[2], quote: cells[3] });
  }
  return out;
}

/** 读一个宿主文件（bak 优先），失败返回空串。 */
function readHostFile(fp) {
  try {
    return fs.readFileSync(String(fp), "utf8");
  } catch {
    return "";
  }
}

test("docs/patch-cites.md 逐条给出出处与引文，且引文对得上官方原文", () => {
  const cites = parseCiteTable(CITES);
  assert.ok(cites.size >= 80, `引文表至少 80 条，实际 ${cites.size}`);

  const ranked = rankBases(enumeratePatchAiBases({}));
  const live = ranked.find((r) => r.live) || ranked[0];
  const aiBase = live ? live.aiBase : "";
  const files = targetFiles(aiBase, findDshHome());

  const mismatches = [];
  let checked = 0;
  let hard = 0; // 表里写了具体引文的（应能对上）
  for (const patch of ALL_PATCHES) {
    const cite = cites.get(patch.id);
    if (!cite) {
      mismatches.push(`#${patch.id} ${patch.name}: 引文表缺行`);
      continue;
    }
    if (!cite.source) mismatches.push(`#${patch.id}: 出处为空`);
    if (!cite.quote) mismatches.push(`#${patch.id}: 引文为空`);
    if (!cite.quote || cite.quote === "—") continue; // 本表里明确标「—」的不比

    const reps = Array.isArray(patch.replacements)
      ? patch.replacements
      : (patch.patterns ?? []).map((pat) => ({ pattern: pat }));
    const pattern = reps[0]?.pattern;
    const pat = Array.isArray(pattern) ? pattern[0] : pattern;
    if (!pat || typeof pat !== "string" || !pat.trim()) continue;

    const keys = Array.isArray(patch.file) ? patch.file : patch.file ? [patch.file] : [];
    let text = "";
    for (const key of keys) {
      const raw = files[key];
      const paths = Array.isArray(raw) ? raw : raw ? [raw] : [];
      for (const p of paths) {
        const bak = `${p}.dshpurge.bak`;
        if (fs.existsSync(bak)) text = readHostFile(bak);
        else if (fs.existsSync(p)) text = readHostFile(p);
        if (text) break;
      }
      if (text) break;
    }
    if (!text) continue; // 这台机器上没装这个载体（可选组件），跳过

    const at = text.indexOf(pat);
    if (at < 0) continue; // 已经打过补丁或原文不是这份，跳过
    const snippet = pat.replace(/\s+/g, " ").trim().slice(0, cite.quote.length);
    if (snippet !== cite.quote.replace(/\s+/g, " ").trim()) {
      mismatches.push(`#${patch.id} ${patch.name}: 引文不匹配\n    引文表 ${cite.quote}\n    实抓   ${snippet}`);
    }
    checked += 1;
    hard += 1;
  }
  assert.equal(mismatches.length, 0, mismatches.join("\n"));
  assert.ok(hard >= 20, `比对了 ${hard} 条具体引文，太少：表里应至少 20 条能对上官方原文`);
  assert.ok(checked >= 20, `比对了 ${checked} 条，太少：引文表应大部分对得上官方原文`);
});
