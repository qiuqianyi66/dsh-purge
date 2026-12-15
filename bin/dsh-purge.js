#!/usr/bin/env node

import * as core from "../lib/core.js";
import * as rules from "../lib/rules.js";
import * as drift from "../lib/drift.js";
import * as hostctl from "../lib/host.js";
import * as preupdate from "../lib/preupdate.js";
import * as restoreGuard from "../lib/restore-guard.js";
import * as compatMatrix from "../lib/compat-matrix.js";
import * as selfcheckLog from "../lib/selfcheck-log.js";
import * as selfcheckPanel from "../lib/selfcheck-panel.js";
import { readAnchorOverrides, writeAnchorOverride, clearAnchorOverride } from "../lib/anchor-overrides.js";
import { createSnapshot, listSnapshots, pruneSnapshots, DEFAULT_KEEP, DEFAULT_MAX_BYTES } from "../lib/snapshot.js";
import { restoreSnapshot, inspectSnapshots } from "../lib/snapshot-restore.js";
import { readHistory, appendHistory } from "../lib/history.js";
import * as probe from "../lib/probe.js";
import * as reanchor from "../lib/reanchor.js";
import { pluginVersion } from "../lib/backup-hook.js";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

// H4：兜底版本检查。install.cmd / install.sh 已经按 PATH 的 Node 拦过一次，
// 这里再拦，覆盖「直接 node bin/dsh-purge.js」和旧 Node 的 npm script 两种入口。
// 放在静态 import 之后：import 阶段无法拦，但任何实际功能调用前一定会拦到。
const NODE_MAJOR_MIN = 18;
const runningMajor = Number(String(process.versions.node || "0").split(".")[0]);
if (!(runningMajor >= NODE_MAJOR_MIN)) {
  console.error(`[dsh-purge] 需要 Node ${NODE_MAJOR_MIN}+，当前 ${process.versions.node}。`);
  console.error("  处置：打开一次 DSH 用它内置的 Node，或安装 Node 18 以上版本后重试。");
  process.exit(1);
}

const sha256Of = (fp) => {
  try {
    return crypto.createHash("sha256").update(fs.readFileSync(fp)).digest("hex");
  } catch {
    return null;
  }
};

