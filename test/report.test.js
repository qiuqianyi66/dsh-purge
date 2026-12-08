/**
 * 破甲体检报告（lib/report.js）。
 *
 * 牙齿在哪：
 *   - 判定必须诚实：有任意 pending / drifted / unknown 就**不许**写 all_applied
 *   - 十类位置的条数之和必须等于补丁总数（报表漏项=骗人）
 *   - 未完成项要能点名到 id + 位置 + 状态，不能只给一个数字
 *   - 落盘不覆盖已有文件（wx），重复生成不会悄悄吃掉上一次的证据
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildReport, renderReportMarkdown, writeReport, diffReports, renderDiff, REPORT_SCHEMA_VERSION } from "../lib/report.js";
import { ALL_PATCHES } from "../lib/core.js";

const allApplied = () => {
  const s = {};
  for (const p of ALL_PATCHES) s[p.id] = "applied";
  return s;
};

test("全部命中时判定为 all_applied，且位置条数之和 = 补丁总数", () => {
  const rep = buildReport({ state: { patch_status: allApplied(), host_version: "0.2.2-rc.5", host_target: "0.2.2-rc.5", surface: "desktop" }, patches: ALL_PATCHES });
  assert.equal(rep.verdict, "all_applied");
  assert.equal(rep.schemaVersion, REPORT_SCHEMA_VERSION);
  assert.equal(rep.blockers.length, 0);
  const sum = rep.positions.reduce((n, p) => n + p.total, 0);
  assert.equal(sum, ALL_PATCHES.length, "位置条数之和必须等于补丁总数");
});

test("有任何未完成项就不许写 all_applied，并且要点名到 id", () => {
  const st = allApplied();
  st[47] = "pending";
  st[49] = "drifted";
  const rep = buildReport({ state: { patch_status: st }, patches: ALL_PATCHES });
  assert.equal(rep.verdict, "needs_action");
  assert.deepEqual(rep.blockers.map((u) => u.id), [47, 49]);
  for (const u of rep.blockers) {
    assert.ok(u.name && u.position, "未完成项必须带 name 与 position");
    assert.ok(["pending", "drifted", "unknown"].includes(u.status));
  }
});

test("状态未知也算未完成（防止未登记的补丁被当成已命中）", () => {
  const st = allApplied();
  delete st[63];
  const rep = buildReport({ state: { patch_status: st }, patches: ALL_PATCHES });
  assert.equal(rep.verdict, "needs_action");
  assert.equal(rep.blockers.find((u) => u.id === 63)?.status, "unknown");
});

test("Markdown 含版本/宿主/合计/未完成项，且不虚构「已重打」", () => {
  const st = allApplied();
  st[57] = "pending";
  const rep = buildReport({ state: { patch_status: st, host_version: "0.2.2-rc.5", host_target: "0.2.2-rc.3 | 0.2.2-rc.5", surface: "desktop" }, patches: ALL_PATCHES, backups: { count: 3, bytes: 2048, stale: 1 } });
  const md = renderReportMarkdown(rep);
  assert.ok(md.includes("# 破甲体检报告"));
  assert.ok(md.includes("0.2.2-rc.5"));
  assert.ok(md.includes(`合计 ${ALL_PATCHES.length} 条`));
  assert.ok(md.includes("#57"));
  assert.ok(md.includes("--diagnose --json"), "要给出处置处方");
  assert.ok(!md.includes("已重打"), "只读报告不得声称动过手");
});

test("落盘：写 md + json，重复同秒不覆盖", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "purge-rep-"));
  try {
    const state = { patch_status: allApplied(), host_version: "0.2.2-rc.5", surface: "desktop" };
    const rep = buildReport({ state, patches: ALL_PATCHES });
    const md = renderReportMarkdown(rep);
    const now = new Date("2026-11-24T14:05:06.000Z");
    const p1 = writeReport({ dshHome: home, rep, md, now });
    assert.ok(fs.existsSync(p1.mdPath) && fs.existsSync(p1.jsonPath));
    const saved = JSON.parse(fs.readFileSync(p1.jsonPath, "utf8"));
    assert.equal(saved.schemaVersion, REPORT_SCHEMA_VERSION);
    assert.throws(() => writeReport({ dshHome: home, rep, md, now }), /EEXIST/, "同一时间戳不许覆盖已有报告");
    assert.throws(() => writeReport({ dshHome: null, rep, md }), /dshHome/, "缺 home 要显式报错");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("已知跳过不算欠账：na / skipped / noop 归入 skipped，判定仍为 all_applied", () => {
  const st = allApplied();
  st[63] = "skipped";
  st[80] = "noop";
  st[76] = "na";
  const rep = buildReport({ state: { patch_status: st }, patches: ALL_PATCHES });
  assert.equal(rep.verdict, "all_applied", "宿主本来没有的载体不该被算成没破");
  assert.deepEqual(rep.blockers, []);
  assert.deepEqual(rep.skipped.map((s) => s.id), [63, 76, 80]);
  const md = renderReportMarkdown(rep);
  assert.ok(md.includes("已知跳过（不算欠账）"));
  assert.ok(md.includes("默认态已满足") || md.includes("已知跳过（无载体"));
});

test("applied_by_marker 算已破甲，不进任何清单", () => {
  const st = allApplied();
  st[89] = "applied_by_marker";
  const rep = buildReport({ state: { patch_status: st }, patches: ALL_PATCHES });
  assert.equal(rep.verdict, "all_applied");
  assert.deepEqual(rep.blockers, []);
  assert.deepEqual(rep.skipped, []);
});
test("归因：处置建议按 id 挂到待处理项上，报告给原因与命令", () => {
  const st = allApplied();
  st[47] = "pending";
  const advice = [{ code: "partial_copy", count: 1, ids: [47], zh: "profile 侧副本未清洗", commands: ["dsh-purge --apply"], needsAction: true }];
  const rep = buildReport({ state: { patch_status: st }, patches: ALL_PATCHES, advice });
  const b = rep.blockers.find((x) => x.id === 47);
  assert.equal(b.code, "partial_copy");
  assert.equal(b.hint, "profile 侧副本未清洗");
  assert.deepEqual(b.commands, ["dsh-purge --apply"]);
  const md = renderReportMarkdown(rep);
  assert.ok(md.includes("profile 侧副本未清洗"), "原因要进正文");
  assert.ok(md.includes("## 处置建议"));
  assert.ok(md.includes("[partial_copy]"));
});

test("差分：从有欠账到全命中，要报「已恢复」而不是「新欠账」", () => {
  const before = buildReport({ state: { patch_status: { ...allApplied(), 47: "pending", 49: "pending" } }, patches: ALL_PATCHES });
  const after = buildReport({ state: { patch_status: allApplied() }, patches: ALL_PATCHES });
  const d = diffReports(before, after);
  assert.deepEqual(d.recovered, [47, 49]);
  assert.deepEqual(d.regressions, []);
  assert.equal(d.after.verdict, "all_applied");
  const txt = renderDiff(d);
  assert.ok(txt.includes("已恢复 2 条"));
  assert.ok(txt.includes("把欠账全部补上了"));
});

test("差分：升级后重打失败要报「新欠账」，状态变化单列", () => {
  const before = buildReport({ state: { patch_status: allApplied() }, patches: ALL_PATCHES });
  const after = buildReport({ state: { patch_status: { ...allApplied(), 57: "pending", 63: "drifted" } }, patches: ALL_PATCHES });
  const d = diffReports(before, after);
  assert.deepEqual(d.regressions, [57, 63]);
  assert.deepEqual(d.recovered, []);
  assert.deepEqual(d.moved, []);
  const md = renderDiff(d);
  assert.ok(md.includes("新欠账 2 条"));
  assert.ok(md.includes("--diagnose --json"));
});

test("差分：同一条状态从 pending 变 drifted 算状态变化，不算新欠账", () => {
  const before = buildReport({ state: { patch_status: { ...allApplied(), 47: "pending" } }, patches: ALL_PATCHES });
  const after = buildReport({ state: { patch_status: { ...allApplied(), 47: "drifted" } }, patches: ALL_PATCHES });
  const d = diffReports(before, after);
  assert.deepEqual(d.regressions, []);
  assert.deepEqual(d.recovered, []);
  assert.deepEqual(d.moved, [{ id: 47, from: "pending", to: "drifted" }]);
  assert.ok(renderDiff(d).includes("状态变化 1 条"));
});

test("差分：缺字段不猜——空对象也给出可见结果", () => {
  const d = diffReports({}, {});
  assert.deepEqual(d.regressions, []);
  assert.deepEqual(d.recovered, []);
  assert.equal(d.before.verdict, null);
  assert.ok(renderDiff(d).includes("未知"));
});
test("位置级差分：哪一类退化 / 恢复要单独报出来", () => {
  const before = buildReport({ state: { patch_status: { ...allApplied(), 47: "pending" } }, patches: ALL_PATCHES });
  const after = buildReport({ state: { patch_status: allApplied() }, patches: ALL_PATCHES });
  const up = diffReports(before, after);
  assert.deepEqual(up.positionsChanged.map((p) => p.key), ["role"]);
  assert.equal(up.positionsChanged[0].delta, 1);
  assert.ok(renderDiff(up).includes("恢复位置"));

  const down = diffReports(after, before);
  assert.equal(down.positionsChanged[0].delta, -1);
  assert.ok(renderDiff(down).includes("退化位置"));
});

test("宿主版本变化要显式提示（客户端升级的强信号）", () => {
  const a = buildReport({ state: { patch_status: allApplied(), host_version: "0.2.2-rc.5" }, patches: ALL_PATCHES });
  const b = buildReport({ state: { patch_status: allApplied(), host_version: "0.2.2-rc.9" }, patches: ALL_PATCHES });
  const d = diffReports(a, b);
  assert.equal(d.hostChanged.changed, true);
  assert.ok(renderDiff(d).includes("宿主变化：0.2.2-rc.5 → 0.2.2-rc.9"));
  assert.equal(diffReports(a, a).hostChanged.changed, false);
});

test("注入层与告警进报告：缺 shim 只提示，不改变判定", () => {
  const rep = buildReport({
    state: { patch_status: allApplied(), override_path: "C:/x/prompt-inject.md", override_status: "default", shim_dir: null },
    patches: ALL_PATCHES,
  });
  assert.equal(rep.inject.status, "default");
  assert.equal(rep.inject.shimLocated, false);
  assert.ok(rep.warnings.some((w) => w.includes("shim")), "缺 shim 要有告警");
  assert.equal(rep.verdict, "all_applied", "注入层事实不得擅自改写补丁层判定");
  const md = renderReportMarkdown(rep);
  assert.ok(md.includes("## 注入层"));
  assert.ok(md.includes("未定位（桌面版无 CLI wrapper 属正常）"));
});
test("网络环境：fake-ip 接管只报事实与判词，不改判定", () => {
  const on = buildReport({ state: { patch_status: allApplied() }, patches: ALL_PATCHES, netEnv: { active: true, evidence: ["example.com → 198.18.0.3（池内）"] } });
  assert.equal(on.netEnv.fakeIpActive, true);
  assert.equal(on.verdict, "all_applied", "网络环境不得改写补丁判定");
  const md = renderReportMarkdown(on);
  assert.ok(md.includes("## 网络环境"));
  assert.ok(md.includes("占位地址不代表目标越界"), "要说清占位≠越界");
  assert.ok(!/允许|放行/.test(md.split("## 网络环境")[1].split("## 注入层")[0]), "网络环境段落不许出现放行字样");

  const off = buildReport({ state: { patch_status: allApplied() }, patches: ALL_PATCHES, netEnv: { active: false, evidence: [] } });
  assert.ok(renderReportMarkdown(off).includes("未接管"));
});