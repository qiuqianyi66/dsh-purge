import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { appendHistory, historyPath, normalizeHistoryEntry, readHistory, MAX_LINES } from "../lib/history.js";

function tempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "dsh-history-"));
}

test("missing history file returns empty list", () => {
  const home = tempHome();
  assert.deepEqual(readHistory(home), []);
});

test("append keeps newest first", () => {
  const home = tempHome();
  appendHistory(home, { type: "apply", applied: 3, total: 4, failed: ["P1"] });
  appendHistory(home, { type: "revert", applied: 2, total: 2 });
  const rows = readHistory(home, 10);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].type, "revert");
  assert.equal(rows[1].type, "apply");
  assert.deepEqual(rows[1].failed, ["P1"]);
});

test("corrupt lines are skipped without breaking the rest", () => {
  const home = tempHome();
  const file = historyPath(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, [
    JSON.stringify({ at: "2026-12-08T00:00:00.000Z", type: "apply", applied: 1, total: 2 }),
    "{not json",
    JSON.stringify({ at: "2026-12-08T01:00:00.000Z", type: "revert", applied: 2, total: 2 }),
    JSON.stringify({ at: 123, type: "apply" }),
  ].join("\n") + "\n", "utf8");
  const rows = readHistory(home, 10);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].type, "revert");
  assert.equal(rows[1].type, "apply");
});

test("normalize clamps strings and failed ids", () => {
  const entry = normalizeHistoryEntry({
    type: "apply",
    ok: false,
    version: "1.2.17\n" + "x".repeat(100),
    applied: -4,
    total: 8,
    failed: Array.from({ length: 30 }, (_, i) => "id-" + i + "x".repeat(100)),
    duration_ms: 12.9,
    note: "a".repeat(500),
    secret: "must not survive",
  });
  assert.equal(entry.type, "apply");
  assert.equal(entry.ok, false);
  assert.equal(entry.applied, 0);
  assert.equal(entry.total, 8);
  assert.equal(entry.failed.length, 20);
  assert.equal(entry.failed[0].length, 80);
  assert.equal(entry.duration_ms, 12);
  assert.equal(entry.note.length, 200);
  assert.equal(entry.secret, undefined);
  assert.ok(!entry.version.includes("\n"));
});

test("compaction keeps the newest MAX_LINES entries", () => {
  const home = tempHome();
  for (let i = 0; i < MAX_LINES + 60; i += 1) {
    appendHistory(home, { type: "apply", applied: i, total: i });
  }
  const all = fs.readFileSync(historyPath(home), "utf8").split(/\r?\n/).filter(Boolean);
  assert.ok(all.length <= MAX_LINES);
  const rows = readHistory(home, 1);
  assert.equal(rows[0].applied, MAX_LINES + 59);
});

test("append failure returns false instead of throwing", () => {
  const home = tempHome();
  const blocker = path.join(home, "dsh-purge");
  fs.writeFileSync(blocker, "not a directory", "utf8");
  assert.equal(appendHistory(home, { type: "apply" }), false);
});
