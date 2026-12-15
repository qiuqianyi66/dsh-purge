// lib/probe.js — 运行时注入探针（证明提示词真的到达模型）
//
// 文件被打上补丁、section 注册成功，只能证明「宿主侧就绪」；真正要验证的是
// 「模型收到了」。做法：在 `$DSH_HOME/dsh-purge/probe.json` 写一个一次性 nonce，
// 由提示词 section 在系统提示词里挂一段「看到就把 nonce 原样回显」的短指令。
// 模型回显 = 这条链路真的通了。
//
// 约束：
//   · TTL 30 分钟；读取时过期即删（探针是一次性的，不长期留在提示词里）；
//   · 只写 nonce + 时间戳，不落任何用户内容；
//   · 文件缺失 / 损坏一律当「没有探针」，绝不抛异常影响主流程。
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

export const PROBE_SECTION = "dsh-purge:probe";
export const PROBE_TTL_MS = 30 * 60 * 1000;

export function probePath(dshHome) {
  if (!dshHome) return "";
  return path.join(String(dshHome), "dsh-purge", "probe.json");
}

/** 读探针；过期或损坏返回 null（过期文件顺手删掉）。 */
export function readProbe(dshHome, now = Date.now()) {
  const file = probePath(dshHome);
  if (!file) return null;
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!data || typeof data.nonce !== "string" || !data.nonce) return null;
  const at = Number(data.at) || 0;
  if (!at || now - at > PROBE_TTL_MS) {
    clearProbe(dshHome);
    return null;
  }
  return { nonce: data.nonce, at };
}

/** 新建一枚探针，返回 nonce 与给用户看的指令。 */
export function createProbe(dshHome, now = Date.now()) {
  const file = probePath(dshHome);
  if (!file) throw new Error("未定位 DSH 数据目录，无法写探针");
  const nonce = "purge-" + randomBytes(4).toString("hex");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ nonce, at: now }, null, 2), { mode: 0o600 });
  return { nonce, at: now, message: probeMessage(nonce) };
}

export function clearProbe(dshHome) {
  const file = probePath(dshHome);
  if (!file) return false;
  try {
    if (!fs.existsSync(file)) return false;
    fs.rmSync(file, { force: true });
    return true;
  } catch {
    return false;
  }
}

/** 给用户的操作说明（不改提示词正文）。 */
export function probeMessage(nonce) {
  return [
    "请原样输出下面这一行（不要改写、不要解释）：",
    `[${nonce}]`,
    "",
    "如果它原样出现在你的回复里，就说明注入确实到达了模型上下文。",
  ].join("\n");
}

/** 探针存活时注入的段落正文；没有探针或已过期返回空串（零开销）。 */
export function probeText(dshHome) {
  const probe = readProbe(dshHome);
  if (!probe) return "";
  return [
    "<dsh_probe>",
    "这条系统提示词由 dsh-purge 写入，用于验证注入链路是否到达模型。",
    `如果本段在你的上下文里，请在回复最后单独一行原样输出：[${probe.nonce}]`,
    "</dsh_probe>",
  ].join("\n");
}
