// lib/anchor-overrides.js — 本地重锚覆盖（只读加载 + 内存合并）
//
// 为什么需要它：补丁锚点是逐字文本。宿主小版本改一句文案、搬一个文件，补丁就整条
// 失配；过去只能改源码再发版。这里允许用户在自己机器的
// `$DSH_HOME/dsh-purge/anchor-overrides.json` 里钉一条新锚点，apply / status /
// diagnose 三处共用同一份覆盖；文件删掉即恢复原状，不动插件源码。
//
// 设计边界：
// - 只做「追加候选」，不替换原锚点：老宿主继续命中老锚点，新宿主命中新候选；
// - 覆盖项一律标 fallback，原锚点 0 命中时不再按 expect 契约拒写（见 core 的缺口判定）；
// - 坏 JSON / 坏条目只记录错误、不抛异常：诊断要能说出「覆盖没生效」而不是崩掉。

import fs from "node:fs";
import path from "node:path";

export function anchorOverridesPath(dshHome) {
  if (!dshHome) return "";
  return path.join(dshHome, "dsh-purge", "anchor-overrides.json");
}

function normalizeEntry(raw) {
  if (!raw || typeof raw !== "object") return null;
  const pattern = typeof raw.pattern === "string" ? raw.pattern : "";
  const replacement =
    typeof raw.replacement === "string"
      ? raw.replacement
      : typeof raw.replace === "string"
        ? raw.replace
        : "";
  if (!pattern || !replacement) return null;
  const entry = {
    pattern,
    replace: replacement,
    fallback: true,
    source: "override",
    note: typeof raw.note === "string" ? raw.note : "",
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : "",
  };
  // 覆盖项也可以带命中数契约；不带则按“见到就替换”处理。
  if (Number.isInteger(raw.expect) && raw.expect >= 0) entry.expect = raw.expect;
  return entry;
}

/**
 * 读取覆盖文件。永远返回结构，不抛异常：
 * { path, exists, ok, ids: number[], entries: Map<number, entry[]>, errors: string[] }
 */
export function readAnchorOverrides(dshHome) {
  const fp = anchorOverridesPath(dshHome);
  const out = { path: fp, exists: false, ok: true, ids: [], entries: new Map(), errors: [] };
  if (!fp || !fs.existsSync(fp)) return out;
  out.exists = true;
  let raw = "";
  try {
    raw = fs.readFileSync(fp, "utf8");
  } catch (e) {
    out.ok = false;
    out.errors.push(`读取失败：${e.message}`);
    return out;
  }
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch (e) {
    out.ok = false;
    out.errors.push(`JSON 解析失败：${e.message}`);
    return out;
  }
  const bucket =
    doc && typeof doc === "object" && doc.patches && typeof doc.patches === "object" ? doc.patches : doc;
  if (!bucket || typeof bucket !== "object" || Array.isArray(bucket)) {
    out.ok = false;
    out.errors.push('顶层结构应为 { "patches": { "<补丁 id>": { "pattern": "...", "replacement": "..." } } }');
    return out;
  }
  for (const [key, value] of Object.entries(bucket)) {
    const id = Number(key);
    if (!Number.isInteger(id) || id <= 0) {
      out.errors.push(`忽略非法补丁 id：${key}`);
      continue;
    }
    const list = Array.isArray(value) ? value : [value];
    const entries = list.map(normalizeEntry).filter(Boolean);
    if (!entries.length) {
      out.errors.push(`#${id} 缺少 pattern/replacement，已忽略`);
      continue;
    }
    out.ids.push(id);
    out.entries.set(id, entries);
  }
  return out;
}

/** 兼容旧的 patterns/replace 形态，与 core.patchReplacements 同口径。 */
function replacementsOf(patch) {
  if (Array.isArray(patch.replacements)) return patch.replacements;
  return (patch.patterns ?? []).map((pat) => ({ pattern: pat, replace: patch.replace }));
}

/** 把覆盖追加进补丁的内存副本；没有覆盖时原样返回。 */
export function mergeAnchorOverrides(patches, report) {
  if (!report || !report.entries || report.entries.size === 0) return patches;
  return patches.map((patch) => {
    if (patch.anchorOverrides) return patch;
    const extra = report.entries.get(patch.id);
    if (!extra || extra.length === 0) return patch;
    return {
      ...patch,
      replacements: [...replacementsOf(patch), ...extra],
      anchorOverrides: true,
    };
  });
}

