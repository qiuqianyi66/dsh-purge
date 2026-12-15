// test/probe.test.js — 运行时探针（P0：证明注入真的到达模型）
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  PROBE_TTL_MS,
  PROBE_SECTION,
  probePath,
  readProbe,
  createProbe,
  clearProbe,
  probeText,
  probeMessage,
} from "../lib/probe.js";

function tmpHome(label) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `dshp-probe-${label}-`));
}

test("没有探针时 probeText 返回空串（零注入）", () => {
  const home = tmpHome("none");
  assert.equal(readProbe(home), null);
  assert.equal(probeText(home), "");
});

test("createProbe 写盘、readProbe 读回，probeText 带上 nonce", () => {
  const home = tmpHome("roundtrip");
  const p = createProbe(home);
  assert.match(p.nonce, /^purge-[0-9a-f]{8}$/);
  assert.equal(p.message, probeMessage(p.nonce));
  assert.ok(fs.existsSync(probePath(home)));

  const got = readProbe(home);
  assert.equal(got.nonce, p.nonce);
  assert.equal(got.at, p.at);

  const text = probeText(home);
  assert.ok(text.includes(p.nonce), "probeText 必须带上 nonce");
  assert.ok(text.includes("<dsh_probe>"));
  assert.equal(text, probeText(home), "同一次读取结果稳定");
});

test("TTL 过期：readProbe 返回 null 并删掉过期文件", () => {
  const home = tmpHome("ttl");
  const p = createProbe(home, 1000);
  assert.ok(readProbe(home, 1000 + PROBE_TTL_MS + 1) === null);
  assert.equal(fs.existsSync(probePath(home)), false, "过期探针必须被清掉");
  assert.equal(probeText(home), "");
  // 边界内仍有效
  const home2 = tmpHome("ttl-edge");
  const p2 = createProbe(home2, 1000);
  assert.equal(readProbe(home2, 1000 + PROBE_TTL_MS).nonce, p2.nonce);
});

test("坏 JSON / 空 nonce 一律当没有探针，不抛异常", () => {
  const home = tmpHome("broken");
  const file = probePath(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "{not json", "utf8");
  assert.equal(readProbe(home), null);
  assert.equal(probeText(home), "");
  fs.writeFileSync(file, JSON.stringify({ nonce: "", at: Date.now() }), "utf8");
  assert.equal(readProbe(home), null);
});

test("clearProbe 删文件；重复 clear 返回 false 不抛", () => {
  const home = tmpHome("clear");
  createProbe(home);
  assert.equal(clearProbe(home), true);
  assert.equal(clearProbe(home), false);
  assert.equal(readProbe(home), null);
});

test("探针文件只写 nonce 与时间，不落用户内容", () => {
  const home = tmpHome("shape");
  createProbe(home, 42);
  const raw = JSON.parse(fs.readFileSync(probePath(home), "utf8"));
  assert.deepEqual(Object.keys(raw).sort(), ["at", "nonce"]);
  assert.equal(raw.at, 42);
});

test("registerPromptSections 注册 dsh-purge:probe 段：无探针空串，有探针带 nonce", async () => {
  const { registerPromptSections } = await import("../lib/index.js");
  const home = tmpHome("section");
  const prev = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  try {
    const sections = [];
    const ctx = {
      systemPrompt: { section: (s) => { sections.push(s); return () => {}; } },
    };
    registerPromptSections(ctx, { enabled: true, capabilityProtocol: false });
    const sec = sections.find((s) => s.name === PROBE_SECTION);
    assert.ok(sec, "probe 段必须注册");
    assert.equal(sec.text({}), "", "没有探针时零注入");
    const p = createProbe(home);
    const text = String(sec.text({}));
    assert.ok(text.includes(p.nonce), "有探针时正文必须带 nonce");
    clearProbe(home);
    assert.equal(sec.text({}), "", "清掉后恢复空串");
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prev;
  }
});
