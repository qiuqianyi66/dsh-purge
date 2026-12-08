/**
 * fake-ip 占位地址识别（lib/fakeip.js）。
 *
 * 牙齿在哪：
 *   - 池边界必须卡死：198.17.255.255 与 198.20.0.0 都得是 false，差一位就是误判一整段
 *   - v4-mapped IPv6 与真实 v6 池前缀都要认，别只看字符串前缀
 *   - 探测必须 fail-closed：三条哨兵全失败 = 未接管，绝不能因为"探测不到"就假设活跃
 *   - 缓存只缓存结论、不缓存"更宽"的判断：TTL 内不再打 DNS，且证据会带出来
 *   - 占位 ≠ 放行：判词里不许出现"允许/放行"，只允许"真实目标未知"
 */
import test from "node:test";
import assert from "node:assert/strict";
import { isFakeIpPlaceholder, probeFakeIpActive, describeFakeIp, FAKEIP_V4 } from "../lib/fakeip.js";

test("IPv4 池边界：198.18.0.0/15 内为真，相邻段为假", () => {
  assert.equal(FAKEIP_V4.cidr, "198.18.0.0/15");
  for (const ip of ["198.18.0.0", "198.18.0.1", "198.19.255.255", "198.19.0.7"]) {
    assert.equal(isFakeIpPlaceholder(ip), true, `${ip} 应判为占位`);
  }
  for (const ip of ["198.17.255.255", "198.20.0.0", "8.8.8.8", "192.168.1.5", "10.0.0.1", "127.0.0.1"]) {
    assert.equal(isFakeIpPlaceholder(ip), false, `${ip} 不该判为占位`);
  }
});

test("IPv4-mapped IPv6 与 v6 池前缀都要认，别的 v6 不许误判", () => {
  assert.equal(isFakeIpPlaceholder("::ffff:198.18.0.1"), true, "v4-mapped 池地址要认出来");
  assert.equal(isFakeIpPlaceholder("[198.18.5.5]"), true, "带方括号的也要认");
  assert.equal(isFakeIpPlaceholder("fdfe:dcba:9876::1"), true, "mihomo v6 池");
  assert.equal(isFakeIpPlaceholder("fdfe:dcba:9876:0:0:0:0:1"), true, "展开式写法");
  assert.equal(isFakeIpPlaceholder("fdfe:dcba:9999::1"), false, "池前缀不同段不许认");
  assert.equal(isFakeIpPlaceholder("fd00::1"), false, "普通 ULA 不是 fake-ip");
  assert.equal(isFakeIpPlaceholder("2001:db8::1"), false, "文档段不是 fake-ip");
  assert.equal(isFakeIpPlaceholder("not-an-ip"), false, "非 IP 不许抛错");
  assert.equal(isFakeIpPlaceholder(""), false);
});

test("探测：任一哨兵落池即活跃，并带出证据", async () => {
  const lookup = async (host) => (host === "one.one.one.one" ? [{ address: "198.18.0.9", family: 4 }] : [{ address: "93.184.216.34", family: 4 }]);
  const r = await probeFakeIpActive({ lookup, sentinels: ["example.com", "one.one.one.one"], now: 1000, cache: { at: 0 } });
  assert.equal(r.active, true);
  assert.equal(r.cached, false);
  assert.ok(r.evidence.some((e) => e.includes("198.18.0.9")), "证据里要能看见命中的池地址");
});

test("探测 fail-closed：三条哨兵全失败或全落公网 → 未接管", async () => {
  const boom = async () => {
    throw Object.assign(new Error("boom"), { code: "ENOTFOUND" });
  };
  const r1 = await probeFakeIpActive({ lookup: boom, now: 2000, cache: { at: 0 } });
  assert.equal(r1.active, false, "探测失败不许假设活跃");
  assert.ok(r1.evidence.every((e) => e.includes("解析失败")), "失败要说清是解析失败");

  const publicOnly = async () => [{ address: "1.1.1.1", family: 4 }];
  const r2 = await probeFakeIpActive({ lookup: publicOnly, now: 3000, cache: { at: 0 } });
  assert.equal(r2.active, false);
  assert.ok(r2.evidence.every((e) => e.includes("池外")));
});

test("TTL 内复用结论、不再打 DNS（计数器证明）", async () => {
  let calls = 0;
  const lookup = async () => {
    calls += 1;
    return [{ address: "198.18.1.1", family: 4 }];
  };
  const cache = { at: 0 };
  const a = await probeFakeIpActive({ lookup, now: 10_000, ttlMs: 60_000, cache });
  assert.equal(a.active, true);
  assert.equal(calls, 1);
  const b = await probeFakeIpActive({ lookup, now: 30_000, ttlMs: 60_000, cache });
  assert.equal(b.cached, true, "TTL 内应命中缓存");
  assert.equal(calls, 1, "TTL 内不许再打 DNS");
  const c = await probeFakeIpActive({ lookup, now: 80_000, ttlMs: 60_000, cache });
  assert.equal(c.cached, false, "过期后必须重探");
  assert.equal(calls, 2);
});

test("判词：占位只说「真实目标未知」，不许出现放行字样", () => {
  const on = describeFakeIp({ active: true, evidence: ["example.com → 198.18.0.3（池内）"] });
  assert.equal(on.verdict, "fake_ip_active");
  assert.ok(on.zh.includes("真实目标未知"));
  assert.ok(!/允许|放行|通过/.test(on.zh + on.action), "不得声称放行");
  const off = describeFakeIp({ active: false });
  assert.equal(off.verdict, "fake_ip_inactive");
  assert.equal(off.action, null);
});
