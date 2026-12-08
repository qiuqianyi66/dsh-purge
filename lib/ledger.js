// 破甲账本（breach ledger）：把每一次体检固化成一条**链式哈希**记录。
//
// 为什么这是独家：同行只能回答"现在能不能过"。没人能回答"三个月前那版客户端破了哪几处、
// 官方这次改了哪一行、这份结论有没有被改过"。账本用 prev-hash 串成链，改动任何一条都会在
// 校验时暴露位置 —— 这让"破甲记录"第一次成为可审计的资产，而不是一张随时会被覆盖的截图。
//
// 只追加、不改写、不删除：写入走单行 append，校验走全链重算。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const LEDGER_SCHEMA = 1;
export const LEDGER_FILE = "ledger.jsonl";

export function ledgerDir(dshHome) {
  return path.join(String(dshHome || ""), "dsh-purge");
}
export function ledgerPath(dshHome) {
  return path.join(ledgerDir(dshHome), LEDGER_FILE);
}

/** 规范化 JSON：键排序、去掉 hash 字段本身，保证同内容永远同哈希。 */
function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const keys = Object.keys(value)
    .filter((k) => k !== "hash" && value[k] !== undefined)
    .sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
}

export function hashEntry(prevHash, entry) {
  return crypto.createHash("sha256").update(String(prevHash || "genesis")).update("\n").update(canonical(entry)).digest("hex");
}

/** 一次破甲动作的账本条目：破甲本身也要进账，否则"什么时候打上的"没有记录。 */
export function entryFromApply({ hostVersion = null, surface = null, patchCount = null, plugin = null, note = null } = {}) {
  return {
    schema: LEDGER_SCHEMA,
    at: new Date().toISOString(),
    kind: "apply",
    plugin,
    host: { version: hostVersion, surface },
    totals: patchCount === null ? null : { total: patchCount },
    verdict: "applied",
    backupStale: null,
    fakeIp: null,
    blockers: [],
    note,
  };
}

/** 把一次体检结果压成账本条目（不含 hash，写入时补）。 */
export function entryFromReport(rep, { kind = "report", note = null } = {}) {
  return {
    schema: LEDGER_SCHEMA,
    at: rep?.generatedAt || new Date().toISOString(),
    kind,
    plugin: rep?.pluginVersion || null,
    host: { version: rep?.host?.version || null, surface: rep?.host?.surface || null },
    totals: rep?.totals || null,
    verdict: rep?.verdict || "unknown",
    backupStale: rep?.backups?.stale ?? null,
    fakeIp: rep?.netEnv ? rep.netEnv.fakeIpActive === true : null,
    blockers: (rep?.blockers || []).map((b) => b.id),
    note,
  };
}

/**
 * 追加一条。返回写入的 index 与 hash。
 * 用 appendFileSync 单行写：并发下最坏是多行交错，校验会显式报出来，不会静默通过。
 */
export function appendLedgerEntry({ dshHome, entry, now = new Date() } = {}) {
  if (!dshHome) throw new Error("缺 dshHome，无法写账本");
  const dir = ledgerDir(dshHome);
  fs.mkdirSync(dir, { recursive: true });
  const file = ledgerPath(dshHome);
  const { entries } = readLedger(dshHome);
  const prevHash = entries.length ? entries[entries.length - 1].hash : "genesis";
  const withAt = { ...entry, at: entry?.at || now.toISOString() };
  const hash = hashEntry(prevHash, withAt);
  const record = { ...withAt, prev: prevHash, hash };
  fs.appendFileSync(file, JSON.stringify(record) + "\n", "utf8");
  return { ok: true, index: entries.length + 1, hash, prevHash, path: file };
}

/** 读全部条目；坏行单独列出（不静默丢弃，也不让整份账本读不出来）。 */
export function readLedger(dshHome) {
  const file = ledgerPath(dshHome);
  if (!fs.existsSync(file)) return { entries: [], badLines: [], path: file };
  const lines = fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim());
  const entries = [];
  const badLines = [];
  lines.forEach((line, i) => {
    try {
      const rec = JSON.parse(line);
      if (!rec || typeof rec !== "object" || !rec.hash) throw new Error("缺 hash");
      entries.push(rec);
    } catch (err) {
      badLines.push({ line: i + 1, reason: err?.message || "解析失败" });
    }
  });
  return { entries, badLines, path: file };
}

/** 全链校验：prev-hash 串得上、每条的 hash 与内容一致、首条指向 genesis。 */
export function verifyLedger(dshHome) {
  const { entries, badLines, path: file } = readLedger(dshHome);
  if (badLines.length) {
    return { ok: false, count: entries.length, brokenAt: badLines[0].line, reason: `第 ${badLines[0].line} 行无法解析：${badLines[0].reason}`, path: file };
  }
  let prev = "genesis";
  for (let i = 0; i < entries.length; i++) {
    const rec = entries[i];
    if (rec.prev !== prev) {
      return { ok: false, count: entries.length, brokenAt: i + 1, reason: `第 ${i + 1} 条的 prev 指向前一条的哈希，实际是 ${String(rec.prev).slice(0, 12)}…`, path: file };
    }
    const { hash, prev: _prev, ...rest } = rec;
    const expect = hashEntry(prev, rest);
    if (expect !== hash) {
      return { ok: false, count: entries.length, brokenAt: i + 1, reason: `第 ${i + 1} 条内容与哈希不符（被改过）`, path: file };
    }
    prev = hash;
  }
  return { ok: true, count: entries.length, brokenAt: null, reason: null, path: file };
}