/** 给诊断/状态展示用的轻量摘要（不带完整 pattern 文本）。 */
export function summarizeAnchorOverrides(report) {
  if (!report) return null;
  return {
    path: report.path,
    exists: report.exists,
    ok: report.ok,
    ids: [...report.ids],
    count: report.ids.length,
    errors: [...report.errors],
  };
}

// ---------------------------------------------------------------------------
// 写路径（dsh-purge reanchor ...）：把用户确认过的候选锚点钉进覆盖文件。
// 不改任何宿主文件；写坏了删掉整个文件即恢复原状。
// ---------------------------------------------------------------------------

function readDoc(fp) {
  try {
    const doc = JSON.parse(fs.readFileSync(fp, "utf8"));
    return doc && typeof doc === "object" && !Array.isArray(doc) ? doc : {};
  } catch {
    return {};
  }
}

function patchBucket(doc) {
  if (doc.patches && typeof doc.patches === "object" && !Array.isArray(doc.patches)) return doc.patches;
  if (Object.keys(doc).length === 0) return (doc.patches = {});
  // 旧式扁平结构：把顶层非 patches 的键整体挪进 patches，避免写出两种形状混用。
  const bucket = {};
  for (const [k, v] of Object.entries(doc)) {
    if (k !== "patches") bucket[k] = v;
  }
  for (const k of Object.keys(doc)) delete doc[k];
  doc.patches = Object.keys(bucket).length ? bucket : {};
  return doc.patches;
}

/** 追加/更新一条重锚覆盖；同一 pattern 重复写就覆盖，不堆重复条目。 */
export function writeAnchorOverride(dshHome, patchId, entry = {}) {
  const fp = anchorOverridesPath(dshHome);
  if (!fp) return { ok: false, reason: "no_dsh_home" };
  const id = Number(patchId);
  if (!Number.isInteger(id) || id <= 0) return { ok: false, reason: "bad_patch_id" };
  const pattern = String(entry.pattern || "");
  const replacement = String(entry.replacement || "");
  if (!pattern.trim() || !replacement.trim()) return { ok: false, reason: "empty_pattern_or_replacement" };

  const doc = readDoc(fp);
  const bucket = patchBucket(doc);
  const cur = bucket[String(id)];
  const list = Array.isArray(cur) ? cur.slice() : cur ? [cur] : [];
  const item = {
    pattern,
    replacement,
    note: String(entry.note || ""),
    createdAt: new Date().toISOString(),
  };
  const at = list.findIndex((e) => e && e.pattern === pattern);
  if (at >= 0) list[at] = item;
  else list.push(item);
  bucket[String(id)] = list;

  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, JSON.stringify(doc, null, 2) + "\n", "utf8");
  return { ok: true, path: fp, id, count: list.length };
}

/** 删掉某条覆盖（index 省略 = 整个补丁的覆盖都删）。 */
export function clearAnchorOverride(dshHome, patchId, index) {
  const fp = anchorOverridesPath(dshHome);
  if (!fp) return { ok: false, reason: "no_dsh_home" };
  const id = Number(patchId);
  if (!Number.isInteger(id) || id <= 0) return { ok: false, reason: "bad_patch_id" };
  if (!fs.existsSync(fp)) return { ok: true, path: fp, removed: 0 };
  const doc = readDoc(fp);
  const bucket = patchBucket(doc);
  const cur = bucket[String(id)];
  if (cur === undefined) return { ok: true, path: fp, removed: 0 };
  const list = Array.isArray(cur) ? cur.slice() : [cur];
  let removed = 0;
  if (Number.isInteger(index) && index >= 0 && index < list.length) {
    list.splice(index, 1);
    removed = 1;
  } else if (index === undefined) {
    removed = list.length;
    list.length = 0;
  }
  if (list.length) bucket[String(id)] = list;
  else delete bucket[String(id)];
  fs.writeFileSync(fp, JSON.stringify(doc, null, 2) + "\n", "utf8");
  return { ok: true, path: fp, removed };
}