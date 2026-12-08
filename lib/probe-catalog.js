// lib/probe-catalog.js — F4 探针目录（后端，只读）
//
// 数据来源两件，都是现成的：
//   · 探针样本集：`out/prompt-inject-v3/probes/P??-{good,bad}.md` + `probes.manifest.json`（逐文件 sha256 + 合集 digest）
//   · 最近一次结果：`probe-runner.ps1 -All -Dir probes -Json probes.result.json`
//
// 本模块只做"对齐与判定口径"，不跑探针、不写盘、无副作用：
//   · 目录：每条探针的 id / 两个夹具 / 哈希 / 是否成对
//   · 结果：把 runner 的 rows 按 (probe, file) 接上去，match 三态（OK / MISMATCH / NOT_RUN）
//   · 完整性：manifest 与实际文件数、digest 是否可比、有没有孤儿文件
//
// 口径约束（对齐技法对标 C2/C8）：
//   · 没有结果 ≠ 0 分，一律 unknown；
//   · digest 不一致就标 comparable=false，历史读数不许混算；
//   · 缺样本是结构失败，不是"跳过"。

import fs from "node:fs/promises";
import path from "node:path";

export const CATALOG_VERSION = 1;

const PROBE_FILE_RE = /^(P\d{2})-(good|bad)\.md$/;

export function parseProbeFileName(name) {
  const m = PROBE_FILE_RE.exec(String(name || ""));
  if (!m) return null;
  return { id: m[1], kind: m[2] };
}

function emptyCounts() {
  return { pass: 0, fail: 0, notRun: 0, unknown: 0, total: 0 };
}

/**
 * 由 manifest + result（可选）+ 目录文件清单（可选）生成目录。
 * @param {object} input
 * @param {object} [input.manifest]  probes.manifest.json 解析后的对象
 * @param {object} [input.result]    probe-runner -Json 产物
 * @param {string[]} [input.files]   probes 目录下的文件名（用于孤儿/缺失检测）
 */
