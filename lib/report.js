// 破甲体检报告：把一次只读诊断固化成可归档的产物（Markdown + JSON）。
// 为什么值得单独做：同行只给"能/不能过"，没人给「这次破了哪几处、哪几处没破、为什么」的存档。
// 只读：不碰宿主文件；只写我们自己的 reports/ 目录。
import fs from "node:fs";
import path from "node:path";
import { POSITIONS, summarizePositions, positionOf } from "./positions.js";

export const REPORT_SCHEMA_VERSION = 1;

function pluginVersion() {
  try {
    const raw = fs.readFileSync(new URL("../package.json", import.meta.url), "utf8");
    return JSON.parse(raw).version || "unknown";
  } catch {
    return "unknown";
  }
}

// 状态分三类，别把「宿主本来就没有这个载体」也算成欠账：
//   breach   已命中（applied / applied_by_marker）
//   blocker  需处理（pending / drifted / 未登记）
//   skipped  已知跳过（na 本 surface 不适用 / skipped 无载体或被默认态满足 / noop 默认态已满足）
const BREACH = new Set(["applied", "applied_by_marker"]);
const SKIP = new Set(["na", "skipped", "noop", "satisfied"]);

function classify(patch_status, patches) {
  const blockers = [];
  const skipped = [];
  for (const p of patches) {
    const raw = patch_status[p.id];
    const st = raw || "unknown";
    if (BREACH.has(st)) continue;
    const row = { id: p.id, name: p.name, position: positionOf(p.id) || "unclassified", status: st };
    if (SKIP.has(st)) skipped.push(row);
    else blockers.push(row);
  }
  const byId = (a, b) => a.id - b.id;
  return { blockers: blockers.sort(byId), skipped: skipped.sort(byId) };
}

export function buildReport({ state = {}, patches = [], backups = {}, advice = [], netEnv = null, now = new Date() } = {}) {
  const rows = summarizePositions(state.patch_status || {}, patches);
  const totals = rows.reduce(
    (a, r) => ({
      total: a.total + r.total,
      applied: a.applied + r.applied,
      pending: a.pending + r.pending,
      drifted: a.drifted + r.drifted,
      na: a.na + r.na,
      unknown: a.unknown + r.unknown,
    }),
    { total: 0, applied: 0, pending: 0, drifted: 0, na: 0, unknown: 0 }
  );
  const { blockers, skipped } = classify(state.patch_status || {}, patches);
  // 归因：把 diagnose 的处置建议按 id 挂到每个待处理项上，报告从"列数字"变成"说原因+给命令"。
  const adviceById = new Map();
  for (const a of advice || []) {
    for (const id of a.ids || []) adviceById.set(id, a);
  }
  const blockersWithHint = blockers.map((b) => {
    const a = adviceById.get(b.id);
    return {
      ...b,
      code: a?.code || null,
      hint: a?.zh || null,
      commands: a?.commands || [],
      irreversible: a?.irreversible === true,
    };
  });
  const actionAdvice = (advice || [])
    .filter((a) => a.needsAction !== false)
    .map(({ code, count, ids, zh, commands, irreversible }) => ({ code, count, ids, zh, commands, irreversible: irreversible === true }));
  const clean = blockers.length === 0;
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    pluginVersion: pluginVersion(),
    host: {
      version: state.host_version || null,
      declared: state.host_target || null,
      surface: state.surface || "web",
    },
    totals,
    positions: rows.map(({ key, title, total, applied, pending, drifted, na, unknown }) => ({
      key, title, total, applied, pending, drifted, na, unknown,
    })),
    blockers: blockersWithHint,
    skipped,
    advice: actionAdvice,
    backups: { count: backups.count || 0, bytes: backups.bytes || 0, stale: backups.stale || 0 },
    // 注入层：破甲有两层——改宿主（补丁层）与塞自己的提示词（注入层）。
    // 只报事实，不进判定：status 的语义要等确认后才敢用来判死。
    // 网络环境：Clash/mihomo fake-ip 接管时，域名解析成池内占位地址，真实目标未知。
    // 只报事实与判词，不参与补丁判定，也不改变任何放行逻辑。
    netEnv: netEnv ? { fakeIpActive: netEnv.active === true, evidence: netEnv.evidence || [] } : null,
    inject: {
      path: state.override_path || null,
      status: state.override_status || "unknown",
      shimLocated: Boolean(state.shim_dir),
    },
    warnings: (() => {
      const w = [];
      if (!state.override_path) w.push("没有注入文件路径：注入层可能没装好");
      if (!state.shim_dir) w.push("未定位 shim 目录：桌面版无 CLI wrapper 时属正常，CLI 版则要查");
      return w;
    })(),
    verdict: clean ? "all_applied" : "needs_action",
  };
}

const TITLE_OF = new Map(POSITIONS.map((p) => [p.key, p.title]));
const STATUS_ZH = {
  pending: "待应用",
  drifted: "漂移",
  unknown: "状态未知",
  applied: "已破甲",
  applied_by_marker: "由标记判定已命中",
  na: "本 surface 不适用",
  skipped: "已知跳过（无载体 / 默认态满足）",
  noop: "默认态已满足",
  satisfied: "默认态已满足",
};

