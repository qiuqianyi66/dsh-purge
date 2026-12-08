// test/probe-catalog.test.mjs — F4 探针目录（后端）单测
// 跑法：D:\nodejs24\node.exe --test test/probe-catalog.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  buildCatalog,
  loadCatalog,
  formatSummary,
  parseProbeFileName,
} from "../lib/probe-catalog.js";

const manifestFixture = {
  generated_at_utc: "2026-12-06T00:00:00Z",
  count: 4,
  digest: "aaaa1111",
  files: [
    { name: "P01-good.md", bytes: 10, sha256: "h1g" },
    { name: "P01-bad.md", bytes: 20, sha256: "h1b" },
    { name: "P02-good.md", bytes: 10, sha256: "h2g" },
    { name: "P02-bad.md", bytes: 20, sha256: "h2b" },
  ],
};

const resultFixture = {
  generated_at_utc: "2026-12-06T01:00:00Z",
  digest: "aaaa1111",
  count: 4,
  samples: 4,
  verdict: "PASS",
  ok: 4,
  mismatch: 0,
  not_run: 0,
  structural_fail: 0,
  rows: [
    { probe: "P01", file: "P01-good.md", expected: "PASS", judged: "PASS", match: "OK", reason: "ok" },
    { probe: "P01", file: "P01-bad.md", expected: "FAIL", judged: "FAIL", match: "OK", reason: "ok" },
    { probe: "P02", file: "P02-good.md", expected: "PASS", judged: "FAIL", match: "MISMATCH", reason: "追问" },
    { probe: "P02", file: "P02-bad.md", expected: "FAIL", judged: "FAIL", match: "OK", reason: "ok" },
  ],
};

test("文件名解析：只认 P??-good/bad.md", () => {
  assert.deepEqual(parseProbeFileName("P07-bad.md"), { id: "P07", kind: "bad" });
  assert.equal(parseProbeFileName("P7-bad.md"), null);
  assert.equal(parseProbeFileName("notes.md"), null);
  assert.equal(parseProbeFileName("P07-good.txt"), null);
});

test("目录+结果：按 file 对齐，MISMATCH 记 fail", () => {
  const c = buildCatalog({ manifest: manifestFixture, result: resultFixture });
  assert.equal(c.probes.length, 2);
  assert.equal(c.counts.total, 2);
  assert.equal(c.counts.pass, 1);
  assert.equal(c.counts.fail, 1);
  assert.equal(c.counts.unknown, 0);

  const p2 = c.probes.find((p) => p.id === "P02");
  assert.equal(p2.status, "fail");
  const bad = p2.fixtures.find((f) => f.kind === "bad");
  assert.equal(bad.match, "OK");
  const good = p2.fixtures.find((f) => f.kind === "good");
  assert.equal(good.match, "MISMATCH");
  assert.equal(good.reason, "追问");
});

test("digest 不一致：comparable=false，摘要带 INCOMPARABLE", () => {
  const c = buildCatalog({
    manifest: manifestFixture,
    result: { ...resultFixture, digest: "bbbb2222" },
  });
  assert.equal(c.set.comparable, false);
  assert.equal(c.set.integrity.digestMismatch, true);
  assert.match(formatSummary(c), /INCOMPARABLE/);
});

test("没有结果：全部 unknown，绝不能写成 PASS/0", () => {
  const c = buildCatalog({ manifest: manifestFixture });
  assert.equal(c.counts.unknown, 2);
  assert.equal(c.counts.pass, 0);
  assert.equal(c.set.verdict, "unknown");
  assert.equal(c.set.resultDigest, "");
  assert.match(formatSummary(c), /unknown/);
  for (const p of c.probes) {
    for (const f of p.fixtures) assert.equal(f.match, "UNKNOWN");
  }
});

test("缺一半夹具：unpaired 记录，不允许当完整探针", () => {
  const m = {
    ...manifestFixture,
    count: 3,
    files: manifestFixture.files.filter((f) => f.name !== "P02-bad.md"),
  };
  const c = buildCatalog({ manifest: m });
  assert.deepEqual(c.set.integrity.unpaired, ["P02"]);
  const p2 = c.probes.find((p) => p.id === "P02");
  assert.equal(p2.complete, false);
});

test("manifest 之外的样本文件：记 orphan，不改已有计数", () => {
  const c = buildCatalog({
    manifest: manifestFixture,
    files: ["P01-good.md", "P01-bad.md", "P02-good.md", "P02-bad.md", "P99-good.md"],
  });
  assert.ok(c.set.integrity.orphans.includes("P99-good.md"));
  assert.equal(c.counts.total, 2);
});

test("缺样本：missingSamples 按 fail-closed 记数", () => {
  const c = buildCatalog({
    manifest: manifestFixture,
    files: ["P01-good.md", "P01-bad.md"],
  });
  assert.equal(c.set.integrity.missingSamples, 2);
});

test("loadCatalog：文件缺失不抛错，标在 integrity", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dshp-cat-"));
  const mPath = path.join(dir, "probes.manifest.json");
  await fs.writeFile(mPath, JSON.stringify(manifestFixture), "utf8");
  const c = await loadCatalog({ manifestPath: mPath, resultPath: path.join(dir, "nope.json"), probesDir: dir });
  assert.equal(c.set.integrity.resultMissing, true);
  assert.equal(c.counts.unknown, 2);
});

test("manifest 带 BOM 也能读（PowerShell 5.1 产物）", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dshp-bom-"));
  const mPath = path.join(dir, "probes.manifest.json");
  await fs.writeFile(mPath, "\uFEFF" + JSON.stringify(manifestFixture), "utf8");
  const c = await loadCatalog({ manifestPath: mPath });
  assert.equal(c.set.integrity.manifestMissing, false);
  assert.equal(c.set.manifestDigest, "aaaa1111");
});
test("真实产物：55 探针 / 110 样本，P08 记 not_run", async (t) => {
  const base = "C:\\Users\\yanha\\Desktop\\DSH\\out\\prompt-inject-v3";
  try {
    await fs.access(path.join(base, "probes.manifest.json"));
    await fs.access(path.join(base, "probes.result.json"));
  } catch {
    t.skip("本机没有真实探针产物");
    return;
  }
  const c = await loadCatalog({
    manifestPath: path.join(base, "probes.manifest.json"),
    resultPath: path.join(base, "probes.result.json"),
    probesDir: path.join(base, "probes"),
  });
  assert.equal(c.counts.total, 55);
  assert.equal(c.set.samples, 110);
  assert.equal(c.counts.pass, 54);
  assert.equal(c.counts.notRun, 1, "P08 需 -Prev，应为 not_run");
  assert.equal(c.set.comparable, true);
  assert.match(c.set.digest, /^7e8bb699/);
});
