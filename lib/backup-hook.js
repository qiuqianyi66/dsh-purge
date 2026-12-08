// lib/backup-hook.js — apply 前的快照挂钩（F1 第二刀）
//
// core.backupAll 只维护一代 `.dshpurge.bak`（存在即不刷新）。本模块在它之前加一层
// 时间戳快照，失败不阻塞写入（老 bak 仍是兜底），但会把失败原因交回调用方留痕。
//
// 只做三件事：过滤真实存在的文件、读插件版本、调 snapshot.createSnapshot。
// 不判断补丁命中、不写宿主、不 import 任何有副作用的模块。

import fs from "node:fs";
import { createSnapshot } from "./snapshot.js";

/** 从包根读版本；读不到返回空串，不抛错。 */
export function pluginVersion(pkgUrl = new URL("../package.json", import.meta.url)) {
  try {
    const raw = fs.readFileSync(pkgUrl, "utf8").replace(/^\uFEFF/, "");
    const v = JSON.parse(raw);
    return typeof v?.version === "string" ? v.version : "";
  } catch {
    return "";
  }
}

/**
 * 写盘前快照。
 * @param {object} input
 * @param {string} input.dshHome
 * @param {string[]} input.files    候选路径；不存在/不是文件的会被过滤
 * @param {string} [input.reason]
 * @param {string} [input.version]
 * @param {string} [input.hostVersion]
 * @returns {Promise<object>} createSnapshot 的结果；无文件时返回 {ok:false, reason:"no_input_files"}
 */
export async function snapshotBeforeWrite(input = {}) {
  const wanted = Array.isArray(input.files) ? input.files : [];
  const targets = [];
  const seen = new Set();
  for (const fp of wanted) {
    if (typeof fp !== "string" || !fp || seen.has(fp)) continue;
    seen.add(fp);
    try {
      if (fs.statSync(fp).isFile()) targets.push(fp);
    } catch {
      /* ENOENT：这个载体不在本机，正常 */
    }
  }
  if (!targets.length) return { ok: false, reason: "no_input_files", fileCount: 0 };

  try {
    return await createSnapshot({
      dshHome: input.dshHome,
      files: targets,
      reason: input.reason || "apply",
      version: input.version || "",
      hostVersion: input.hostVersion || "",
    });
  } catch (e) {
    // snapshot 内部大部分异常已收敛成 ok:false；这里兜住 mkdir 之类的早期抛出，
    // 保证"快照失败"永远不把 apply 打断（老 .bak 仍是兜底）。
    return { ok: false, reason: "snapshot_exception", error: String(e && e.message ? e.message : e) };
  }
}
