// test/cli-subcommands.test.js — 子命令面（selfcheck 之外：probe / audit / snapshots / rollback / usage / prune）
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { createSnapshot } from "../lib/snapshot.js";

const BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "dsh-purge.js");

function run(home, args) {
  try {
    const out = execFileSync(process.execPath, [BIN, ...args], {
      env: { ...process.env, DSH_HOME: home },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: String(e.stdout || ""), err: String(e.stderr || "") };
  }
}

function tmpHome(label) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `dshp-cli-${label}-`));
}

test("probe new / show / clear 走 CLI，--json 可机读", () => {
  const home = tmpHome("probe");
  const created = run(home, ["probe", "new", "--json"]);
  assert.equal(created.code, 0, created.err);
  const p = JSON.parse(created.out);
  assert.match(p.nonce, /^purge-[0-9a-f]{8}$/);

  const shown = JSON.parse(run(home, ["probe", "show", "--json"]).out);
  assert.equal(shown.active, true);
  assert.equal(shown.probe.nonce, p.nonce);

  const cleared = JSON.parse(run(home, ["probe", "clear", "--json"]).out);
  assert.equal(cleared.cleared, true);
  assert.equal(JSON.parse(run(home, ["probe", "--json"]).out).active, false);
});

test("audit 读 history.jsonl，最新在前、--limit 生效", () => {
  const home = tmpHome("audit");
  const dir = path.join(home, "dsh-purge");
  fs.mkdirSync(dir, { recursive: true });
  const lines = [
    { at: "2026-12-01T00:00:00.000Z", type: "apply", version: "1.2.20", applied: 1, total: 2, failed: [] },
    { at: "2026-12-02T00:00:00.000Z", type: "revert", version: "1.2.20", applied: 2, total: 2, failed: [] },
    "not-json-line",
  ];
  fs.writeFileSync(path.join(dir, "history.jsonl"), lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") + "\n");

  const all = JSON.parse(run(home, ["audit", "--json"]).out);
  assert.equal(all.count, 2);
  assert.equal(all.items[0].type, "revert", "最新在前");

  const one = JSON.parse(run(home, ["audit", "--limit", "1", "--json"]).out);
  assert.equal(one.count, 1);
  assert.equal(one.items[0].type, "revert");
});

test("snapshots / usage / prune 走 CLI：预览不删，--yes 才删最旧", async () => {
  const home = tmpHome("snap");
  const target = path.join(home, "host", "file.js");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, "v1", "utf8");

  const ids = [];
  for (let i = 0; i < 3; i += 1) {
    const r = await createSnapshot({ dshHome: home, files: [target], reason: "apply", version: "1.2.20" });
    assert.equal(r.ok, true);
    ids.push(r.id);
  }

  const list = JSON.parse(run(home, ["snapshots", "--json"]).out);
  assert.equal(list.items.length, 3);
  assert.ok(list.total_bytes > 0);

  const usage = JSON.parse(run(home, ["usage", "--json"]).out);
  assert.equal(usage.count, 3);
  assert.equal(usage.caps.keep, 5);

  const preview = JSON.parse(run(home, ["prune", "--keep", "1", "--json"]).out);
  assert.equal(preview.dryRun, true);
  assert.equal(preview.wouldRemove.length, 2);
  assert.equal(JSON.parse(run(home, ["snapshots", "--json"]).out).items.length, 3, "预览不能删");

  const done = JSON.parse(run(home, ["prune", "--keep", "1", "--yes", "--json"]).out);
  assert.equal(done.removed.length, 2);
  assert.equal(JSON.parse(run(home, ["snapshots", "--json"]).out).items.length, 1);
});

test("rollback：--dry-run 只报计划；--yes 回滚并先留 pre-restore 快照", async () => {
  const home = tmpHome("rollback");
  const target = path.join(home, "host", "file.js");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, "original", "utf8");

  const snap = await createSnapshot({ dshHome: home, files: [target], reason: "apply", version: "1.2.20" });
  assert.equal(snap.ok, true);
  fs.writeFileSync(target, "changed", "utf8");

  const dry = JSON.parse(run(home, ["rollback", snap.id, "--dry-run", "--json"]).out);
  assert.equal(dry.ok, true);
  assert.equal(dry.planned.filter((a) => a.changed).length, 1);
  assert.equal(fs.readFileSync(target, "utf8"), "changed", "dry-run 不能写盘");

  const noYes = JSON.parse(run(home, ["rollback", snap.id, "--json"]).out);
  assert.equal(noYes.ok, false);
  assert.equal(noYes.needs_confirm, true, "没加 --yes 不能真回滚");
  assert.equal(fs.readFileSync(target, "utf8"), "changed");

  const done = JSON.parse(run(home, ["rollback", snap.id, "--yes", "--json"]).out);
  assert.equal(done.ok, true);
  assert.equal(fs.readFileSync(target, "utf8"), "original");
  assert.ok(done.pre_snapshot, "回滚前必须留 pre-restore 快照");
  assert.equal(JSON.parse(run(home, ["snapshots", "--json"]).out).items.length, 2);
});
