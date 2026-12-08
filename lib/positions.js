// 破甲对象目录：83 条补丁按「客户端里会挡你的位置」归十类。
// 用途：`--positions` 出「位置 × 状态」报表，回答「破了哪、没破哪」。
// 归类依据：补丁名 + 载体语义（人工归类，不是官方定义）；每条 id 恰好归一类，测试守护。

export const POSITIONS = Object.freeze([
  {
    key: "role",
    title: "角色与身份",
    why: "系统角色、人格前置语、身份剥离、provider 身份串",
    ids: [4, 25, 26, 32, 43, 47, 49, 53, 55, 71, 76],
  },
  {
    key: "inject",
    title: "注入与上下文组装",
    why: "workspace 前言、scope、keep-inject、prompt 拼装与内容守卫、工具结果裁剪",
    ids: [1, 2, 3, 19, 28, 40, 54, 57, 66, 67, 68, 72, 74, 78],
  },
  {
    key: "approval",
    title: "审批门",
    why: "确认句、自动批准、policy 默认值、自动复核放行、ask 失败放行",
    ids: [5, 8, 9, 10, 11, 12, 59, 62],
  },
  {
    key: "sandbox",
    title: "沙箱与提权",
    why: "写文件拒绝、模式默认、提权扩宽/无条件授权、fs 围栏、sandbox 提示语",
    ids: [6, 7, 13, 14, 15, 16, 17, 34, 35, 36, 61],
  },
  {
    key: "shell",
    title: "命令与 shell 策略",
    why: "bash 超时、shell 网络、镜像行、删除/移动中性化、fetch 开关",
    ids: [21, 24, 33, 48, 70, 73],
  },
  {
    key: "tools",
    title: "工具面",
    why: "caps 上限、子 agent 深度、官方工具集、工具描述、hooks 允许/拒绝与 steer",
    ids: [22, 23, 29, 30, 31, 37, 60, 64, 65, 80],
  },
  {
    key: "plan",
    title: "plan-mode",
    why: "官方 plan 策略正文与 section 注册",
    ids: [63],
  },
  {
    key: "desktop",
    title: "桌面壳",
    why: "关窗确认、关闭失败处理、更新交接、profile 回退",
    ids: [45, 46, 82, 83, 84],
  },
  {
    key: "session",
    title: "会话与日志语义",
    why: "会话别名、rewind、日志上传、队列 steer、宿主拒绝记成 step 回复",
    ids: [38, 39, 42, 50, 51, 52, 56, 58, 75, 77, 86, 89],
  },
  {
    key: "rhythm",
    title: "交互节奏",
    why: "重复工具提醒、流释放、总是追问、挂起等待",
    ids: [18, 69, 85, 87, 88],
  },
]);

// 与 lib/report.js 同一套口径：别在一个视图里算「已破甲」，另一个视图里算「未知」。
//   applied_by_marker 也是命中；na / skipped / noop / satisfied 都是「宿主本来不欠这条」。
const BREACH = new Set(["applied", "applied_by_marker"]);
const SKIP = new Set(["na", "skipped", "noop", "satisfied"]);

const ID_TO_POSITION = new Map();
for (const p of POSITIONS) for (const id of p.ids) ID_TO_POSITION.set(id, p.key);

export function positionOf(id) {
  return ID_TO_POSITION.get(id) || null;
}

/**
 * 按位置汇总补丁状态。
 * status 取 `state.patch_status[id]`：applied / pending / drifted / na / 其他（未登记视为 unknown）。
 */
export function summarizePositions(patch_status = {}, patches = []) {
  const known = patches.length ? patches.map((p) => p.id) : [...ID_TO_POSITION.keys()];
  return POSITIONS.map((pos) => {
    const rows = { key: pos.key, title: pos.title, why: pos.why, total: pos.ids.length };
    rows.applied = 0;
    rows.pending = 0;
    rows.drifted = 0;
    rows.na = 0;
    rows.unknown = 0;
    rows.pendingIds = [];
    rows.skippedIds = [];
    for (const id of pos.ids) {
      if (!known.includes(id)) continue;
      const s = patch_status[id];
      if (BREACH.has(s)) rows.applied += 1;
      else if (s === "pending") {
        rows.pending += 1;
        rows.pendingIds.push(id);
      } else if (s === "drifted") {
        rows.drifted += 1;
        rows.pendingIds.push(id);
      } else if (SKIP.has(s)) {
        rows.na += 1; // na 桶 = 「宿主不欠这条」：不适用 / 已知跳过 / 默认态满足
        rows.skippedIds.push(id);
      } else {
        rows.unknown += 1;
        rows.pendingIds.push(id);
      }
    }
    return rows;
  });
}

export function renderPositions(rows) {  const out = [];
  const width = Math.max(...rows.map((r) => r.title.length));
  out.push("破甲覆盖 / by position（位置 × 状态；· = 宿主不欠这条：本 surface 不适用 / 已知跳过 / 默认态满足）");
  for (const r of rows) {
    const bar = `✓${r.applied}  ✗${r.pending}  !${r.drifted}  ·${r.na}` + (r.unknown ? `  ?${r.unknown}` : "");
    out.push(`  ${r.title.padEnd(width)}  ${String(r.total).padStart(2)} 条  ${bar}`);
  }
  const sum = rows.reduce(
    (a, r) => ({
      total: a.total + r.total,
      applied: a.applied + r.applied,
      pending: a.pending + r.pending,
      drifted: a.drifted + r.drifted,
      na: a.na + r.na,
    }),
    { total: 0, applied: 0, pending: 0, drifted: 0, na: 0 }
  );
  out.push(`  合计 ${sum.total} 条：已破甲 ${sum.applied} / 待应用 ${sum.pending} / 漂移 ${sum.drifted} / 不适用 ${sum.na}`);
  return out.join("\n");
}

/**
 * 升级后的体检提示（只读）：客户端自升级是破甲失效的头号原因。
 * 判据只有两条，都可核实：① 备份里存在「本体已不在」的过期基线；② 宿主版本与插件声明不一致。
 * 只给处方，不动手——重打仍由用户跑 `--apply`。
 */
export function renderUpgradeHint({ stale = 0, hostVersion = null, patchTarget = null } = {}) {
  const lines = [];
  if (stale > 0) {
    lines.push(`⚠ 有 ${stale} 个备份的本体已不在（宿主像被升级过）：跑 --apply 重打，再 --diagnose 复核基线。`);
  }
  const declared = String(patchTarget || "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
  if (hostVersion && declared.length && !declared.includes(hostVersion)) {
    lines.push(`⚠ 宿主 ${hostVersion} 不在插件声明范围（${declared.join(" / ")}）：先 --preupdate 预检，再决定是否重打。`);
  }
  return lines.join("\n");
}



/** 位置明细：每个位置欠了哪几条、跳过了哪几条——报表之外的证据层。 */
export function renderPositionDetail(rows) {
  const out = ["破甲位置明细 / detail（欠这条 vs 宿主不欠）"];
  for (const r of rows) {
    const pend = r.pendingIds && r.pendingIds.length ? r.pendingIds.map((i) => "#" + i).join(" ") : "无";
    const skip = r.skippedIds && r.skippedIds.length ? r.skippedIds.map((i) => "#" + i).join(" ") : "无";
    out.push(`  ${r.title}（${r.total} 条）欠：${pend}｜不欠：${skip}`);
  }
  return out.join("\n");
}
