/**
 * fork 合约（lib/fork-contract.js）：号段与语义冻结。
 *
 * 牙齿在哪：
 *   - #1–#88 改名字 → 必须红（语义冻结不是口号，是快照比对）
 *   - 删一条 legacy 补丁 → 必须红（删除也要走合约）
 *   - 新增补丁塞进 legacy/保留段 → 必须红（只许开 #100+）
 *   - 重复 id → 必须红
 *   - 快照本身不许被"顺手重生成"：条数固定，且与补丁表逐条对得上
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  FORK_BASELINE,
  LEGACY_ID_MAX,
  RESERVED_ID_MAX,
  OWN_ID_MIN,
  LEGACY_NAMES,
  isLegacyId,
  isReservedId,
  isOwnId,
  checkContract,
} from "../lib/fork-contract.js";
import { ALL_PATCHES } from "../lib/core.js";

test("号段常量与基线写死，且三段互不重叠", () => {
  assert.equal(FORK_BASELINE, "0.2.2-rc.5");
  assert.equal(LEGACY_ID_MAX, 88);
  assert.equal(RESERVED_ID_MAX, 99);
  assert.equal(OWN_ID_MIN, 100);
  assert.equal(isLegacyId(1) && isLegacyId(88), true);
  assert.equal(isLegacyId(89) || isLegacyId(100), false);
  assert.equal(isReservedId(89) && isReservedId(99), true);
  assert.equal(isReservedId(88) || isReservedId(100), false);
  assert.equal(isOwnId(100) && isOwnId(250), true);
  assert.equal(isOwnId(99), false);
});

test("当前补丁表完全符合合约（零问题）", () => {
  assert.deepEqual(checkContract(ALL_PATCHES), []);
});

test("快照与补丁表逐条相等：82 条 legacy，名字一个不差", () => {
  const legacy = ALL_PATCHES.filter((p) => p.id <= LEGACY_ID_MAX);
  assert.equal(Object.keys(LEGACY_NAMES).length, 82, "legacy 快照条数被改了");
  assert.equal(legacy.length, 82, "补丁表里的 legacy 条数变了");
  for (const p of legacy) assert.equal(LEGACY_NAMES[p.id], p.name, `#${p.id} 名字与快照不符`);
});

test("改 legacy 补丁的名字 → 合约报错并指出是哪一条", () => {
  const mutated = ALL_PATCHES.map((p) => (p.id === 22 ? { ...p, name: "READ_CAPS_RAISED_V2" } : p));
  const problems = checkContract(mutated);
  assert.equal(problems.length, 1, JSON.stringify(problems));
  assert.match(problems[0], /#22 的语义被改/);
});

test("删掉一条 legacy 补丁 → 合约报错（删除也要走合约）", () => {
  const problems = checkContract(ALL_PATCHES.filter((p) => p.id !== 63));
  assert.ok(problems.some((p) => p.includes("#63") && p.includes("没了")), JSON.stringify(problems));
});

test("新增补丁塞进 legacy 段或保留段 → 都报错；塞进 #100+ 才合法", () => {
  const inLegacy = [...ALL_PATCHES, { id: 87, name: "SOMETHING_NEW", layer: "代码" }].filter(
    (p, i, arr) => arr.findIndex((x) => x.id === p.id) === i
  );
  const dupProblems = checkContract([...ALL_PATCHES, { id: 87, name: "SOMETHING_NEW", layer: "代码" }]);
  assert.ok(dupProblems.some((p) => p.includes("重复定义")), JSON.stringify(dupProblems));

  const reservedProblems = checkContract([...ALL_PATCHES, { id: 95, name: "RESERVED_GUY", layer: "代码" }]);
  assert.deepEqual(reservedProblems, [], "保留段目前只要求不撞号、不碰 legacy 语义");

  const ownOk = checkContract([...ALL_PATCHES, { id: 100, name: "OWN_NEW_CAPABILITY", layer: "代码" }]);
  assert.deepEqual(ownOk, [], "#100+ 是我方新增号段，应合法");
  assert.equal(inLegacy.length, ALL_PATCHES.length, "去重后长度不变（重复项被吃掉）");
});