/** 从 app.asar 里直接读 package.json 的 version：解包目录被清掉后唯一可靠的版本源。 */
const asarVersion = (asarPath) => {
  try {
    const fd = fs.openSync(asarPath, "r");
    try {
      const head = Buffer.alloc(16);
      fs.readSync(fd, head, 0, 16, 0);
      const hdrSize = head.readUInt32LE(12);
      const hdrBuf = Buffer.alloc(hdrSize);
      fs.readSync(fd, hdrBuf, 0, hdrSize, 16);
      const header = JSON.parse(hdrBuf.toString("utf8").replace(/\0+$/, ""));
      const base = 16 + hdrSize;
      const find = (node, prefix) => {
        for (const [k, v] of Object.entries(node.files || {})) {
          const full = prefix ? `${prefix}/${k}` : k;
          if (v.files) {
            const hit = find(v, full);
            if (hit) return hit;
          } else if (full === "package.json") return v;
        }
        return null;
      };
      const entry = find(header, "");
      if (!entry) return null;
      const buf = Buffer.alloc(entry.size);
      fs.readSync(fd, buf, 0, entry.size, base + Number(entry.offset));
      return JSON.parse(buf.toString("utf8")).version || null;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
};

/** 从 app-update.yml 里抠出 channel（不引 yaml 依赖，两行足够）。 */
const updateChannelOf = (fp) => {
  try {
    const text = fs.readFileSync(fp, "utf8");
    const m = text.match(/^\s*channel:\s*(.+)$/m);
    return m ? m[1].trim().replace(/^["']|["']$/g, "") : null;
  } catch {
    return null;
  }
};

/** 目录体积：带文件数上限，避免在大目录上卡住（只读）。 */
const dirSizeMB = (dir, maxFiles = 20000) => {
  let bytes = 0;
  let files = 0;
  const walk = (d) => {
    let ents = [];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (files >= maxFiles) return;
      const fp = path.join(d, e.name);
      if (e.isDirectory()) walk(fp);
      else if (e.isFile()) {
        try {
          bytes += fs.statSync(fp).size;
          files++;
        } catch {
          /* 单个文件读不到不影响整体估算 */
        }
      }
    }
  };
  walk(dir);
  return { mb: Math.round((bytes / 1048576) * 10) / 10, files, truncated: files >= maxFiles };
};


const args = process.argv.slice(2);
// H1-fix：进程启动时的宿主面才是「是否在 DSH 会话内」的证据。
// 后面为了探测会把 DSH_SURFACE 写成 desktop，不能再用它判会话，
// 否则外部终端卸载永远被当成「在会话内」，自动重启分支成了死代码。
const sessionSurface = String(process.env.DSH_SURFACE || "").trim();

function printStatus(state) {
  const out = [];
  out.push("dsh-purge 状态 / Status");
  out.push("  宿主 / surface " + (state.surface || "web"));
  out.push("  DSH_HOME      " + state.dsh_home);
  if (state.desktop_install) out.push("  桌面安装       " + state.desktop_install);
  if (state.ai_base) {
    out.push("  插件根 / root  " + state.ai_base);
    for (const [key, fp] of Object.entries(state.files)) {
      out.push(`    ${key.padEnd(22)} ${fp}`);
    }
  } else {
    out.push("  插件根 / root  " + core.missingAiBaseMessage());
  }
  out.push(`  shim 目录      ${state.shim_dir || "未定位 / not found"}`);
    if (state.patches_summary) out.push(`  补丁口径       ${state.patches_summary}`);
  out.push(`  备份 / backup  ${state.has_backup ? "有 / yes" : "无 / no"}`);
  out.push(`  注入文件       ${state.override_path}`);
  out.push(`  注入状态       ${state.override_status}`);
  out.push("");
  // 双口径合并：状态行后面的「载体可分」数字来自同一次原文探测，
  // 把「状态标记口径」和「载体证据口径」摆在一行里对账，而不是各报一个数让人自己猜。
  let carrier = null;
  if (state.ai_base) {
    try {
      const rep = drift.diagnose({
        aiBase: state.ai_base,
        dshHome: state.dsh_home,
        patches: core.ALL_PATCHES,
        resolveFiles: core.targetFiles,
        appliesHere: (p) => core.patchAppliesHere(p),
      });
      carrier = { probed: rep.clean.length, noCarrier: rep.no_carrier.length };
    } catch {
      carrier = null;
    }
  }
  out.push(`  ${core.describePatchCounts(state, core.ALL_PATCHES.length, carrier)}`);
  out.push("  口径 / scope  「已清洗」按补丁状态标记；「载体可核验」按 --diagnose 同一次原文探测，两者相加等于分母");
  if (state.host_version) {
    const compat = state.host_supported === false ? `  ← 未适配：插件声明 ${state.host_target || "?"}` : "";
    out.push(`  宿主版本 / host  ${state.host_version}${compat}`);
  }
  // F18：真机探测行与静态矩阵对照，只给证据，不自动改写矩阵。
  const probe = compatMatrix.probeCompatMatrixRow(state, core.compatLevelFromState(state));
  out.push(`  矩阵探测 / matrix  ${probe.level}（${probe.status}）— ${probe.evidence}`);
  if (probe.matrix_match && !probe.matrix_match.same) {
    out.push(`    ⚠ 静态矩阵登记为 ${probe.matrix_match.staticStatus}，与实测不一致，需人工复核`);
  }
  for (const p of core.ALL_PATCHES) {
    const s = state.patch_status[p.id];
    const mark = s === "applied" ? "✓" : s === "pending" ? "✗" : s === "drifted" ? "!" : "·";
    out.push(`    ${mark} [#${String(p.id).padEnd(2)}] ${p.name.padEnd(30)} ${p.layer}/${p.layer_en} — ${s}`);
  }
  const anchorOverrides = readAnchorOverrides(core.findDshHome());
  if (anchorOverrides.exists && anchorOverrides.ids.length) {
    out.push(
      `  ⚓ 本地重锚 / anchor overrides  ${anchorOverrides.ids.length} 条：` +
        `${anchorOverrides.ids.map((id) => `#${id}`).join("/")}${anchorOverrides.ok ? "" : "（解析有错，未生效）"}`
    );
  }
  out.push("");
  out.push(`  shim: dsh.cmd=${state.shim_cmd}  dsh.ps1=${state.shim_ps1}  dsh=${state.shim_bin}`);
  return out.join("\n");
}

/**
 * CLI 跑在 node 里，detectSurface 看不到 Electron 的 resourcesPath。
 * aiBase 若落在官方桌面安装的 `resources/app/dsh/...` 下，说明打的是桌面宿主；
 * 不切成 desktop 就整批漏掉桌面壳补丁（#82/#83 等），日志还会写成「na」。
 */
function aiBaseLooksDesktop(aiBase) {
  const norm = path.normalize(aiBase || "");
  if (!/[\\/]resources[\\/]app[\\/]dsh[\\/]node_modules[\\/]@deepseek-ai$/i.test(norm)) return false;
  const resources = path.dirname(path.dirname(path.dirname(path.dirname(path.dirname(norm)))));
  try {
    return fs.readdirSync(path.dirname(resources)).some((f) => /\.exe$/i.test(f));
  } catch {
    return false;
  }
}

/** app.asar 密封时 apply 会先解开再写；CLI 给出确定的下一步，不留给用户猜。 */
function sealedAsarHint(aiBase) {
  const norm = path.normalize(aiBase || "");
  if (!/[\\/]resources[\\/]app[\\/]dsh[\\/]node_modules[\\/]@deepseek-ai$/i.test(norm)) return "";
  const asar = path.join(path.dirname(path.dirname(path.dirname(path.dirname(norm)))), "app.asar");
  return fs.existsSync(asar) ? asar : "";
}

// ---------------------------------------------------------------------------
// 子命令入口（一条命令给结论）：dsh-purge <selfcheck|audit|snapshots|rollback|
// usage|prune|probe>。旧版 --flag 入口全部保留，不破坏现有脚本。
// ---------------------------------------------------------------------------
const SUBCOMMANDS = new Set(["selfcheck", "audit", "snapshots", "rollback", "usage", "prune", "probe", "reanchor"]);

function humanBytes(n) {
  const v = Number(n) || 0;
  if (v >= 1024 ** 3) return `${(v / 1024 ** 3).toFixed(2)} GB`;
  if (v >= 1024 ** 2) return `${(v / 1024 ** 2).toFixed(1)} MB`;
  if (v >= 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${v} B`;
}

/** 一屏结论：宿主 / 补丁 / 载体 / 快照 / 最近动作 / 探针，五层各给证据；有需处理项退出码 1。 */
async function cliSelfcheck(args) {
  const jsonOut = args.includes("--json");
  const dshHome = core.findDshHome();
  let state = await core.gatherState();
  // 与 --status 同口径：桌面宿主按真实安装形态判一次（findAiBase 有 memo，换面后要 reset）。
  if (!process.env.DSH_SURFACE && aiBaseLooksDesktop(state.ai_base)) {
    process.env.DSH_SURFACE = "desktop";
    core.resetPathMemo();
    state = await core.gatherState();
  }
  const compat = core.compatLevelFromState(state);

  let reports = [];
  try {
    const ranked = drift.rankBases(core.enumeratePatchAiBases({}));
    const targets = ranked.filter((r) => r.live);
    if (!process.env.DSH_SURFACE && targets.some((t) => aiBaseLooksDesktop(t.aiBase))) {
      process.env.DSH_SURFACE = "desktop";
    }
    reports = targets.map((t) =>
      drift.diagnose({
        aiBase: t.aiBase,
        dshHome,
        patches: core.ALL_PATCHES,
        resolveFiles: core.targetFiles,
        appliesHere: (p) => core.patchAppliesHere(p),
      })
    );
  } catch {
    /* 诊断层失败时其它层照样给出 */
  }
  const panel = selfcheckPanel.buildPanelSelfcheck(reports);
  const rep = reports[0] || null;
  const actionNeeded = panel.action_needed || 0;

  let snaps = [];
  try {
    snaps = await listSnapshots({ dshHome });
  } catch {
    snaps = [];
  }
  const snapBytes = snaps.reduce((n, s) => n + (s.bytes || 0), 0);
  let last = null;
  try {
    last = readHistory(dshHome, 1)[0] || null;
  } catch {
    last = null;
  }
  let probeNow = null;
  try {
    probeNow = probe.readProbe(dshHome);
  } catch {
    probeNow = null;
  }

  const verdict = !rep ? "no-host" : actionNeeded === 0 ? "ok" : "needs_action";
  const payload = {
    ok: verdict === "ok",
    verdict,
    host: {
      surface: state.surface || "",
      version: state.host_version || "",
      target: state.host_target || "",
      supported: state.host_supported !== false,
      compat: compat.level,
      compat_evidence: compat.evidence,
      ai_base: state.ai_base || "",
    },
    patches: {
      total: state.patches_total ?? 0,
      applied: state.patches_applied ?? 0,
      pending: state.patches_pending ?? 0,
      drifted: state.patches_drifted ?? 0,
      skipped: state.patches_skipped ?? 0,
      na: state.patches_na ?? 0,
    },
    carriers: rep
      ? {
          total: rep.carriers_total ?? 0,
          clean: (rep.clean || []).length,
          drifted: (rep.drifted || []).length,
          dead_target: (rep.dead_target || []).length,
          carrier_missing: (rep.carrier_missing || []).length,
          optional_missing: (rep.optional_missing || []).length,
          retired: (rep.retired || []).length,
          partial: (rep.partial || []).length,
        }
      : null,
    action_needed: actionNeeded,
    snapshots: { count: snaps.length, bytes: snapBytes, keep: DEFAULT_KEEP, max_bytes: DEFAULT_MAX_BYTES },
    last_action: last,
    probe: probeNow ? { active: true, nonce: probeNow.nonce, at: probeNow.at } : { active: false },
  };

  if (jsonOut) {
    console.log(JSON.stringify(payload, null, 2));
    process.exitCode = verdict === "ok" ? 0 : 1;
    return;
  }

  console.log("dsh-purge 自检 / selfcheck（只读）");
  const sup = state.host_supported === false ? "未适配" : "适配";
  console.log(`  宿主      ${state.surface || "?"} · DSH ${state.host_version || "未知"} · ${sup}（目标 ${state.host_target || "?"}）`);
  // 与 --status 同口径：已清洗按补丁状态标记，诊断行按 --diagnose 的原文探测；两套分母不混写。
  console.log(
    `  补丁      ${state.patches_applied ?? 0}/${state.patches_total ?? 0} 已清洗 · ${state.patches_pending ?? 0} 待清洗 · ${state.patches_drifted ?? 0} 漂移（不适用 ${state.patches_na ?? 0} · 跳过 ${state.patches_skipped ?? 0}，不计入分母）`
  );
  if (rep) {
    console.log(
      `  诊断      载体 ${rep.carriers_total} 个 · 可命中 ${(rep.clean || []).length} · 改过原文 ${(rep.drifted || []).length} · 目标已消失 ${(rep.dead_target || []).length} · 载体缺失 ${(rep.carrier_missing || []).length} · 可选缺失 ${(rep.optional_missing || []).length} · 已退役 ${(rep.retired || []).length} · 需处理 ${actionNeeded}`
    );
  } else {
    console.log("  诊断      未找到可诊断的宿主 base");
  }
  console.log(`  快照      ${snaps.length} 份 · ${humanBytes(snapBytes)}（保留 ${DEFAULT_KEEP} 份 / 上限 ${humanBytes(DEFAULT_MAX_BYTES)}）`);
  if (last) {
    const failed = Array.isArray(last.failed) && last.failed.length ? ` · 失败 ${last.failed.length}` : "";
    console.log(`  最近动作  ${last.type} · ${last.at} · ${last.applied ?? 0}/${last.total ?? 0}${failed}`);
  } else {
    console.log("  最近动作  （暂无记录）");
  }
  console.log(
    `  探针      ${probeNow ? `已启用 [${probeNow.nonce}]（发一条消息，看回复是否回显）` : "未启用（dsh-purge probe new 开启）"}`
  );
  console.log("  口径      补丁行按状态标记，诊断行按 --diagnose 的原文探测；两者不一致时以诊断行为准（--status 有完整对账）");
  console.log(
    `  结论      ${verdict === "ok" ? "✓ 就绪：0 项需处理" : verdict === "no-host" ? "✗ 没找到宿主 base（先 --diagnose 看定位）" : `✗ 有 ${actionNeeded} 项需处理（跑 --diagnose 看明细）`}`
  );
  process.exitCode = verdict === "ok" ? 0 : 1;
}

/** 最近动作：读 history.jsonl（只读）。 */
function cliAudit(args) {
  const jsonOut = args.includes("--json");
  const li = args.indexOf("--limit");
  const limit = li >= 0 ? Number(args[li + 1]) : 20;
  const items = readHistory(core.findDshHome(), Number.isFinite(limit) ? limit : 20);
  if (jsonOut) {
    console.log(JSON.stringify({ ok: true, count: items.length, items }, null, 2));
    return;
  }
  console.log(`dsh-purge 最近动作 / audit（${items.length} 条）`);
  if (!items.length) {
    console.log("  （暂无记录：apply / revert / restore 之后才会写 history.jsonl）");
    return;
  }
  for (const it of items) {
    const failed = Array.isArray(it.failed) && it.failed.length ? ` · 失败 ${it.failed.join(",")}` : "";
    const dur = it.duration_ms ? ` · ${it.duration_ms}ms` : "";
    console.log(
      `  ${it.at}  ${String(it.type).padEnd(8)} v${it.version || "?"}  host ${it.host_version || "?"}  ${it.applied ?? 0}/${it.total ?? 0}${failed}${dur}`
    );
  }
}

/** 快照列表（--verify 逐文件重算 sha256，慢但可证）。 */
async function cliSnapshots(args) {
  const jsonOut = args.includes("--json");
  const verify = args.includes("--verify");
  const dshHome = core.findDshHome();
  let items = await listSnapshots({ dshHome });
  if (verify) items = await inspectSnapshots({ dshHome });
  const totalBytes = items.reduce((n, s) => n + (s.bytes || 0), 0);
  if (jsonOut) {
    console.log(
      JSON.stringify(
        { ok: true, dsh_home: dshHome, total_bytes: totalBytes, items, caps: { keep: DEFAULT_KEEP, maxBytes: DEFAULT_MAX_BYTES } },
        null,
        2
      )
    );
    return;
  }
  console.log(`dsh-purge 快照 / snapshots（${items.length} 份 · ${humanBytes(totalBytes)}）`);
  if (!items.length) {
    console.log("  （暂无快照）");
    return;
  }
  for (const s of items) {
    const v = verify ? (s.verified ? "  ✓ 校验通过" : `  ✗ 校验失败 ${(s.bad || []).length}`) : "";
    console.log(
      `  ${s.id}  ${s.createdAt}  ${s.reason || "?"}  v${s.version || "?"}  files=${s.fileCount ?? "?"}  ${humanBytes(s.bytes)}${s.broken ? "  ⚠ manifest 损坏" : ""}${v}`
    );
  }
  console.log(`  上限：保留 ${DEFAULT_KEEP} 份 / ${humanBytes(DEFAULT_MAX_BYTES)}；回滚：dsh-purge rollback <id>`);
}

/** 回滚到某一代快照：先预览，--yes 才写；写前自动留一份 pre-restore 快照。 */
async function cliRollback(args) {
  const jsonOut = args.includes("--json");
  const dryRun = args.includes("--dry-run");
  const yes = args.includes("--yes");
  const id = args.find((a) => !a.startsWith("-"));
  if (!id) {
    console.error("用法：dsh-purge rollback <快照 id> [--dry-run] [--yes] [--json]");
    process.exitCode = 1;
    return;
  }
  if (id.includes("..") || id.includes("/") || id.includes("\\")) {
    console.error("快照 id 非法");
    process.exitCode = 1;
    return;
  }
  const dshHome = core.findDshHome();
  const plan = await restoreSnapshot({ dshHome, id, dryRun: true });
  if (!plan.ok) {
    if (jsonOut) console.log(JSON.stringify({ ok: false, id, reason: plan.reason || "plan_failed", bad: plan.bad || [] }, null, 2));
    else console.error(`✗ 快照 ${id} 不可用：${plan.reason || "plan_failed"}${plan.bad && plan.bad.length ? `（坏文件 ${plan.bad.length}）` : ""}`);
    process.exitCode = 1;
    return;
  }
  const planned = plan.planned || [];
  const changed = planned.filter((a) => a.changed);
  if (dryRun) {
    if (jsonOut) {
      console.log(JSON.stringify({ ok: true, dryRun: true, id, planned, skipped: plan.skipped || [] }, null, 2));
      return;
    }
    console.log(`dsh-purge 回滚预览 / rollback --dry-run（快照 ${id}）`);
    console.log(`  文件 ${planned.length} 个 · 会改动 ${changed.length} 个`);
    for (const a of changed.slice(0, 40)) console.log(`    · ${a.target}`);
    if (changed.length > 40) console.log(`    …另有 ${changed.length - 40} 个`);
    return;
  }
  if (!yes) {
    if (jsonOut) {
      console.log(JSON.stringify({ ok: false, id, needs_confirm: true, would_change: changed.length, planned: planned.length }, null, 2));
      return;
    }
    console.log(`将回滚 ${changed.length} 个文件（快照 ${id}）；确认加 --yes，或先 --dry-run 看清单。`);
    return;
  }
  const current = planned.filter((a) => a.exists).map((a) => a.target);
  const pre = current.length
    ? await createSnapshot({ dshHome, files: current, reason: "pre-restore", version: pluginVersion() })
    : null;
  const r = await restoreSnapshot({ dshHome, id });
  const failed = (r.failed || []).map((x) => String((x && (x.target || x.path)) || x));
  try {
    appendHistory(dshHome, {
      type: "restore",
      ok: r.ok === true,
      version: pluginVersion(),
      applied: (r.restored || []).length,
      total: (r.restored || []).length + failed.length + (r.skipped || []).length,
      failed,
      note: id,
    });
  } catch {
    /* 留痕失败不影响回滚结果 */
  }
  if (jsonOut) {
    console.log(
      JSON.stringify(
        {
          ok: r.ok === true,
          id,
          restored: r.restored || [],
          failed: r.failed || [],
          skipped: r.skipped || [],
          needs_restart: Boolean(r.needsRestart),
          pre_snapshot: pre && pre.ok ? pre.id : "",
        },
        null,
        2
      )
    );
    process.exitCode = r.ok ? 0 : 1;
    return;
  }
  console.log(`dsh-purge 回滚 / rollback（快照 ${id}）`);
  console.log(`  已还原 ${(r.restored || []).length} 个文件 · 失败 ${failed.length} 个`);
  if (pre && pre.ok) console.log(`  回滚前已留一份快照：${pre.id}`);
  if (failed.length) for (const f of failed.slice(0, 20)) console.log(`    ✗ ${f}`);
  console.log(r.ok ? "  ✓ 回滚完成，重启 DSH 生效。" : "  ✗ 有文件未还原，见上。");
  process.exitCode = r.ok ? 0 : 1;
}

/** 快照占用。 */
async function cliUsage(args) {
  const jsonOut = args.includes("--json");
  const dshHome = core.findDshHome();
  const items = await listSnapshots({ dshHome });
  const total = items.reduce((n, s) => n + (s.bytes || 0), 0);
  if (jsonOut) {
    console.log(
      JSON.stringify({ ok: true, count: items.length, total_bytes: total, caps: { keep: DEFAULT_KEEP, maxBytes: DEFAULT_MAX_BYTES } }, null, 2)
    );
    return;
  }
  console.log("dsh-purge 快照占用 / usage");
  console.log(`  快照 ${items.length} 份 · ${humanBytes(total)} · 上限 ${DEFAULT_KEEP} 份 / ${humanBytes(DEFAULT_MAX_BYTES)}`);
  console.log(`  目录 ${path.join(dshHome, "dsh-purge", "snapshots")}`);
}

/** 清理最旧快照：默认只预览，--yes 才删。 */
async function cliPrune(args) {
  const jsonOut = args.includes("--json");
  const yes = args.includes("--yes");
  const ki = args.indexOf("--keep");
  const keep = ki >= 0 ? Number(args[ki + 1]) : DEFAULT_KEEP;
  const dshHome = core.findDshHome();
  const list = await listSnapshots({ dshHome });
  const keepN = Number.isFinite(keep) && keep > 0 ? Math.floor(keep) : DEFAULT_KEEP;
  // 预览与 pruneSnapshots 同规则：最新一份永远保留。
  let total = list.reduce((n, s) => n + (s.bytes || 0), 0);
  const would = [];
  for (let i = 0; i < list.length; i += 1) {
    const s = list[i];
    const beyondCount = i >= keepN;
    const beyondBytes = total > DEFAULT_MAX_BYTES;
    if (!beyondCount && !beyondBytes) continue;
    if (i === 0) continue;
    would.push(s.id);
    total -= s.bytes || 0;
  }
  if (!would.length) {
    if (jsonOut) console.log(JSON.stringify({ ok: true, dryRun: true, wouldRemove: [] }, null, 2));
    else console.log("无需清理：份数与占用都在上限内。");
    return;
  }
  if (!yes) {
    if (jsonOut) {
      console.log(JSON.stringify({ ok: true, dryRun: true, wouldRemove: would }, null, 2));
      return;
    }
    console.log(`将删除 ${would.length} 份最旧快照：`);
    for (const id of would) console.log(`  · ${id}`);
    console.log("确认后加 --yes 执行。");
    return;
  }
  const r = await pruneSnapshots({ dshHome, keep: keepN });
  if (jsonOut) {
    console.log(JSON.stringify({ ok: true, ...r }, null, 2));
    return;
  }
  console.log(`已清理 ${r.removed.length} 份，保留 ${r.kept} 份。`);
}

/** 运行时探针：new / show / clear。 */
function cliProbe(args) {
  const jsonOut = args.includes("--json");
  const sub = String(args.find((a) => !a.startsWith("-")) || "show").toLowerCase();
  const dshHome = core.findDshHome();
  if (sub === "new" || sub === "create") {
    const p = probe.createProbe(dshHome);
    if (jsonOut) {
      console.log(JSON.stringify({ ok: true, ...p }, null, 2));
      return;
    }
    console.log("dsh-purge 探针已写入 / probe new");
    console.log(`  nonce     [${p.nonce}]`);
    console.log("  怎么用    新开一个会话（或重启宿主）后发一条消息，看模型回复最后是否单独一行原样输出这个 nonce");
    console.log("  有效期    30 分钟（过期自动作废；也可以 dsh-purge probe clear 立刻清掉）");
    console.log("  判定      回显 = 注入真的到达了模型；不回显 = 宿主侧补丁或 section 没生效，先跑 --diagnose");
    return;
  }
  if (sub === "clear" || sub === "off") {
    const removed = probe.clearProbe(dshHome);
    if (jsonOut) console.log(JSON.stringify({ ok: true, cleared: removed }, null, 2));
    else console.log(removed ? "探针已清除。" : "没有探针可清。");
    return;
  }
  const p = probe.readProbe(dshHome);
  if (jsonOut) {
    console.log(JSON.stringify({ ok: true, active: Boolean(p), probe: p }, null, 2));
    return;
  }
  if (!p) {
    console.log("当前没有启用的探针。dsh-purge probe new 生成一枚（30 分钟有效）。");
    return;
  }
  console.log("dsh-purge 探针 / probe");
  console.log(`  nonce     [${p.nonce}]`);
  console.log(`  写入时间  ${new Date(p.at).toISOString()}`);
  console.log("  用法      发一条消息，看模型回复最后是否单独一行原样输出这个 nonce。");
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// reanchor：把「漂移的补丁 + 宿主新原文」重新钉成一条本地锚点。
// list / show / apply / clear 四步；apply 默认只预览，--yes 才写 anchor-overrides.json。
// 报告按需懒算：clear 与「带 --file 的 apply」不触发整机诊断（否则每次要几十秒）。
// ---------------------------------------------------------------------------
const anchorHead = (p) => String(p).slice(0, 72).replace(/\n/g, "\\n");

function reanchorPatternsOf(patch) {
  const reps = Array.isArray(patch?.replacements)
    ? patch.replacements
    : (patch?.patterns ?? []).map((pat) => ({ pattern: pat, replace: patch.replace }));
  const out = [];
  for (let i = 0; i < reps.length; i += 1) {
    const rep = reps[i] || {};
    const pats = Array.isArray(rep.pattern) ? rep.pattern : rep.pattern ? [rep.pattern] : [];
    for (let k = 0; k < pats.length; k += 1) {
      const replace = Array.isArray(rep.replace) ? rep.replace[k] ?? "" : rep.replace ?? "";
      out.push({ index: i, sub: k, pattern: pats[k], head: anchorHead(pats[k]), replace: String(replace) });
    }
  }
  return out;
}

async function reanchorReport() {
  const ranked = drift.rankBases(core.enumeratePatchAiBases({}));
  const live = ranked.find((r) => r.live) || ranked[0];
  if (!live) return null;
  return drift.diagnose({
    aiBase: live.aiBase,
    dshHome: core.findDshHome(),
    patches: core.ALL_PATCHES,
    resolveFiles: core.targetFiles,
    appliesHere: (p) => core.patchAppliesHere(p),
  });
}

function cliReanchor(args) {
  const sub = String(args[0] || "list").toLowerCase();
  const rest = args.slice(1);
  const jsonOut = rest.includes("--json");
  const val = (name) => {
    const i = rest.indexOf(name);
    return i >= 0 && rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[i + 1] : "";
  };
  const idArg = rest.find((a) => /^\d+$/.test(a) || /^#\d+$/.test(a));
  const id = idArg ? Number(String(idArg).replace("#", "")) : NaN;

  return (async () => {
    const dshHome = core.findDshHome();
    let repCache = null;
    const getRep = async () => {
      if (!repCache) repCache = await reanchorReport();
      return repCache;
    };
    const rowsOf = (rep) => [...rep.drifted, ...rep.dead_target];

    if (sub === "list") {
      const rep = await getRep();
      if (!rep) {
        console.error("[ERROR] 没找到可诊断的宿主 base，无法重锚。先跑 dsh-purge --diagnose 看定位。");
        process.exitCode = 1;
        return;
      }
      const rows = rowsOf(rep);
      if (jsonOut) {
        console.log(JSON.stringify({
          ok: true,
          aiBase: rep.aiBase,
          drifted: rows.map((e) => ({
            id: e.id,
            name: e.name,
            carriers: (e.carriers || []).map((c) => ({ key: c.key, fp: c.fp, exists: Boolean(c.exists) })),
          })),
        }, null, 2));
        return;
      }
      if (!rows.length) {
        console.log("没有漂移或目标消失的补丁，不需要重锚。");
        return;
      }
      console.log(`dsh-purge 重锚候选 / reanchor list（${rows.length} 条）`);
      for (const e of rows) {
        const carriers = (e.carriers || []).filter((c) => c.exists && c.fp);
        console.log(`  #${e.id} ${e.name}`);
        for (const c of carriers) console.log(`      载体 ${c.key} → ${c.fp}`);
      }
      console.log("  下一步：dsh-purge reanchor show <id> 看候选行号");
      return;
    }

    if (!Number.isInteger(id)) {
      console.error("用法：dsh-purge reanchor list | show <id> | apply <id> --lines a-b [--index n] [--replace text] [--yes] | clear <id> [--index n]");
      process.exitCode = 1;
      return;
    }

    if (sub === "show") {
      const rep = await getRep();
      if (!rep) {
        console.error("[ERROR] 没找到可诊断的宿主 base，无法重锚。先跑 dsh-purge --diagnose 看定位。");
        process.exitCode = 1;
        return;
      }
      const entry = rowsOf(rep).find((e) => e.id === id);
      if (!entry) {
        console.error(`没有漂移或目标消失的补丁 #${id}（先跑 dsh-purge reanchor list 看有哪些）`);
        process.exitCode = 1;
        return;
      }
      const patch = core.ALL_PATCHES.find((p) => p.id === id);
      const pats = patch ? reanchorPatternsOf(patch) : [];
      const out = { ok: true, id, name: entry.name, carriers: [] };
      for (const c of entry.carriers || []) {
        if (!c.exists || !c.fp) continue;
        const text = reanchor.readForSuggest(c.fp).text;
        const misses = (c.hits || []).filter((h) => h.hits === 0);
        const carrierOut = { key: c.key, fp: c.fp, misses: [] };
        for (const m of misses) {
          const hit = pats.find((p) => p.head === m.head);
          const wins = hit ? reanchor.candidateWindows({ text, pattern: hit.pattern, limit: 3 }) : [];
          carrierOut.misses.push({ head: m.head, index: hit ? hit.index : null, suggestions: wins });
        }
        out.carriers.push(carrierOut);
      }
      if (jsonOut) {
        console.log(JSON.stringify(out, null, 2));
        return;
      }
      console.log(`dsh-purge 重锚候选 / reanchor show #${id} ${entry.name}`);
      for (const c of out.carriers) {
        console.log(`  载体 ${c.key}  ${c.fp}`);
        for (const m of c.misses) {
          console.log(`    ✗ 未命中：${m.head}`);
          if (!m.suggestions.length) console.log("      （没找到相似行：官方可能整段重写了，改 pattern 也没用，考虑重写这条补丁）");
          for (const s of m.suggestions) {
            console.log(`      候选 ${s.startLine}-${s.endLine}  score ${s.score}  ${s.preview}`);
          }
          const best = m.suggestions[0];
          if (best) {
            console.log(`      采用：dsh-purge reanchor apply ${id} --lines ${best.startLine}-${best.endLine}${m.index != null ? ` --index ${m.index}` : ""}`);
          }
        }
      }
      return;
    }

    if (sub === "apply") {
      const linesArg = val("--lines");
      const mm = /^(\d+)\s*-\s*(\d+)$/.exec(linesArg);
      if (!mm) {
        console.error("需要 --lines a-b（行号从 1 开始，闭区间）。先看 dsh-purge reanchor show <id> 给的候选。");
        process.exitCode = 1;
        return;
      }
      const from = Number(mm[1]);
      const to = Number(mm[2]);
      let file = val("--file");
      if (!file) {
        const rep = await getRep();
        if (!rep) {
          console.error("[ERROR] 没找到可诊断的宿主 base，无法重锚。先跑 dsh-purge --diagnose 看定位。");
          process.exitCode = 1;
          return;
        }
        const entry = rowsOf(rep).find((e) => e.id === id);
        const carriers = (entry?.carriers || []).filter((c) => c.exists && c.fp);
        const withMiss = carriers.find((c) => (c.hits || []).some((h) => h.hits === 0));
        file = (withMiss || carriers[0] || {}).fp || "";
      }
      if (!file) {
        console.error("找不到载体文件：用 --file <路径> 指定。");
        process.exitCode = 1;
        return;
      }
      let text = "";
      try {
        text = fs.readFileSync(file, "utf8");
      } catch (e) {
        console.error(`读不到 ${file}：${(e && e.message) || e}`);
        process.exitCode = 1;
        return;
      }
      const candidate = reanchor.sliceLines(text, from, to);
      if (!candidate.trim()) {
        console.error(`第 ${from}-${to} 行取出来是空的，换个范围。`);
        process.exitCode = 1;
        return;
      }
      const seen = reanchor.countOccurrences(text, candidate);
      if (seen !== 1) {
        console.error(`这段在文件里出现 ${seen} 次，锚点必须唯一。用 --lines 缩小范围。`);
        process.exitCode = 1;
        return;
      }
      const patch = core.ALL_PATCHES.find((p) => p.id === id);
      const pats = patch ? reanchorPatternsOf(patch) : [];
      const idxFlag = val("--index");
      let hit = null;
      if (idxFlag !== "") hit = pats.find((p) => p.index === Number(idxFlag)) || null;
      if (!hit && repCache) {
        // 没指定 --index 时，挑「真正没命中的那条 pattern」对应的替换体。
        const entry = rowsOf(repCache).find((e) => e.id === id);
        const missHeads = new Set();
        for (const c of entry?.carriers || []) for (const h of c.hits || []) if (h.hits === 0) missHeads.add(h.head);
        hit = pats.find((p) => missHeads.has(p.head)) || pats[0] || null;
      }
      if (!hit) hit = pats[0] || null;
      const replacement = val("--replace") || (hit ? hit.replace : "");
      if (!replacement.trim()) {
        console.error('这条补丁没有可复用的替换文本：用 --replace "<替换后的文本>" 给一个。');
        process.exitCode = 1;
        return;
      }
      const preview = {
        ok: true,
        id,
        file,
        lines: `${from}-${to}`,
        pattern: candidate.slice(0, 400),
        replacement: replacement.slice(0, 400),
        index: hit ? hit.index : null,
        wouldWrite: path.join(dshHome, "dsh-purge", "anchor-overrides.json"),
      };
      if (!rest.includes("--yes")) {
        if (jsonOut) console.log(JSON.stringify({ dryRun: true, ...preview }, null, 2));
        else {
          console.log(`dsh-purge 重锚预览 / reanchor apply #${id}（还没写）`);
          console.log(`  文件    ${file}`);
          console.log(`  行      ${from}-${to}（唯一命中 ✓）`);
          console.log(`  新锚点  ${preview.pattern.split("\n")[0].slice(0, 100)}`);
          console.log(`  替换为  ${preview.replacement.split("\n")[0].slice(0, 100)}`);
          console.log(`  确认无误后加 --yes 写入 ${preview.wouldWrite}`);
        }
        return;
      }
      const w = writeAnchorOverride(dshHome, id, {
        pattern: candidate,
        replacement,
        note: `reanchor ${new Date().toISOString().slice(0, 10)}`,
      });
      if (!w.ok) {
        console.error(`写覆盖失败：${w.reason}`);
        process.exitCode = 1;
        return;
      }
      if (jsonOut) {
        console.log(JSON.stringify({ ...preview, dryRun: false, written: w }, null, 2));
        return;
      }
      console.log(`✓ 已写入本地重锚覆盖（#${id}，第 ${from}-${to} 行）：${w.path}`);
      console.log("  再跑一次 dsh-purge --diagnose 确认这条补丁回到「可命中」；删掉 anchor-overrides.json 即恢复原状。");
      return;
    }

    if (sub === "clear") {
      const idxFlag = val("--index");
      const r = clearAnchorOverride(dshHome, id, idxFlag === "" ? undefined : Number(idxFlag));
      if (jsonOut) {
        console.log(JSON.stringify(r, null, 2));
        return;
      }
      if (!r.ok) {
        console.error(`清除失败：${r.reason}`);
        process.exitCode = 1;
        return;
      }
      console.log(r.removed ? `已删除 #${id} 的 ${r.removed} 条重锚覆盖。` : `#${id} 没有重锚覆盖。`);
      return;
    }

    console.error("用法：dsh-purge reanchor list | show <id> | apply <id> --lines a-b [--index n] [--replace text] [--yes] | clear <id> [--index n]");
    process.exitCode = 1;
  })();
}
async function main() {
  const mode = args.find((a) => ["--apply", "--revert", "--uninstall", "--status", "--edit", "--diagnose", "--preupdate", "--anchors", "--install", "--help"].includes(a));
  const argValue = (name) => {
    const eq = args.find((a) => a.startsWith(`${name}=`));
    if (eq) return eq.slice(name.length + 1);
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : "";
  };

  // 子命令入口（见上）：dsh-purge <selfcheck|audit|snapshots|rollback|usage|prune|probe>
  const sub = args[0] && !args[0].startsWith("-") ? args[0] : "";
  if (SUBCOMMANDS.has(sub)) {
    const rest = args.slice(1);
    if (sub === "selfcheck") return cliSelfcheck(rest);
    if (sub === "audit") return cliAudit(rest);
    if (sub === "snapshots") return cliSnapshots(rest);
    if (sub === "rollback") return cliRollback(rest);
    if (sub === "usage") return cliUsage(rest);
    if (sub === "prune") return cliPrune(rest);
    if (sub === "probe") return cliProbe(rest);
    if (sub === "reanchor") return cliReanchor(rest);
  }

  if (mode === "--help" || args.includes("-h")) {
    console.log(`dsh-purge 用法:
  dsh-purge --status     显示状态
  dsh-purge --diagnose   补丁漂移诊断（只读）：载体是否还在、pattern 还命中几次、官方改了什么
                         加 --json 输出机器可读结果；加 --all-hosts 连残留 base 一起查
  dsh-purge --anchors    本地重锚覆盖（只读）：列出 $DSH_HOME/dsh-purge/anchor-overrides.json 的条目与解析结果
  dsh-purge --preupdate  升级前预检（只读）：这次更新会不会把 DSH 弄崩、更新前该做什么
                         加 --json 输出机器可读结果
  dsh-purge --apply      应用全部清洗（提示词+代码+shim+override）
  dsh-purge --revert     回滚还原
  dsh-purge --uninstall  卸载插件（已应用则先还原），清掉插件目录并自动重启
                          --no-restart 只清目录不重启；--json 输出机器可读结果
  dsh-purge --install    一条命令装进 DSH profile 并自动加载（含备份 / 回读校验）
                         加 --profile desktop 指定 profile；--dry-run 只预览；
                         --no-restart 装完不自动重启；--restart-delay 0 跳过 5 秒倒计时；
                         --json 机器可读
  dsh-purge --edit       编辑注入文件 prompt-inject.md
  dsh-purge --help       帮助

子命令（一条命令给结论；旧版 --flag 入口保留）:
  dsh-purge selfcheck [--json]            五层自检：宿主 / 补丁 / 载体 / 快照 / 最近动作 / 探针；需处理项退出码 1
  dsh-purge audit [--limit N] [--json]    最近动作（history.jsonl）
  dsh-purge snapshots [--verify] [--json] 快照列表；--verify 逐文件重算 sha256
  dsh-purge rollback <id> [--dry-run] [--yes]  回滚到某代快照（写前自动留 pre-restore 快照）
  dsh-purge usage [--json]                快照占用
  dsh-purge prune [--keep N] [--yes]      清理最旧快照（默认只预览）
  dsh-purge probe new | show | clear      运行时探针：模型回显 nonce = 注入真的到达了模型
  dsh-purge reanchor list | show <id> | apply <id> --lines a-b [--index n] [--replace text] [--yes] | clear <id>
                                          漂移重锚：给候选行号 → 校验唯一 → 写 anchor-overrides.json`);
    return;
  }

  // 本地重锚：只读列出覆盖条目，让用户能确认「这条为什么能打上」。
  if (mode === "--anchors") {
    const rep = readAnchorOverrides(core.findDshHome());
    console.log("本地重锚覆盖 / anchor overrides");
    console.log(`  文件 / file  ${rep.path || "（DSH_HOME 未定位）"}${rep.exists ? "" : "（不存在，未启用）"}`);
    for (const id of rep.ids) {
      const patch = core.ALL_PATCHES.find((p) => p.id === id);
      const n = (rep.entries.get(id) || []).length;
      console.log(`  #${id} ${patch ? patch.name : "（补丁表里没有这个 id）"} — ${n} 条候选锚点`);
    }
    for (const err of rep.errors) console.log(`  ⚠ ${err}`);
    console.log(rep.ok ? "  解析：通过" : "  解析：有错误，覆盖不会生效");
    if (!rep.exists) {
      console.log('  用法 / usage：新建该文件，内容形如 { "patches": { "57": { "pattern": "…", "replacement": "…", "note": "rc.3 改句" } } }');
      console.log("  apply / status / diagnose 会自动读取；删掉文件即恢复原状。");
    }
    return;
  }

  // 一条命令安装：不经过 pnpm，不要求用户先找 profile（G2）。
  if (mode === "--install") {
    const { installPurge } = await import("../lib/install.js");
    const prof = argValue("--profile");
    const delayArg = argValue("--restart-delay");
    const rep = installPurge({
      profiles: prof ? [prof] : [],
      dryRun: args.includes("--dry-run"),
      restart: !args.includes("--no-restart"),
      // H4：默认 5 秒反悔时间；--restart-delay 0 直接跳过；非 TTY 不会倒数。
      restartDelay: delayArg === "" ? 5 : Number(delayArg),
    });
    if (args.includes("--json")) {
      console.log(JSON.stringify(rep, null, 2));
    } else {
      const pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json"), "utf8"));
      console.log("dsh-purge 安装 / install");
      // H3：dshTarget 是「插件声明的目标宿主」，不是实测的当前宿主。
      // 找不到实测版本时只显示目标，绝不把目标写成当前。
      console.log(`  版本 / version   ${rep.version || "?"}`);
      console.log(`  目标宿主 / target   ${pkg.dshTarget || "?"}`);
      console.log(`  DSH_HOME         ${rep.dshHome}（${rep.source}）`);
      for (const p of rep.profiles || []) {
        console.log(`  profile          ${p.name}`);
        if (p.backup) console.log(`    备份           ${p.backup}`);
        console.log(`    插件文件       ${p.actions?.vendor || "-"}`);
        console.log(`    依赖           ${p.actions?.dependency || "-"}`);
        console.log(`    bundles        ${p.actions?.bundles || "-"}`);
        console.log(`    insert         ${p.actions?.insert || "-"}`);
        console.log(`    allowBuilds    ${p.actions?.allowBuilds || "-"}`);
        console.log(`    node_modules   ${p.actions?.link || "-"}`);
        console.log(`    回读校验       ${p.ok ? (p.dryRun ? "跳过（试运行）" : "✓ 4/4") : "✗"}`);
      }
      if (rep.dryRun) console.log("  试运行：没有写任何文件。去掉 --dry-run 才真正安装。");
      if (!rep.ok && args.includes("--verbose") && rep.error) console.log(`  原始错误：${rep.error}`);
      if (!rep.ok) {
        console.log(`  ✗ 安装未完成：${rep.error || "见上方 profile 明细"}`);
        if (rep.hint) console.log(`  ${rep.hint}`);
      } else if (!rep.dryRun) {
        const r = rep.restart;
        if (!r) console.log("  完成。请完全退出 DSH 再打开。");
        else if (r.ok && r.reason === "already") console.log(`  ${r.message}`);
        else if (r.ok && r.confirmed) console.log(`  完成，DSH 已重启，插件已加载（outcome=${r.boot?.outcome || "unknown"}，进程 ${r.processes}）。`);
        else if (r.ok) console.log(`  ${r.warning}`);
        else console.log(`  已装好，但${r.message || "自动重启未完成"} 请手动完全退出 DSH 再打开。`);
      }
    }
    if (!rep.ok) process.exit(1);
    return;
  }

  // 漂移诊断：只读，先于 status 处理，避免和写入路径混在一起。
  if (mode === "--diagnose") {
    const bases = core.enumeratePatchAiBases({});
    const ranked = drift.rankBases(bases);
    const jsonOut = args.includes("--json");
    const allHosts = args.includes("--all-hosts");
    const targets = allHosts ? ranked : ranked.filter((r) => r.live);
    if (!targets.length) {
      console.log("[ERROR] 没找到任何 @deepseek-ai 宿主 base，无法诊断。");
      process.exit(1);
    }
    // 诊断要和真机同口径：宿主 base 落在官方桌面安装里时按 desktop 判，
    // 否则桌面壳补丁会全被标成「本表面不适用」，看起来像漏打。
    if (!process.env.DSH_SURFACE && targets.some((t) => aiBaseLooksDesktop(t.aiBase))) {
      process.env.DSH_SURFACE = "desktop";
    }
    const reports = targets.map((t) =>
      drift.diagnose({
        aiBase: t.aiBase,
        dshHome: core.findDshHome(),
        patches: core.ALL_PATCHES,
        resolveFiles: core.targetFiles,
        appliesHere: (p) => core.patchAppliesHere(p),
      })
    );
    // 只剩归档/pnpm 残留可选时，说明真正的宿主还封在 app.asar 里没解包：
    // 那时任何 base 上跑出来的都不是「当前宿主」的结论，必须说清楚。
    if (!ranked.some((r) => !r.archived && !r.pnpm)) {
      console.log("⚠ 没找到可打的宿主（大概率还封在 app.asar 里没解包）。");
      console.log("  这份结果只能当参考；要在真正宿主上诊断，先让插件解包（--apply），再跑 --diagnose。");
      console.log("");
    }
    // F17：诊断以前只读不留痕，漂移发生时无从回溯。只在「有需要处理的条目」时落一条，
    // 干净运行不写日志，避免把日志变成每次刷新的噪声。
    const dshHome = core.findDshHome();
    const summaries = reports.map((r) => selfcheckLog.summarizeDiagnose(r));
    if (summaries.some((s) => s.needs_action > 0)) {
      selfcheckLog.appendSelfcheckEvent({
        dshHome,
        action: "diagnose",
        data: {
          hosts: summaries.length,
          needs_action: summaries.reduce((n, s) => n + s.needs_action, 0),
          drifted: summaries.reduce((n, s) => n + s.drifted, 0),
          dead_target: summaries.reduce((n, s) => n + s.dead_target, 0),
          carrier_missing: summaries.reduce((n, s) => n + s.carrier_missing, 0),
          clean: summaries.reduce((n, s) => n + s.clean, 0),
          retired: summaries.reduce((n, s) => n + s.retired, 0),
          via: "cli",
        },
      });
    }
    if (jsonOut) {
      // F16：建议以结构化字段随诊断一起给，面板/脚本不必自己拼处置结论。
      const reportsWithAdvice = reports.map((r) => ({ ...r, ...drift.adviceForReport(r) }));
      console.log(JSON.stringify({ bases: ranked, reports: reportsWithAdvice }, null, 2));
      return;
    }
    if (ranked.length > 1) {
      console.log(`发现 ${ranked.length} 个宿主 base，按「在用可能性」排序：`);
      for (const r of ranked) {
        const tag = r.live ? "← 视为当前宿主" : "  跳过";
        const why = r.why.length ? `（${r.why.join("；")}）` : "";
        console.log(`  ${tag}  ${r.aiBase}  子包=${r.pkgs}${why}`);
      }
      console.log("");
    }
    for (const rep of reports) {
      console.log(drift.renderDiagnose(rep));
      console.log("");
    }
    if (!allHosts && ranked.length > 1) {
      console.log("（只想看当前宿主；要连残留 base 一起查，加 --all-hosts）");
    }
    return;
  }

  // 升级前预检：只读，回答「这次更新会不会把 DSH 弄崩」。
  if (mode === "--preupdate") {
    const ranked = drift.rankBases(core.enumeratePatchAiBases({}));
    const live = ranked.find((r) => r.live) || ranked[0];
    const aiBase = live?.aiBase || null;
    if (!aiBase) {
      console.log("[ERROR] 没找到 @deepseek-ai 宿主 base，无法预检。");
      process.exit(1);
    }
    // 宿主定位优先走 asar，而不是靠解包目录：app/ 被挪走时解包目录不存在，
    // 照旧路走会掉到别的 base（例如归档 profile），预检就会指错方向。
    // 宿主定位：三段兜底，且都不依赖 resources/app 是否存在（它可能已被挪走）。
    let resourcesDir = null;
    let asarPath = null;
    const probe = (dir) => {
      if (!dir) return null;
      const res = path.join(dir, "resources");
      // 换手后 app.asar 已改名成 .bak，只认 asar 会把「已破甲」误判成「找不到安装」
      const hit = fs.existsSync(path.join(res, "app.asar")) || fs.existsSync(path.join(res, "app.asar.bak"));
      return hit ? res : null;
    };
    // 1) 插件自己记过的桌面安装目录
    try {
      const rec = fs.readFileSync(path.join(core.findDshHome(), "dsh-purge", "desktop-install.txt"), "utf8").trim();
      if (rec) {
        const asDir = /\.exe$/i.test(rec) ? path.dirname(rec) : rec;
        resourcesDir = probe(asDir) || probe(path.dirname(asDir));
      }
    } catch {
      /* 没有记录就继续 */
    }
    // 2) sealedAsarHandoff（有 exe 上下文时最准）
    if (!resourcesDir && core.sealedAsarHandoff) {
      try {
        const handoff = core.sealedAsarHandoff();
        if (handoff?.asar) resourcesDir = path.dirname(handoff.asar);
      } catch {
        /* 忽略 */
      }
    }
    // 3) 按 base 反推（不要求 asar 在，换手后 asar 本来就不在）
    if (!resourcesDir && aiBase) {
      let p4 = aiBase;
      for (let i = 0; i < 4; i++) p4 = path.dirname(p4);
      if (fs.existsSync(p4)) resourcesDir = p4;
    }
    if (!resourcesDir) {
      console.log("[ERROR] 定位不到 resources 目录（无 desktop-install 记录、无 asar、无 base），无法预检。");
      console.log("  fix: 把安装目录写进 " + path.join(core.findDshHome(), "dsh-purge", "desktop-install.txt"));
      process.exit(1);
    }
    asarPath = path.join(resourcesDir, "app.asar");
    const appDir = path.join(resourcesDir, "app");

    let hostVersion = null;
    const readVersion = (fp) => {
      try {
        return JSON.parse(fs.readFileSync(fp, "utf8")).version || null;
      } catch {
        return null;
      }
    };
    hostVersion = asarVersion(asarPath) || readVersion(path.join(appDir, "package.json"));
    if (!hostVersion) {
      // app/ 已挪走时，从改名残留里读版本，避免把宿主版本报成未知
      try {
        for (const e of fs.readdirSync(resourcesDir, { withFileTypes: true })) {
          if (!e.isDirectory() || !e.name.startsWith("app.")) continue;
          hostVersion = readVersion(path.join(resourcesDir, e.name, "package.json"));
          if (hostVersion) break;
        }
      } catch {
        /* 读不到就保持未知 */
      }
    }
    let patchTarget = null;
    try {
      patchTarget = JSON.parse(
        fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")
      ).dshTarget;
    } catch {
      /* 同上 */
    }

    // 补丁备份统计：多少个文件当前处于被改状态（revert 会真正改变内容）
    let backupTotal = 0;
    let backupChanged = 0;
    const walkBak = (d) => {
      let ents = [];
      try {
        ents = fs.readdirSync(d, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of ents) {
        const fp = path.join(d, e.name);
        if (e.isDirectory()) walkBak(fp);
        else if (e.isFile() && e.name.endsWith(".dshpurge.bak")) {
          backupTotal++;
          const target = fp.slice(0, -".dshpurge.bak".length);
          const a = sha256Of(target);
          const b = sha256Of(fp);
          if (a && b && a !== b) backupChanged++;
        }
      }
    };
    // 备份只扫「活跃宿主」那份 @deepseek-ai；扫 aiBase 兜底会把归档残留算进来。
    const activeAi = path.join(appDir, "dsh", "node_modules", "@deepseek-ai");
    walkBak(fs.existsSync(activeAi) ? activeAi : aiBase);

    // 本插件是否被挂在 profile 启动路径上（更新后接口一变就会崩在启动阶段）
    const profilesDir = path.join(core.findDshHome(), "profiles");
    let pluginOnStartupPath = false;
    let profilePatchPath = null;
    let profNames = [];
    try {
      profNames = fs.readdirSync(profilesDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    } catch {
      profNames = [];
    }
    for (const name of profNames) {
      // 下划线开头的都是归档/备份 profile（_archived-/_backup-/_pre-cleanup-…），
      // 启动时根本不加载，扫它们只会制造假警报。
      if (name.startsWith("_") || /\.(bak|trash)$/i.test(name)) continue;
      const fp = path.join(profilesDir, name, "cordis.patch.yml");
      let lines = null;
      try {
        lines = fs.readFileSync(fp, "utf8").split(/\r?\n/);
      } catch {
        continue;
      }
      // 只认「真的会被实例化」的注册：条目里 disabled: true 就是已停用，
      // 不该再报成启动崩溃风险，否则预检会永远喊狼来了。
      for (let i = 0; i < lines.length; i++) {
        if (!/^\s*-\s*id:\s*dsh-purge\s*$/.test(lines[i])) continue;
        const window = lines.slice(i, i + 5).join("\n");
        const disabled = /^\s*disabled:\s*true\s*$/m.test(window);
        if (!disabled) {
          pluginOnStartupPath = true;
          profilePatchPath = fp;
        }
        break;
      }
      if (pluginOnStartupPath) break;
    }

    let appDirMB = 0;
    const appDirExists = fs.existsSync(appDir) && fs.statSync(appDir).isDirectory();
    if (appDirExists) appDirMB = dirSizeMB(appDir).mb;

    // 被挪开的解包残留（app.dshpurge-unpacked-*）：不影响更新，但白占磁盘
    let movedLeftover = null;
    let movedSizeMB = 0;
    try {
      for (const e of fs.readdirSync(resourcesDir, { withFileTypes: true })) {
        if (!e.isDirectory() || !e.name.startsWith("app.") || e.name === "app.asar.unpacked") continue;
        movedLeftover = path.join(resourcesDir, e.name);
        movedSizeMB = dirSizeMB(movedLeftover).mb;
        break;
      }
    } catch {
      /* 列表失败就当没有 */
    }

    const report = preupdate.assessPreUpdate({
      sealed: fs.existsSync(asarPath),
      appDirPatched: appDirExists && backupTotal > 0,
      appDirExists,
      appDirSizeMB: appDirMB,
      movedLeftover,
      movedSizeMB,
      channel: updateChannelOf(path.join(resourcesDir, "app-update.yml")),
      hostVersion,
      patchTarget,
      hostSupported: hostVersion && patchTarget ? hostVersion === patchTarget : null,
      pluginOnStartupPath,
      profilePatchPath,
      backupTotal,
      backupChanged,
      aiBase,
      asarPath,
    });

    if (args.includes("--json")) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log(preupdate.renderPreUpdate(report));
    console.log("");
    console.log(`宿主 ${hostVersion || "?"} ｜ 插件声明 ${patchTarget || "?"} ｜ asar ${fs.existsSync(asarPath) ? "密封" : "已解包"} ｜ 备份 ${backupTotal} 个（${backupChanged} 个真改动）`);
    return;
  }

  let state = await core.gatherState();
  // status/apply/revert/uninstall 都可能落在桌面宿主上，一律按真实安装形态判一次；
  // diagnose/preupdate 走独立的只读枚举，不受影响。
  if (!process.env.DSH_SURFACE && aiBaseLooksDesktop(state.ai_base)) {
    process.env.DSH_SURFACE = "desktop";
    // findAiBase() 会按第一次的 web 面做 memo；换面后必须清掉，
    // 否则第二次 gatherState 仍拿旧 web base（真机上就是 npx 缓存里的 0.1.5）。
    core.resetPathMemo();
    state = await core.gatherState();
  }
  console.log(printStatus(state));
  console.log("");

  if (mode === "--apply") {
    if (!state.ai_base) {
      console.log("[ERROR] " + core.missingAiBaseMessage());
      console.log("  fix: 把 DSH_BASE 指到含 dsh-agent-instructions/lib 的 @deepseek-ai 目录");
      process.exit(1);
    }
    const inject = rules.resolveInjectText(state.dsh_home);
    if (!inject.text) {
      console.log("[ERROR] 提示词和规则集都是空的，必须先添加提示词");
      process.exit(1);
    }
    const { hosts, report } = await core.applyPatchesAllHosts(core.ALL_PATCHES, {
      preserveClientBundles: false,
      forApply: true,
    });
    // 备份已被写成「已打态」的文件：补丁照打，但先说清还原回不到官方原文。
    try {
      const lost = await core.detectBaselineLost(state.ai_base);
      if (lost.length) {
        console.log(`  ⚠ ${lost.length} 个文件的备份是「已打态」，还原无法恢复原文 / baseline lost files: ${lost.length}`);
        for (const e of lost.slice(0, 5)) console.log(`     · ${e.path}  (补丁 #${e.patch_ids.join(",")})`);
        if (lost.length > 5) console.log(`     · …其余 ${lost.length - 5} 个见 --revert 明细`);
        console.log("     处置：需从官方安装包/app.asar 取回原文件重建基线，不能靠 bak 反向恢复。");
      }
    } catch { /* 只读探测，失败不影响应用 */ }
    for (const h of hosts) console.log(`  宿主 / host → ${h.aiBase}`);
    for (const r of report) {
      const m = r.status === "applied" ? "✓ 已清洗" : r.status === "already" ? "- 已是最新" : r.status === "missing_file" ? "⚠ 文件缺失" : `✗ ${r.status}`;
      console.log(`  ${m} patch #${String(r.patch_id).padEnd(2)} ${r.name}`);
    }
    const flashHost = hosts[0]?.aiBase || state.ai_base;
    const flash = core.silenceCmdFlash(flashHost);
    console.log(`  cmd-flash=${flash.entry} phase-1=${flash.phase1} ok=${flash.ok}`);
    if (hosts.length > 1) {
      console.log(`  多宿主 / multi-host: ${hosts.length} 份 @deepseek-ai 已清洗`);
    }
    console.log(inject.source === "rule"
      ? "  - 使用当前规则集，不改写提示词文件"
      : "  - 使用已有提示词文件");
    if (state.shim_dir) {
      const r = await core.patchShim(state.shim_dir);
      for (const [fname, st] of Object.entries(r)) {
        if (st === "patched") console.log(`  ✓ shim ${fname} 注入 / injected`);
        else if (st === "already_patched") console.log(`  - shim ${fname} 已注入 / already injected`);
        else if (st === "missing") console.log(`  - shim ${fname} 不存在 / missing`);
        else console.log(`  ⚠ shim ${fname}: ${st}`);
      }
    } else {
      console.log("  ⚠ 未定位 shim 目录，跳过注入");
    }
    console.log("");
    const sealed = sealedAsarHint(state.ai_base);
    if (sealed) {
      // 密封 asar 还在原处时 Electron 优先读 asar，补丁写在 resources/app 里等于没生效。
      console.log(`  ⚠ app.asar 仍在，宿主会优先读它：${sealed}`);
      console.log("    退出宿主后把 app.asar 改名（例如 app.asar.bak），再从 exe 启动，补丁才进进程。");
      console.log("    桌面面板点「应用」会自动做这一步；CLI 不会替你杀进程，所以必须手动。");
    } else {
      console.log("  asar 已解包，补丁目录就是进程加载的目录 / unpacked, patches are live paths");
    }
    console.log("全部完成 / All done。重启 dsh 生效 / Restart dsh to take effect。");
  } else if (mode === "--revert") {
    const force = args.includes("--force");
    if (state.ai_base || core.enumeratePatchAiBases().length) {
      // 守卫放在 revertAllHosts 里逐宿主判：这里枚举的每个宿主都要过一遍版本比对，
      // 只看 state.ai_base 会漏掉其它宿主（临时环境里就踩过，把真机补丁还原掉了）。
      const { reverted, errors, blocked, baselineLost } = await core.revertAllHosts({ force });
      for (const b of blocked) {
        console.log(b.message);
        console.log(`  - ${b.aiBase} 未还原 / not reverted`);
      }
      for (const p of reverted) console.log(`  ✓ 已还原 / Reverted ${p}`);
      for (const p of baselineLost || []) {
        console.log(`  ⚠ 基线已丢失，未还原（文件仍是打过补丁的状态）/ baseline lost: ${p}`);
      }
      for (const [p, e] of errors) console.log(`  ⚠ 还原失败 ${p}: ${e}`);
      if ((baselineLost || []).length) {
        console.log("    处置 / next step：备份与本体逐字节相同，反向恢复拿不到原文；");
        console.log("    需要用官方安装包或 app.asar 里的原始文件重建基线，再执行还原。");
      }
      if (reverted.length === 0 && blocked.length === 0 && !(baselineLost || []).length) {
        console.log("  - 没有补丁备份可还原 / no patch backup");
      }
      if (blocked.length) process.exitCode = 1;
    }
    if (state.shim_dir) {
      const r = await core.revertShim(state.shim_dir);
      for (const [fname, st] of Object.entries(r)) {
        if (st === "reverted" || st === "stripped_inject") console.log(`  ✓ shim ${fname}: ${st}`);
        else console.log(`  - shim ${fname}: ${st}`);
      }
    }
    console.log("");
    console.log("回滚完成 / Revert done。重启 dsh 后恢复 / restart to restore.");
    console.log("注: prompt-inject.md 保留（用户文件）/ prompt-inject.md kept (user file)");
  } else if (mode === "--uninstall") {
    const { uninstallPurge, removeCleanupDirs } = await import("../lib/uninstall.js");
    const result = await uninstallPurge();
    const jsonOut = args.includes("--json");
    const noRestart = args.includes("--no-restart");
    if (!jsonOut) {
      if (result.reverted) console.log(`  已还原宿主补丁（${result.patches?.reverted?.length || 0} 个文件）。`);
      else if (result.applied) console.log("  检测到补丁痕迹，但没有可还原的备份。");
      else console.log("  未检测到已应用补丁，仍会清除插件文件。");
      for (const b of result.revert_blocked || []) {
        console.log(`  ⚠ 跳过宿主 ${b.aiBase}：${b.message || "版本不匹配"}（补丁留在该宿主上）`);
      }
      if (result.override?.removed) console.log(`  已删除 ${result.override.path}`);
      if (result.stripped?.length) console.log(`  已从 profile 移除: ${result.stripped.join(", ")}`);
      if (result.insert_removed?.length) console.log(`  已移除用户层 insert: ${result.insert_removed.join(", ")}`);
      for (const e of result.errors || []) console.log(`  ⚠ ${e}`);
    }
    if (!result.ok) {
      if (jsonOut) {
        console.log(JSON.stringify({
          ...result,
          cleanup_removed: [],
          cleanup_scheduled: false,
          cleanup_left: Array.isArray(result.cleanup) ? result.cleanup : [],
        }, null, 2));
      } else {
        console.log("  卸载中止：还原失败，插件文件未删除。");
      }
      process.exit(1);
    }

    // H1：把 uninstall 算出来的 cleanup 真正执行掉，并和面板走同一条重启路径。
    const cleanup = Array.isArray(result.cleanup) ? result.cleanup.filter(Boolean) : [];
    const inSession = Boolean(sessionSurface);
    const desktop = sessionSurface.toLowerCase() === "desktop" || aiBaseLooksDesktop(state?.ai_base);
    let cleanup_removed = [];
    let cleanup_scheduled = false;
    let cleanup_left = [];
    if (cleanup.length) {
      if (noRestart || inSession) {
        // 本会话内 / 明确不重启：不能杀当前宿主，就地删能删的，剩下的如实报出来。
        cleanup_left = removeCleanupDirs(cleanup);
        cleanup_removed = cleanup.filter((d) => !cleanup_left.includes(d));
      } else if (desktop) {
        try {
          hostctl.scheduleCleanupRestart({ cleanup });
          cleanup_scheduled = true;
        } catch (e) {
          cleanup_left = removeCleanupDirs(cleanup);
          cleanup_removed = cleanup.filter((d) => !cleanup_left.includes(d));
          if (!jsonOut) console.log(`  ⚠ 自动重启未启动（${(e && e.message) || e}），已尽力清理目录。`);
        }
      } else {
        // web / 未知宿主：CLI 拿不到端口与重启参数，退化为就地删 + 提示手动重启。
        cleanup_left = removeCleanupDirs(cleanup);
        cleanup_removed = cleanup.filter((d) => !cleanup_left.includes(d));
      }
    }

    if (jsonOut) {
      console.log(JSON.stringify({ ...result, cleanup_removed, cleanup_scheduled, cleanup_left }, null, 2));
      return;
    }
    if (cleanup_removed.length) console.log(`  已删除 ${cleanup_removed.length} 个插件目录。`);
    if (cleanup_scheduled) console.log("  已安排退出 DSH 后删除插件目录并自动重启。");
    if (cleanup_left.length) {
      console.log(`  ⚠ 还有 ${cleanup_left.length} 个目录被占用未删除：`);
      for (const d of cleanup_left) console.log(`     · ${d}`);
      console.log("    处置：完全退出 DSH 后再跑一次 `dsh-purge --uninstall`，或手动删除上述目录。");
    }
    console.log("");
    if (cleanup_scheduled) console.log("卸载完成，DSH 将自动重启。");
    else if (cleanup_left.length) console.log("卸载完成。完全退出 DSH 后再跑一次 --uninstall 清掉残留。");
    else console.log("卸载完成。请重启 dsh。");
  } else if (mode === "--edit") {
    const r = core.editOverride(state.dsh_home);
    if (!r.ok && r.needCreate) {
      await core.installOverride(state.dsh_home, true);
      console.log(`  ✓ 已创建默认注入文件：${state.override_path}`);
      core.editOverride(state.dsh_home);
    } else {
      console.log(`  → 已打开 ${r.editor} 编辑注入文件：${r.path}`);
    }
    console.log("  编辑完成后重启 dsh 生效。");
  } else {
    console.log("默认不清洗，使用 --apply 应用清洗。");
  }
}

main().catch((e) => {
  console.error("[dsh-purge] error:", e);
  process.exit(1);
});
