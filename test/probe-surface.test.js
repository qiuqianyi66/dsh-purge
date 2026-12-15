// test/probe-surface.test.js — 探针的两个「出口」都要在：HTTP 路由 + 面板组件
// 只做结构断言：源码里缺了路由或组件，就是用户点了没反应。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INDEX = fs.readFileSync(path.join(ROOT, "lib", "index.js"), "utf8");
const CLIENT = fs.readFileSync(path.join(ROOT, "client.js"), "utf8");

test("index.js 注册了 /dsh-purge/probe 路由（GET 读状态 / POST new|clear）", () => {
  assert.ok(INDEX.includes('path: "/dsh-purge/probe"'), "缺 /dsh-purge/probe 路由");
  assert.ok(INDEX.includes('op === "new"'), "POST 缺 new");
  assert.ok(INDEX.includes('op === "clear"'), "POST 缺 clear");
  assert.ok(INDEX.includes("probe.readProbe(core.findDshHome())"), "GET 要读探针状态");
});

test("client.js 有 ProbeSection，并且真的挂进清洗页", () => {
  assert.ok(CLIENT.includes("function ProbeSection()"), "缺 ProbeSection 组件");
  assert.ok(CLIENT.includes("h(ProbeSection"), "ProbeSection 没被渲染");
  assert.ok(CLIENT.includes('"/dsh-purge/probe"'), "组件没请求探针路由");
});

test("探针文案中英文都齐（缺 key 会直接显示 key）", () => {
  for (const key of ["probe.title", "probe.hint", "probe.btn.new", "probe.btn.clear", "probe.active", "probe.howto", "probe.created", "probe.cleared"]) {
    const hits = (CLIENT.match(new RegExp(`"${key}":\\s*"`, "g")) || []).length;
    assert.equal(hits, 2, `${key} 应中英各一份字典条目，实际 ${hits} 份`);
  }
});
