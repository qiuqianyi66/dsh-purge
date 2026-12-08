/**
 * 破甲账本（lib/ledger.js）。
 *
 * 牙齿在哪：
 *   - 改任意一条的内容 → 必须在校验时点名第几条断裂，而不是"看起来还行"
 *   - 删中间一条 → 必须断链（prev 对不上），且报出位置
 *   - 首条必须指向 genesis；坏行不许静默丢弃
 *   - 同内容不同键序必须同哈希（否则链会因序列化抖动而假断）
 *   - 账本是只追加：空目录写入后才出现文件，且不覆盖既有条目
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  appendLedgerEntry,
  readLedger,
  verifyLedger,
  entryFromReport,
  hashEntry,
  ledgerPath,
  renderLedger,
  entryFromApply,
  diffLedgerEntries,
  renderLedgerDiff,
  LEDGER_SCHEMA,
} from "../lib/ledger.js";

function tmpHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "purge-ledger-"));
}
const sampleReport = (over = {}) => ({
  generatedAt: "2026-11-26T12:00:00.000Z",
  pluginVersion: "1.3.1",
  host: { version: "0.2.2-rc.5", surface: "desktop" },
  totals: { total: 83, applied: 71, pending: 0, drifted: 0, na: 12, unknown: 0 },
  verdict: "all_applied",
  backups: { count: 54, bytes: 1, stale: 0 },
  netEnv: { fakeIpActive: false },
  blockers: [],
  ...over,
});

test("空账本：文件不存在时读出空表，校验通过且为 0 条", () => {
  const home = tmpHome();
  try {
    const r = readLedger(home);
    assert.deepEqual(r.entries, []);
    assert.equal(fs.existsSync(ledgerPath(home)), false, "只读不该建文件");
    const v = verifyLedger(home);
    assert.equal(v.ok, true);
    assert.equal(v.count, 0);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("追加三条：链完整、prev 逐条相连、首条指向 genesis", () => {
  const home = tmpHome();
  try {
    const a = appendLedgerEntry({ dshHome: home, entry: entryFromReport(sampleReport()) });
    const b = appendLedgerEntry({ dshHome: home, entry: entryFromReport(sampleReport({ verdict: "needs_action", blockers: [{ id: 47 }] })) });
    const c = appendLedgerEntry({ dshHome: home, entry: entryFromReport(sampleReport()) });
    assert.deepEqual([a.index, b.index, c.index], [1, 2, 3]);
    assert.equal(b.prevHash, a.hash, "第二条 prev 必须是第一条的 hash");
    const { entries } = readLedger(home);
    assert.equal(entries[0].prev, "genesis");
    assert.equal(entries.length, 3);
    const v = verifyLedger(home);
    assert.equal(v.ok, true, v.reason || "");
    assert.equal(v.count, 3);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("改内容 → 校验点名第几条被改过（不是笼统报错）", () => {
  const home = tmpHome();
  try {
    appendLedgerEntry({ dshHome: home, entry: entryFromReport(sampleReport()) });
    appendLedgerEntry({ dshHome: home, entry: entryFromReport(sampleReport({ verdict: "needs_action" })) });
    const file = ledgerPath(home);
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
    const rec = JSON.parse(lines[1]);
    rec.verdict = "all_applied"; // 偷偷把"有条目要处理"改成"全绿"
    lines[1] = JSON.stringify(rec);
    fs.writeFileSync(file, lines.join("\n") + "\n", "utf8");

    const v = verifyLedger(home);
    assert.equal(v.ok, false, "篡改必须被发现");
    assert.equal(v.brokenAt, 2);
    assert.match(v.reason, /被改过/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("删中间一条 → 断链并报位置", () => {
  const home = tmpHome();
  try {
    for (const i of [1, 2, 3]) appendLedgerEntry({ dshHome: home, entry: entryFromReport(sampleReport({ note: `n${i}` })) });
    const file = ledgerPath(home);
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
    lines.splice(1, 1);
    fs.writeFileSync(file, lines.join("\n") + "\n", "utf8");
    const v = verifyLedger(home);
    assert.equal(v.ok, false);
    assert.equal(v.brokenAt, 2, "删掉第二条后，问题在第 2 条（原第三条）处暴露");
    assert.match(v.reason, /prev/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("坏行不静默丢弃：解析失败要报行号，且整体判失败", () => {
  const home = tmpHome();
  try {
    appendLedgerEntry({ dshHome: home, entry: entryFromReport(sampleReport()) });
    fs.appendFileSync(ledgerPath(home), "{not json\n", "utf8");
    const r = readLedger(home);
    assert.equal(r.entries.length, 1);
    assert.equal(r.badLines.length, 1);
    assert.equal(r.badLines[0].line, 2);
    const v = verifyLedger(home);
    assert.equal(v.ok, false);
    assert.match(v.reason, /无法解析/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("同内容不同键序 → 同哈希（链不会因序列化抖动假断）", () => {
  const e1 = { b: 2, a: 1, nested: { y: true, x: null } };
  const e2 = { nested: { x: null, y: true }, a: 1, b: 2 };
  assert.equal(hashEntry("genesis", e1), hashEntry("genesis", e2));
  assert.notEqual(hashEntry("genesis", e1), hashEntry("other", e1), "prev 必须参与哈希");
});

test("entryFromReport 压得准：只留可核验字段，不带整份报告", () => {
  const e = entryFromReport(sampleReport());
  assert.equal(e.schema, LEDGER_SCHEMA);
  assert.equal(e.verdict, "all_applied");
  assert.equal(e.totals.applied, 71);
  assert.deepEqual(e.blockers, []);
  assert.equal(JSON.stringify(e).includes("positions"), false, "账本不存整份报告");
  assert.equal(entryFromReport(sampleReport({ blockers: [{ id: 47 }, { id: 57 }] })).blockers.join(","), "47,57");
});

test("renderLedger 给出条数、链状态与最近条目", () => {
  const home = tmpHome();
  try {
    appendLedgerEntry({ dshHome: home, entry: entryFromReport(sampleReport()) });
    const { entries } = readLedger(home);
    const txt = renderLedger({ entries, verified: verifyLedger(home) });
    assert.match(txt, /破甲账本 \/ ledger（1 条，链完整）/);
    assert.match(txt, /71 已破甲\/0 待应用/);
    assert.match(txt, /all_applied/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("账本差分：掉了哪几条、间隔多久、宿主有没有换", () => {
  const a = { at: "2026-11-26T10:00:00.000Z", verdict: "all_applied", totals: { applied: 71, pending: 0 }, host: { version: "0.2.2-rc.5" }, blockers: [] };
  const b = { at: "2026-11-26T10:05:00.000Z", verdict: "needs_action", totals: { applied: 68, pending: 2 }, host: { version: "0.2.2-rc.5" }, blockers: [{ id: 47 }, { id: 57 }] };
  const d = diffLedgerEntries(a, b, { fromIndex: 1, toIndex: 2 });
  assert.deepEqual(d.regressed, [47, 57], "新出现的欠账要报出来");
  assert.deepEqual(d.recovered, []);
  assert.equal(d.hostChanged, false);
  assert.equal(d.gapMs, 300000);
  const txt = renderLedgerDiff(d);
  assert.match(txt, /间隔 5 分钟/);
  assert.match(txt, /新欠账 2 条：#47 #57/);
  assert.match(txt, /破甲掉了/);
});

test("账本差分：补齐方向给出「补齐了」，无变化时要直说", () => {
  const a = { at: "2026-11-26T10:00:00.000Z", verdict: "needs_action", totals: { applied: 68, pending: 2 }, host: { version: "0.2.2-rc.5" }, blockers: [{ id: 47 }, { id: 57 }] };
  const b = { at: "2026-11-26T11:00:00.000Z", verdict: "all_applied", totals: { applied: 71, pending: 0 }, host: { version: "0.2.2-rc.5" }, blockers: [] };
  const up = diffLedgerEntries(a, b);
  assert.deepEqual(up.recovered, [47, 57]);
  assert.match(renderLedgerDiff(up), /把欠账补齐了/);
  const same = diffLedgerEntries(a, a);
  assert.match(renderLedgerDiff(same), /覆盖没有变化/);
});

test("账本差分：宿主版本变化要明说", () => {
  const a = { at: "2026-11-26T10:00:00.000Z", verdict: "all_applied", totals: { applied: 71, pending: 0 }, host: { version: "0.2.2-rc.5" }, blockers: [] };
  const b = { ...a, host: { version: "0.2.2-rc.9" } };
  const d = diffLedgerEntries(a, b);
  assert.equal(d.hostChanged, true);
  assert.match(renderLedgerDiff(d), /宿主版本变了/);
});
test("apply 动作也进账：kind=apply，host 版本与时间齐全", () => {
  const e = entryFromApply({ hostVersion: "0.2.2-rc.5", surface: "desktop", patchCount: 83, note: "cli --apply" });
  assert.equal(e.kind, "apply");
  assert.equal(e.verdict, "applied");
  assert.equal(e.host.version, "0.2.2-rc.5");
  assert.equal(e.totals.total, 83);
  assert.equal(e.blockers.length, 0);
  assert.ok(!Number.isNaN(Date.parse(e.at)), "at 必须是合法时间");
  const home = tmpHome();
  try {
    appendLedgerEntry({ dshHome: home, entry: e });
    const v = verifyLedger(home);
    assert.equal(v.ok, true, v.reason || "");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});