// fake-ip 占位地址识别（RFC 2544 基准测试网段 198.18.0.0/15 与 mihomo 的 IPv6 池）。
//
// 为什么需要它：Clash / mihomo 一类代理以 fake-ip 接管 DNS，域名会解析成池内地址，
// 由本地 TUN 再转发到真实目的地。宿主与我们的判定只看到 198.18.x.x，就会把它当成
// 公网目标 —— 于是用户自己的靶场域名被判成"越界"。这不是放宽，是判错了。
//
// 本模块只做两件事：识别占位地址、探测代理是否真的在接管（按需探测，绝不缓存"更宽"的结论）。
// 判定结果仍然交给调用方：占位 ≠ 放行，占位 = 真实目标未知，需要用户给出可解析地址。
import dns from "node:dns/promises";
import { ipToInt, expandIpv6, isIpv6 } from "./redteam/ip-utils.js";

/** RFC 2544 基准测试网段，被 Clash 系用作 fake-ip 池。含首尾。 */
export const FAKEIP_V4 = Object.freeze({ start: "198.18.0.0", end: "198.19.255.255", cidr: "198.18.0.0/15" });
/** mihomo 默认 IPv6 fake-ip 池：fdfe:dcba:9876::/48。 */
export const FAKEIP_V6_PREFIX = "fdfe:dcba:9876:";
/** 默认哨兵：只用来问"代理还在接管 DNS 吗"，不通向任何目标。 */
export const DEFAULT_SENTINELS = Object.freeze(["example.com", "www.cloudflare.com", "one.one.one.one"]);

function v4Of(ip) {
  const s = String(ip || "").trim().replace(/^\[|\]$/g, "");
  const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  const v4 = mapped ? mapped[1] : s;
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(v4)) return null;
  const n = ipToInt(v4);
  return Number.isFinite(n) ? n : null;
}

/** 是否 fake-ip 占位地址（v4 池区间 / v6 池前缀 / v4-mapped）。 */
export function isFakeIpPlaceholder(ip) {
  const v4 = v4Of(ip);
  if (v4 !== null) {
    return v4 >= ipToInt(FAKEIP_V4.start) && v4 <= ipToInt(FAKEIP_V4.end);
  }
  if (!isIpv6(String(ip || ""))) return false;
  // expandIpv6 返回的是 8 组字符串数组，不是字符串——按前 3 组比前缀，避免 ::1 这类缩写写法漏判。
  const groups = expandIpv6(String(ip).replace(/^\[|\]$/g, ""));
  if (!Array.isArray(groups) || groups.length < 3) return false;
  const head = groups.slice(0, 3).map((g) => String(g).toLowerCase()).join(":");
  return head === FAKEIP_V6_PREFIX.replace(/:$/, "");
}

/**
 * 探测代理是否仍在接管 DNS。
 * 判据只有一条：任一哨兵此刻解析回池内地址。三条哨兵全失败或全落公网 → 视为未接管（fail-closed）。
 * ttlMs 内复用上次结论，避免每次判定都打 DNS。
 */
export async function probeFakeIpActive({
  lookup = (host) => dns.lookup(host, { all: true, order: "verbatim" }),
  sentinels = DEFAULT_SENTINELS,
  now = Date.now(),
  ttlMs = 60_000,
  cache = { at: 0, active: false, evidence: [] },
} = {}) {
  if (cache.at && now - cache.at < ttlMs) return { active: cache.active, evidence: cache.evidence, cached: true };
  const evidence = [];
  let active = false;
  for (const host of sentinels) {
    try {
      const answers = await lookup(host);
      const list = Array.isArray(answers) ? answers : [answers];
      const hit = list.find((a) => a && isFakeIpPlaceholder(a.address));
      if (hit) {
        active = true;
        evidence.push(`${host} → ${hit.address}（池内）`);
        break;
      }
      evidence.push(`${host} → ${list.map((a) => a?.address).filter(Boolean).join(",") || "无解析结果"}（池外）`);
    } catch (err) {
      evidence.push(`${host} → 解析失败（${err?.code || "error"}）`);
    }
  }
  cache.at = now;
  cache.active = active;
  cache.evidence = evidence;
  return { active, evidence, cached: false };
}

/** 人话判词：给报告与拒绝文案共用，不在这里做放行决定。 */
export function describeFakeIp({ active = false, evidence = [] } = {}) {
  if (active) {
    return {
      verdict: "fake_ip_active",
      zh: `代理正在用 fake-ip 接管 DNS（${evidence[0] || "哨兵命中池内地址"}）：域名解析出来的是占位地址，真实目标未知。`,
      action: "判定目标时请用可解析的真实地址（内网 IP 或关闭 TUN 后复测），不要把占位地址当公网目标。",
    };
  }
  return {
    verdict: "fake_ip_inactive",
    zh: "未检测到 fake-ip 接管（哨兵未解析进池），目标地址按常规内外网判定。",
    action: null,
  };
}
