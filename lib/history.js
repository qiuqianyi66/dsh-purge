// lib/history.js — 操作留痕（F2）
//
// 现状问题：`apply-progress.js` 只服务轮询，结果重启即失；出了事只能翻日志。
// 本模块只做一件事：把 apply / revert / uninstall / update / restore 的结果
// 追加到 `$DSH_HOME/dsh-purge/history.jsonl`，一行一条 JSON，面板读最近 10 条。
//
// 约束：
//   · 只追加，不改写已有行；超过 MAX_LINES 才原子压缩到最近 MAX_LINES 条；
//   · 坏行跳过，不让一条脏数据炸掉整段历史；
//   · 只存动作元数据，不存提示词正文、文件内容或绝对路径；
//   · 任何写失败都吞掉（best-effort），绝不把成功动作变成 500。

import fs from "node:fs";
import path from "node:path";

export const HISTORY_FILE = "history.jsonl";
export const MAX_LINES = 200;
const COMPACT_SLACK = 50;
const TYPES = new Set(["apply", "revert", "uninstall", "update", "restore"]);

export function historyPath(dshHome) {
  return path.join(String(dshHome || ""), "dsh-purge", HISTORY_FILE);
}

function cleanStr(v, max) {
  const s = String(v === null || v === undefined ? "" : v).replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  return s.length > max ? s.slice(0, max) : s;
}

function cleanInt(v) {
  const n = Math.floor(Number(v) || 0);
  return n > 0 ? n : 0;
}

function isoAt(now) {
  const d = now instanceof Date ? now : new Date(now);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

/** 归一化一条记录：只保留可展示的元数据，长度全部截断。 */
export function normalizeHistoryEntry(entry = {}, now = new Date()) {
  const e = entry && typeof entry === "object" ? entry : {};
  const failed = Array.isArray(e.failed)
    ? e.failed.slice(0, 20).map((x) => cleanStr(x, 80)).filter(Boolean)
    : [];
  return {
    at: isoAt(e.at || now),
    type: TYPES.has(e.type) ? e.type : "unknown",
    ok: e.ok !== false,
    version: cleanStr(e.version, 40),
    host_version: cleanStr(e.host_version, 40),
    applied: cleanInt(e.applied),
    total: cleanInt(e.total),
    failed,
    duration_ms: cleanInt(e.duration_ms),
    note: cleanStr(e.note, 200),
  };
}

function readLines(file) {
  try {
    return fs.readFileSync(file, "utf8").split(/\r?\n/).filter((line) => line.trim() !== "");
  } catch {
    return [];
  }
}

function compactIfNeeded(file) {
  const lines = readLines(file);
  if (lines.length <= MAX_LINES) return;
  const kept = lines.slice(-MAX_LINES);
  const tmp = file + ".tmp-" + process.pid;
  try {
    fs.writeFileSync(tmp, kept.join("\n") + "\n", "utf8");
    fs.renameSync(tmp, file);
  } catch {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
  }
}

/** 追加一条；任何失败都返回 false，不抛。 */
export function appendHistory(dshHome, entry) {
  try {
    const file = historyPath(dshHome);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(normalizeHistoryEntry(entry)) + "\n", "utf8");
    compactIfNeeded(file);
    return true;
  } catch {
    return false;
  }
}

/** 读最近 limit 条，最新在前；坏行跳过。 */
export function readHistory(dshHome, limit = 10) {
  const file = historyPath(dshHome);
  const lines = readLines(file);
  const n = Math.max(1, Math.min(100, Math.floor(Number(limit) || 10)));
  const out = [];
  for (let i = lines.length - 1; i >= 0 && out.length < n; i -= 1) {
    let row;
    try { row = JSON.parse(lines[i]); } catch { continue; }
    if (!row || typeof row !== "object") continue;
    if (typeof row.at !== "string" || typeof row.type !== "string") continue;
    out.push(row);
  }
  return out;
}
