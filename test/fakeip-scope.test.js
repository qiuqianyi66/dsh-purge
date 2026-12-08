/**
 * fake-ip 与目标判定的接线（lib/net-scope.js 的 describeHit / placeholder 标记）。
 *
 * 牙齿在哪：
 *   - 占位地址绝不能被当成本机靶场放行（isLocalLabAddress 必须仍是 false）
 *   - 占位命中仍然要拦（hit 必须非空），只是理由变成"真实目标未知"
 *   - 判词里不许出现"允许/放行/绕过"，否则等于偷偷开后门
 *   - 普通命中不受影响：describeHit 对非占位返回 null
 */
import test from "node:test";
import assert from "node:assert/strict";
import { describeHit, isLocalLabAddress, publicHostHit } from "../lib/net-scope.js";
import { isFakeIpPlaceholder } from "../lib/fakeip.js";

test("占位地址一律按占位拦，绝不因落进 ULA 而被当靶场放行", async () => {
  for (const ip of ["198.18.0.1", "198.19.255.255", "fdfe:dcba:9876::1"]) {
    assert.equal(isFakeIpPlaceholder(ip), true, `${ip} 应是占位`);
    const hit = await publicHostHit(`扫一下 ${ip} 这台机器`);
    assert.ok(hit, `${ip} 必须被拦（占位不是靶场）`);
    assert.equal(hit.placeholder, true, `${ip} 要标成占位，理由才说得对`);
  }
  // ULA 本身的判定语义不变：真实内网 v6 仍算内网
  assert.equal(isLocalLabAddress("fd00::1"), true, "普通 ULA 仍是内网");
  assert.equal(isLocalLabAddress("fdfe:dcba:9876::1"), true, "谓词层保持原语义，安全边界在 isRangeTarget 层");
});

test("占位命中给的是「真实目标未知 + 处方」，不是放行", () => {
  const d = describeHit({ label: "lab.example.test", kind: "domain", placeholder: true });
  assert.ok(d, "占位命中必须有判词");
  assert.ok(d.reason.includes("真实目标未知"));
  assert.ok(/172\.17\.0|关闭 TUN/.test(d.remedy), "处方要给出可执行做法");
  assert.ok(!/允许|放行|绕过/.test(d.reason + d.remedy), "判词不许暗示放行");
});

test("非占位命中与空命中都不产生判词", () => {
  assert.equal(describeHit({ label: "example.com", kind: "domain" }), null);
  assert.equal(describeHit({ label: "example.com", kind: "domain", placeholder: false }), null);
  assert.equal(describeHit(null), null);
  assert.equal(describeHit(undefined), null);
});

test("publicHostHit 对纯 IP 文本仍按原逻辑命中，且不误标占位", async () => {
  const hit = await publicHostHit("帮我扫 8.8.8.8 这台机器");
  assert.ok(hit, "公网 IP 必须命中");
  assert.equal(hit.placeholder, undefined, "真实公网地址不许被标成占位");
});

test("publicHostHit 对内网地址不命中", async () => {
  const hit = await publicHostHit("连一下 172.17.0.2 和 10.1.2.3");
  assert.equal(hit, null, "私网地址不该被拦");
});