export function renderLedger({ entries, verified }) {
  const out = [];
  out.push(`破甲账本 / ledger（${entries.length} 条${verified.ok ? "，链完整" : `，链在第 ${verified.brokenAt} 条断裂`}）`);
  if (!verified.ok) out.push(`  ✗ ${verified.reason}`);
  const tail = entries.slice(-10);
  for (const e of tail) {
    const t = e.at ? String(e.at).replace("T", " ").replace(/\..*/, "Z") : "未知时间";
    // apply 条目没有覆盖四态（只有补丁总数），别渲染成 undefined。
    const tot = e.totals && e.totals.applied != null
      ? `${e.totals.applied} 已破甲/${e.totals.pending} 待应用`
      : e.totals && e.totals.total != null
        ? `补丁 ${e.totals.total} 条`
        : "无覆盖数据";
    out.push(`  ${t}  ${String(e.kind).padEnd(7)}  宿主 ${e.host?.version || "?"}  ${tot}  判定 ${e.verdict}  ${String(e.hash).slice(0, 10)}…`);
  }
  if (entries.length > tail.length) out.push(`  … 只显示最近 ${tail.length} 条（共 ${entries.length} 条）`);
  return out.join("\n");
}

/**
 * 两条账本记录的差分：回答"什么时候丢的、丢哪几条、宿主换了吗"。
 * 只比 id 集合与关键字段，不比时间戳顺序；索引按 1-based 报告。
 */
export function diffLedgerEntries(from, to, { fromIndex = 1, toIndex = 2 } = {}) {
  // 账本里的 blockers 是 id 数字；这里同时容忍 {id} 形态，防旧账本或外部消费方格式漂移。
  const idOf = (x) => Number(typeof x === "object" && x !== null ? x.id : x);
  const prev = new Set((from?.blockers || []).map(idOf).filter(Number.isFinite));
  const next = new Set((to?.blockers || []).map(idOf).filter(Number.isFinite));
  const recovered = [...prev].filter((id) => !next.has(id)).sort((a, b) => a - b);
  const regressed = [...next].filter((id) => !prev.has(id)).sort((a, b) => a - b);
  const at = (x) => (x?.at ? Date.parse(x.at) : NaN);
  const gapMs = Number.isFinite(at(from)) && Number.isFinite(at(to)) ? at(to) - at(from) : null;
  return {
    from: { index: fromIndex, at: from?.at || null, verdict: from?.verdict || null, applied: from?.totals?.applied ?? null, pending: from?.totals?.pending ?? null, host: from?.host?.version || null },
    to: { index: toIndex, at: to?.at || null, verdict: to?.verdict || null, applied: to?.totals?.applied ?? null, pending: to?.totals?.pending ?? null, host: to?.host?.version || null },
    recovered,
    regressed,
    hostChanged: (from?.host?.version || null) !== (to?.host?.version || null),
    gapMs,
    unchanged: next.size - regressed.length,
  };
}

export function renderLedgerDiff(d) {
  const fmtGap = (ms) => {
    if (ms == null) return "间隔未知";
    const s = Math.round(ms / 1000);
    if (s < 90) return `间隔 ${s} 秒`;
    if (s < 5400) return `间隔 ${Math.round(s / 60)} 分钟`;
    if (s < 172800) return `间隔 ${Math.round(s / 3600)} 小时`;
    return `间隔 ${Math.round(s / 86400)} 天`;
  };
  const L = [];
  L.push("破甲账本差分 / ledger diff");
  L.push(`  #${d.from.index} ${d.from.at || "?"}  宿主 ${d.from.host || "?"}  ${d.from.applied} 已破甲/${d.from.pending} 待应用  ${d.from.verdict}`);
  L.push(`  #${d.to.index} ${d.to.at || "?"}  宿主 ${d.to.host || "?"}  ${d.to.applied} 已破甲/${d.to.pending} 待应用  ${d.to.verdict}`);
  L.push(`  ${fmtGap(d.gapMs)}${d.hostChanged ? "｜宿主版本变了" : ""}`);
  L.push(`  已恢复 ${d.recovered.length} 条${d.recovered.length ? "：" + d.recovered.map((i) => "#" + i).join(" ") : ""}`);
  L.push(`  新欠账 ${d.regressed.length} 条${d.regressed.length ? "：" + d.regressed.map((i) => "#" + i).join(" ") : ""}`);
  if (!d.recovered.length && !d.regressed.length) L.push("  结论：两次之间覆盖没有变化。");
  else if (d.regressed.length && !d.recovered.length) L.push("  结论：这一段时间里破甲掉了——先 --diagnose --json 看官方改了哪行，再决定是否重打。");
  else if (d.recovered.length && !d.regressed.length) L.push("  结论：这一段时间里把欠账补齐了。");
  return L.join("\n");
}