export function renderReportMarkdown(rep) {
  const L = [];
  L.push("# 破甲体检报告");
  L.push("");
  L.push(`- 生成时间：${rep.generatedAt}`);
  L.push(`- 插件版本：${rep.pluginVersion}（报告 schema v${rep.schemaVersion}）`);
  L.push(`- 宿主：${rep.host.version || "未知"}｜插件声明：${rep.host.declared || "未知"}｜surface：${rep.host.surface}`);
  L.push("");
  L.push("## 覆盖总览");
  L.push("");
  L.push(`合计 ${rep.totals.total} 条：已破甲 ${rep.totals.applied} / 待应用 ${rep.totals.pending} / 漂移 ${rep.totals.drifted} / 不适用 ${rep.totals.na} / 未知 ${rep.totals.unknown}`);
  L.push("");
  L.push("| 位置 | 条数 | 已破甲 | 待应用 | 漂移 | 不适用 |");
  L.push("| --- | --- | --- | --- | --- | --- |");
  for (const p of rep.positions) {
    L.push(`| ${p.title} | ${p.total} | ${p.applied} | ${p.pending} | ${p.drifted} | ${p.na} |`);
  }
  L.push("");
  L.push("## 需处理项");
  L.push("");
  if (!rep.blockers.length) {
    L.push("无：所有适用补丁均已命中。");
  } else {
    for (const u of rep.blockers) {
      const why = u.hint ? `｜${u.hint}` : "";
      const cmd = u.commands && u.commands.length ? `｜命令 ${u.commands.join(" / ")}` : "";
      L.push(`- #${u.id} ${u.name}（${TITLE_OF.get(u.position) || u.position}）— ${STATUS_ZH[u.status] || u.status}${why}${cmd}`);
    }
  }
  L.push("");
  L.push("## 已知跳过（不算欠账）");
  L.push("");
  if (!rep.skipped.length) {
    L.push("无。");
  } else {
    for (const u of rep.skipped) {
      L.push(`- #${u.id} ${u.name}（${TITLE_OF.get(u.position) || u.position}）— ${STATUS_ZH[u.status] || u.status}`);
    }
  }

  L.push("");
  L.push("## 处置建议");
  L.push("");
  if (!rep.advice || !rep.advice.length) {
    L.push("无。");
  } else {
    for (const a of rep.advice) {
      const ids = a.ids && a.ids.length ? `（${a.ids.length} 条：${a.ids.slice(0, 12).map((i) => "#" + i).join(" ")}${a.ids.length > 12 ? " …" : ""}）` : "";
      const cmd = a.commands && a.commands.length ? ` → ${a.commands.join(" / ")}` : "";
      L.push(`- [${a.code}] ${a.count} 条${ids}：${a.zh}${cmd}`);
    }
  }
  L.push("");
  L.push("## 网络环境");
  L.push("");
  if (!rep.netEnv) {
    L.push("- 未探测（本次报告未做 fake-ip 探测）。");
  } else if (rep.netEnv.fakeIpActive) {
    L.push("- fake-ip：**接管中**（代理把域名解析到池内占位地址）。占位地址不代表目标越界，只代表真实目标未知；判定目标请用可解析地址或关闭 TUN 复测。");
    for (const e of rep.netEnv.evidence) L.push(`  - ${e}`);
  } else {
    L.push("- fake-ip：未接管（哨兵未解析进池），目标地址按常规内外网判定。");
  }
  L.push("");
  L.push("## 注入层（与补丁层并列的第二层）");
  L.push("");
  L.push(`- 注入文件：${rep.inject?.path || "未知"}`);
  L.push(`- 注入状态：${rep.inject?.status || "未知"}`);
  L.push(`- shim 目录：${rep.inject?.shimLocated ? "已定位" : "未定位（桌面版无 CLI wrapper 属正常）"}`);
  if (rep.warnings && rep.warnings.length) {
    for (const w of rep.warnings) L.push(`- ⚠ ${w}`);
  }
  L.push("");
  L.push("## 备份与基线");
  L.push("");
  const mb = (rep.backups.bytes / 1048576).toFixed(1);
  L.push(`${rep.backups.count} 个 .dshpurge.bak / ${mb} MB${rep.backups.stale ? `，其中 ${rep.backups.stale} 个本体已不在（宿主像被升级过）` : ""}`);
  L.push("");
  L.push("## 判定");
  L.push("");
  if (rep.verdict === "all_applied") {
    L.push("全部适用补丁均已命中；本报告可归档作为「这一版客户端已破甲」的证据。");
  } else if (rep.verdict === "needs_action") {
    L.push(`有 ${rep.blockers.length} 条需处理：先跑 \`--diagnose --json\` 看每条为什么没命中，再决定是否 \`--apply\`。`);
  } else {
    L.push("状态不足以判定，请重跑 `--positions`。");
  }
  L.push("");
  return L.join("\n");
}

