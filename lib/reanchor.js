// lib/reanchor.js — 本地重锚的候选搜索（只读，纯函数）
//
// 宿主改了原文 → 补丁 pattern 0 命中。手写 anchor-overrides.json 得先把新原文
// 抄对，还得保证它在文件里只出现一次。本模块只做两件小事：
//   1. 在宿主文件里找出「最像旧 pattern」的连续几行，给出起止行号与相似度；
//   2. 校验用户圈定的切片在文件里唯一出现，且不会把替换写成空。
//
// 不改任何文件、不判定「能不能打上」——那仍然由 drift.diagnose 说了算。
import fs from "node:fs";

/** 归一化：折叠空白、去首尾。 */
function norm(s) {
  return String(s == null ? "" : s).replace(/\s+/g, " ").trim();
}

/** 轻量分词：英文词/数字 + 单个汉字。相似度只用来排序候选，不用来做结论。 */
function tokens(s) {
  const m = norm(s).toLowerCase().match(/[a-z0-9_]+|[\u4e00-\u9fff]/g) || [];
  return new Set(m);
}

export function similarity(a, b) {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter += 1;
  return inter / (ta.size + tb.size - inter);
}

/** 该 pattern 占几行（没有换行就是 1）。 */
export function patternLineCount(pattern) {
  const lines = String(pattern || "").split("\n");
  return Math.max(1, lines.length);
}

/**
 * 在 text 里找与 pattern 最像的连续 n 行窗口。
 * 返回按相似度降序的候选：{ startLine(1-based), endLine, score, preview }
 */
export function candidateWindows({ text, pattern, limit = 3, minScore = 0.34 }) {
  const src = String(text || "");
  const pat = String(pattern || "");
  if (!src || !pat) return [];
  const lines = src.split(/\r?\n/);
  const n = patternLineCount(pat);
  if (lines.length < n) return [];
  const out = [];
  for (let i = 0; i + n <= lines.length; i += 1) {
    const win = lines.slice(i, i + n).join("\n");
    const score = similarity(win, pat);
    if (score < minScore) continue;
    out.push({
      startLine: i + 1,
      endLine: i + n,
      score: Math.round(score * 100) / 100,
      preview: norm(lines[i]).slice(0, 120),
    });
  }
  out.sort((a, b) => b.score - a.score || a.startLine - b.startLine);
  // 相邻窗口（同一段文字）只留最高分那一条
  const kept = [];
  for (const row of out) {
    if (kept.some((k) => row.startLine <= k.endLine && row.endLine >= k.startLine)) continue;
    kept.push(row);
    if (kept.length >= limit) break;
  }
  return kept;
}

/** 取文件第 from..to 行（1-based，闭区间），用于「按行号圈定锚点」。 */
export function sliceLines(text, from, to) {
  const lines = String(text || "").split(/\r?\n/);
  const a = Math.max(1, Math.floor(Number(from) || 0));
  const b = Math.min(lines.length, Math.floor(Number(to) || 0));
  if (!a || !b || b < a) return "";
  return lines.slice(a - 1, b).join("\n");
}

/** 字符串在 text 里出现几次（重叠不算，按非重叠计）。 */
export function countOccurrences(text, needle) {
  const s = String(text || "");
  const n = String(needle || "");
  if (!n) return 0;
  let count = 0;
  let at = 0;
  for (;;) {
    const i = s.indexOf(n, at);
    if (i < 0) break;
    count += 1;
    at = i + n.length;
  }
  return count;
}

/**
 * 一次给齐「这个载体该看哪几行」：读文件 → 每个未命中 pattern 都找一遍候选。
 * 只读，文件读不到就返回空（由调用方决定怎么报）。
 */
export function readForSuggest(file) {
  try {
    return { ok: true, text: fs.readFileSync(String(file), "utf8") };
  } catch {
    return { ok: false, text: "" };
  }
}
