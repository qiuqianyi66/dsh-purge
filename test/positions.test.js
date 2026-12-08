/**
 * 破甲覆盖报表（lib/positions.js）。
 *
 * 牙齿在哪：
 *   - 83 条补丁每条必须**恰好**落在一个位置里：漏一条 → 「破了哪」少报；重一条 → 状态重复计数
 *   - POSITIONS 里不许出现 ALL_PATCHES 不存在的 id（防补丁删了、归类表没跟着删）
 *   - 汇总的 applied/pending/drifted/na 之和必须等于 total，不能各算各的
 *   - 渲染必须把十个位置都打出来，少一个就是报表漏项
 */
import test from "node:test";
import assert from "node:assert/strict";
import { POSITIONS, positionOf, summarizePositions, renderPositions, renderPositionDetail, renderUpgradeHint } from "../lib/positions.js";
import { ALL_PATCHES } from "../lib/core.js";

test("83 条补丁每条恰好归一个位置，不多不少", () => {
  const seen = new Map();
  for (const p of POSITIONS) {
    for (const id of p.ids) {
      assert.ok(!seen.has(id), `#${id} 同时出现在「${seen.get(id)}」和「${p.title}」`);
      seen.set(id, p.title);
    }
  }
  const missing = ALL_PATCHES.filter((p) => !seen.has(p.id)).map((p) => `#${p.id} ${p.name}`);
  assert.deepEqual(missing, [], "这些补丁没有归到任何位置，报表会漏报");
  assert.equal(seen.size, ALL_PATCHES.length, `归类表 ${seen.size} 条 ≠ 补丁表 ${ALL_PATCHES.length} 条`);
});

test("归类表里不许有补丁表里不存在的 id", () => {
  const real = new Set(ALL_PATCHES.map((p) => p.id));
  const ghosts = POSITIONS.flatMap((p) => p.ids.filter((id) => !real.has(id)).map((id) => `#${id} @ ${p.title}`));
  assert.deepEqual(ghosts, [], "补丁已删但归类表还在引用");
});

test("positionOf 对已归类的 id 返回 key，对未知 id 返回 null", () => {
  assert.equal(positionOf(89), "session");
  assert.equal(positionOf(63), "plan");
  assert.equal(positionOf(99999), null);
});

test("汇总：四态之和等于 total，且状态逐一落位", () => {
  const status = {};
  for (const p of ALL_PATCHES) status[p.id] = "applied";
  status[63] = "pending"; // plan 唯一一条
  status[4] = "drifted"; // role 里的一条
  for (const p of ALL_PATCHES) if (![63, 4].includes(p.id)) status[p.id] = status[p.id] || "applied";
  // 把 role 剩下的一次性设成 na，验证 na 计数
  const role = POSITIONS.find((p) => p.key === "role");
  for (const id of role.ids) if (id !== 4) status[id] = "na";

  const rows = summarizePositions(status, ALL_PATCHES);
  for (const r of rows) {
    assert.equal(r.applied + r.pending + r.drifted + r.na + r.unknown, r.total, `${r.title} 四态之和 ≠ total`);
  }
  const plan = rows.find((r) => r.key === "plan");
  assert.equal(plan.pending, 1);
  const roleRow = rows.find((r) => r.key === "role");
  assert.equal(roleRow.drifted, 1);
  assert.equal(roleRow.na, role.ids.length - 1);
});

test("渲染十个位置全覆盖，并给出合计", () => {
  const rows = summarizePositions({}, ALL_PATCHES);
  const text = renderPositions(rows);
  for (const p of POSITIONS) assert.ok(text.includes(p.title), `报表缺「${p.title}」`);
  assert.ok(text.includes("合计 83 条"), "合计行缺失或分母不是 83");
  assert.equal(rows.length, 10);
});

test("升级体检提示：过期基线必给处方，且不假装动手", () => {
  const hit = renderUpgradeHint({ stale: 2 });
  assert.ok(hit.includes("2 个备份"), "要报出过期基线数量");
  assert.ok(hit.includes("--apply"), "要给出重打处方");
  assert.ok(hit.includes("--diagnose"), "要要求复核");
  assert.ok(!hit.includes("已重打"), "只读提示不得声称已经动手");
});

test("升级体检提示：版本不一致要说出来，一致则沉默", () => {
  assert.equal(renderUpgradeHint({ hostVersion: "0.2.2-rc.5", patchTarget: "0.2.2-rc.5" }), "");
  // 真机踩过的假阳性：声明是并集 "rc.3 | rc.5"，字符串不等≠不支持
  assert.equal(renderUpgradeHint({ hostVersion: "0.2.2-rc.5", patchTarget: "0.2.2-rc.3 | 0.2.2-rc.5" }), "", "并集声明不许报警");
  const mismatch = renderUpgradeHint({ hostVersion: "0.2.2-rc.9", patchTarget: "0.2.2-rc.5" });
  assert.ok(mismatch.includes("0.2.2-rc.9") && mismatch.includes("--preupdate"));
});

test("升级体检提示：干净时返回空串，不刷屏", () => {
  assert.equal(renderUpgradeHint({}), "");
  assert.equal(renderUpgradeHint(), "");
});

test("skipped / noop / applied_by_marker 与 report 口径一致，不许落到未知", () => {
  const status = {};
  for (const p of ALL_PATCHES) status[p.id] = "applied";
  status[80] = "skipped"; // 宿主默认态满足
  status[89] = "applied_by_marker"; // 由标记判定命中
  const rows = summarizePositions(status, ALL_PATCHES);
  const sum = rows.reduce((a, r) => ({
    applied: a.applied + r.applied, unknown: a.unknown + r.unknown, na: a.na + r.na,
  }), { applied: 0, unknown: 0, na: 0 });
  assert.equal(sum.unknown, 0, "skipped/marker 命中不许被当成未知");
  assert.equal(sum.applied, ALL_PATCHES.length - 1, "applied_by_marker 计入已破甲");
  assert.equal(sum.na, 1, "skipped 计入「宿主不欠这条」");
});

test("位置明细：待处理与「宿主不欠」的 id 分别带出来，渲染不漏位置", () => {
  const status = {};
  for (const p of ALL_PATCHES) status[p.id] = "applied";
  status[47] = "pending"; // 角色与身份
  status[49] = "drifted"; // 角色与身份
  status[71] = "na"; // 角色与身份
  const rows = summarizePositions(status, ALL_PATCHES);
  const role = rows.find((r) => r.key === "role");
  assert.deepEqual(role.pendingIds, [47, 49], "待处理与漂移都要进「欠」清单");
  assert.deepEqual(role.skippedIds, [71]);
  const detail = renderPositionDetail(rows);
  assert.ok(detail.includes("欠：#47 #49"));
  assert.ok(detail.includes("不欠：#71"));
  for (const p of POSITIONS) assert.ok(detail.includes(p.title), `明细缺「${p.title}」`);
});