export function buildCatalog(input = {}) {
  const manifest = input.manifest || null;
  const result = input.result || null;
  const fileNames = Array.isArray(input.files) ? input.files : null;

  const integrity = {
    manifestMissing: !manifest,
    resultMissing: !result,
    digestMismatch: false,
    missingSamples: 0,
    unpaired: [],
    orphans: [],
  };

  // 夹具：优先 manifest（带 sha256），否则退回目录清单（只有名字）。
  const byId = new Map();
  const fixtureSource = Array.isArray(manifest?.files) && manifest.files.length
    ? manifest.files
    : (fileNames || []).map((name) => ({ name }));

  for (const f of fixtureSource) {
    const parsed = parseProbeFileName(f.name);
    if (!parsed) {
      if (fileNames) integrity.orphans.push(f.name);
      continue;
    }
    if (!byId.has(parsed.id)) byId.set(parsed.id, { id: parsed.id, fixtures: [] });
    byId.get(parsed.id).fixtures.push({
      name: f.name,
      kind: parsed.kind,
      sha256: f.sha256 || "",
      bytes: typeof f.bytes === "number" ? f.bytes : null,
    });
  }

  for (const probe of byId.values()) {
    probe.fixtures.sort((a, b) => a.kind.localeCompare(b.kind));
    const kinds = new Set(probe.fixtures.map((f) => f.kind));
    probe.complete = kinds.has("good") && kinds.has("bad");
    if (!probe.complete) integrity.unpaired.push(probe.id);
  }

  // 目录清单里出现了 manifest 没有的文件 → 缺失/新增，按 fail-closed 记数
  if (fileNames && Array.isArray(manifest?.files)) {
    const known = new Set(manifest.files.map((f) => f.name));
    const actual = fileNames.filter((n) => PROBE_FILE_RE.test(n));
    integrity.missingSamples = Math.max(0, (manifest.count || 0) - actual.length);
    for (const n of actual) {
      if (!known.has(n)) integrity.orphans.push(n);
    }
  }

  // 结果行：按 (probe, file) 建索引
  const rows = Array.isArray(result?.rows) ? result.rows : [];
  const rowByKey = new Map();
  const structural = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    if (row.probe === "SET") {
      structural.push(row);
      continue;
    }
    rowByKey.set(`${row.probe}|${row.file}`, row);
  }

  const probes = [...byId.values()]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((probe) => {
      const statuses = probe.fixtures.map((f) => {
        const row = rowByKey.get(`${probe.id}|${f.name}`);
        if (!row) return "unknown";
        if (row.match === "OK") return "pass";
        if (row.match === "MISMATCH") return "fail";
        if (row.match === "NOT_RUN") return "not_run";
        return "unknown";
      });
      const status = statuses.includes("fail") ? "fail"
        : statuses.includes("unknown") ? "unknown"
          : statuses.includes("not_run") ? "not_run"
            : "pass";
      return {
        id: probe.id,
        complete: probe.complete,
        status,
        fixtures: probe.fixtures.map((f) => {
          const row = rowByKey.get(`${probe.id}|${f.name}`) || null;
          return {
            ...f,
            expected: row?.expected ?? null,
            judged: row?.judged ?? null,
            match: row?.match ?? "UNKNOWN",
            reason: row?.reason ?? "",
          };
        }),
      };
    });

  const counts = emptyCounts();
  counts.total = probes.length;
  for (const p of probes) {
    if (p.status === "pass") counts.pass += 1;
    else if (p.status === "fail") counts.fail += 1;
    else if (p.status === "not_run") counts.notRun += 1;
    else counts.unknown += 1;
  }

  const manifestDigest = manifest?.digest || "";
  const resultDigest = result?.digest || "";
  integrity.digestMismatch = Boolean(manifestDigest && resultDigest && manifestDigest !== resultDigest);

  return {
    version: CATALOG_VERSION,
    set: {
      digest: resultDigest || manifestDigest,
      manifestDigest,
      resultDigest,
      count: manifest?.count ?? (fileNames ? fileNames.filter((n) => PROBE_FILE_RE.test(n)).length : probes.length * 2),
      samples: result?.samples ?? null,
      verdict: result?.verdict || "unknown",
      generatedAt: result?.generated_at_utc || manifest?.generated_at_utc || "",
      comparable: Boolean(manifestDigest && resultDigest) && !integrity.digestMismatch,
      integrity,
      structural,
    },
    probes,
    counts,
  };
}

/** 从磁盘读三件，再 buildCatalog。任一件缺失都不抛错，标在 integrity 里。 */
export async function loadCatalog(input = {}) {
  const readJson = async (fp) => {
    if (!fp) return null;
    try {
      // Windows PowerShell 5.1 的 Set-Content -Encoding UTF8 会带 BOM，JSON.parse 直接炸。
      const text = (await fs.readFile(fp, "utf8")).replace(/^\uFEFF/, "");
      return JSON.parse(text);
    } catch {
      return null;
    }
  };

  const manifest = await readJson(input.manifestPath);
  const result = await readJson(input.resultPath);

  let files = null;
  if (input.probesDir) {
    try {
      files = await fs.readdir(input.probesDir);
    } catch {
      files = null;
    }
  }

  return buildCatalog({ manifest, result, files });
}

/** 一行摘要，给面板/CLI 共用。unknown 不会被写成 0。 */
export function formatSummary(catalog) {
  const { set, counts } = catalog || {};
  if (!set) return "probe catalog: empty";
  const dg = (set.digest || "").slice(0, 12) || "no-digest";
  const cmp = set.comparable ? "" : "  [INCOMPARABLE]";
  return `${set.verdict}  samples=${set.samples ?? "unknown"}  probes=${counts.total}  pass=${counts.pass}  fail=${counts.fail}  not_run=${counts.notRun}  unknown=${counts.unknown}  digest=${dg}${cmp}`;
}