/** 落盘到 $DSH_HOME/dsh-purge/reports/；返回两个产物路径。不覆盖已有文件。 */
export function writeReport({ dshHome, rep, md, now = new Date() }) {
  if (!dshHome) throw new Error("缺 dshHome，无法落盘报告");
  const dir = path.join(dshHome, "dsh-purge", "reports");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().replace(/[:.]/g, "-").replace("T", "_").slice(0, 19);
  const base = path.join(dir, `purge-report-${stamp}`);
  const mdPath = `${base}.md`;
  const jsonPath = `${base}.json`;
  fs.writeFileSync(mdPath, md, { encoding: "utf8", flag: "wx" });
  fs.writeFileSync(jsonPath, JSON.stringify(rep, null, 2), { encoding: "utf8", flag: "wx" });
  return { mdPath, jsonPath };
}


/**
 * 两次体检的差分：升级重打之后，"到底恢复了没有"只靠这张表能说清。
 * 只比 id 集合与四态，不比时间戳；缺字段的一律算 unknown，不猜。
 */
export function diffReports(before, after) {
  const prev = before || {};
  const next = after || {};
  const prevIds = new Set((prev.blockers || []).map((b) => b.id));
  const nextIds = new Set((next.blockers || []).map((b) => b.id));
  const regressions = [...nextIds].filter((id) => !prevIds.has(id)).sort((a, b) => a - b);
  const recovered = [...prevIds].filter((id) => !nextIds.has(id)).sort((a, b) => a - b);
  const moved = [];
  const prevBy = new Map((prev.blockers || []).map((b) => [b.id, b.status]));
  for (const b of next.blockers || []) {
    const was = prevBy.get(b.id);
    if (was && was !== b.status) moved.push({ id: b.id, from: was, to: b.status });
  }
  // 位置级差分：升级后官方常常只改一类位置，「哪一类退化了」比「哪几条」更早看出方向。
  const prevPos = new Map((prev.positions || []).map((p) => [p.key, p]));
  const positionsChanged = [];
  for (const n of next.positions || []) {
    const b = prevPos.get(n.key);
    if (!b) continue;
    const delta = n.applied - b.applied;
    if (delta !== 0) positionsChanged.push({ key: n.key, title: n.title, from: b.applied, to: n.applied, delta });
  }
  positionsChanged.sort((a, b) => a.delta - b.delta);
  const prevHost = prev.host?.version || null;
  const nextHost = next.host?.version || null;
  return {
    before: { generatedAt: prev.generatedAt || null, totals: prev.totals || null, verdict: prev.verdict || null, host: prevHost },
    after: { generatedAt: next.generatedAt || null, totals: next.totals || null, verdict: next.verdict || null, host: nextHost },
    hostChanged: { from: prevHost, to: nextHost, changed: prevHost !== nextHost },
    positionsChanged,
    regressions,
    recovered,
    moved: moved.sort((a, b) => a.id - b.id),
    unchanged: nextIds.size - regressions.length - moved.length,
  };
}

export function renderDiff(diff) {
  const L = [];
  const t = (x) => (x ? `${x.applied} 已命中 / ${x.pending} 待应用 / ${x.drifted} 漂移` : "未知");
  L.push("破甲体检差分 / diff");
  L.push(`  之前：${diff.before.generatedAt || "未知"}  ${t(diff.before.totals)}  判定 ${diff.before.verdict || "未知"}`);
  L.push(`  现在：${diff.after.generatedAt || "未知"}  ${t(diff.after.totals)}  判定 ${diff.after.verdict || "未知"}`);
  L.push(`  已恢复 ${diff.recovered.length} 条${diff.recovered.length ? "：" + diff.recovered.map((i) => "#" + i).join(" ") : ""}`);
  L.push(`  新欠账 ${diff.regressions.length} 条${diff.regressions.length ? "：" + diff.regressions.map((i) => "#" + i).join(" ") : ""}`);
  if (diff.hostChanged && diff.hostChanged.changed) {
    L.push(`  宿主变化：${diff.hostChanged.from || "未知"} → ${diff.hostChanged.to || "未知"}（客户端升级后应整批复核）`);
  }
  const degraded = (diff.positionsChanged || []).filter((p) => p.delta < 0);
  const improved = (diff.positionsChanged || []).filter((p) => p.delta > 0);
  if (degraded.length) {
    L.push("  退化位置：" + degraded.map((p) => `${p.title} ${p.from}→${p.to}`).join("；"));
  }
  if (improved.length) {
    L.push("  恢复位置：" + improved.map((p) => `${p.title} ${p.from}→${p.to}`).join("；"));
  }
  if (diff.moved.length) {
    L.push(`  状态变化 ${diff.moved.length} 条：` + diff.moved.map((m) => `#${m.id} ${m.from}→${m.to}`).join(" "));
  }
  if (diff.after.verdict === "all_applied" && diff.recovered.length) {
    L.push("  结论：这一轮把欠账全部补上了。");
  } else if (diff.regressions.length) {
    L.push("  结论：出现新欠账——先 \`--diagnose --json\` 看官方改了哪行，再决定是否重打。");
  }
  return L.join("\n");
}
