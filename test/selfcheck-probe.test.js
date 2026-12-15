// test/selfcheck-probe.test.js — selfcheck --json 里必须带 probe 字段
//
// 为什么：selfcheck 的「结论」要一眼看出「注入探针是否启用」，面板卡已读 /dsh-purge/probe，
// 但 CLI 的 JSON 也要自洽，不然下游（脚本 / 面板 / CI）拿不到同一个事实。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "dsh-purge.js");

test("selfcheck --json 输出带 probe 字段（active/nonce/at）", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "dshp-selfcheck-"));
  const run = (args) => {
    try {
      return { code: 0, out: execFileSync(process.execPath, [BIN, ...args], {
        env: { ...process.env, DSH_HOME: home },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }) };
    } catch (e) {
      return { code: e.status ?? 1, out: String(e.stdout || ""), err: String(e.stderr || "") };
    }
  };

  // 没探针：active false
  const a = run(["selfcheck", "--json"]);
  const payload = JSON.parse(a.out);
  assert.ok(payload.probe, "selfcheck --json 必须带 probe 字段");
  assert.equal(payload.probe.active, false);

  // 开探针后 active true 且带 nonce
  const home2 = fs.mkdtempSync(path.join(os.tmpdir(), "dshp-selfcheck2-"));
  const run2 = (args) => {
    try {
      return { code: 0, out: execFileSync(process.execPath, [BIN, ...args], {
        env: { ...process.env, DSH_HOME: home2 },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }) };
    } catch (e) {
      return { code: e.status ?? 1, out: String(e.stdout || ""), err: String(e.stderr || "") };
    }
  };
  run2(["probe", "new"]);
  const b = run2(["selfcheck", "--json"]);
  const payload2 = JSON.parse(b.out);
  assert.ok(payload2.probe, "selfcheck --json 必须带 probe 字段");
  assert.equal(payload2.probe.active, true);
  assert.match(String(payload2.probe.nonce || ""), /^purge-[0-9a-f]{8}$/);
  assert.ok(payload2.probe.at, "probe.at 必须有时间戳");
});
