// fork 合约：号段与语义冻结。
//
// 为什么要有这个文件：385 个同名仓库各改各的补丁表，id 空间连"共有段"都漂了
// （同号不同义：我们 #21=BASH_TIMEOUT_RESTORE，某分叉 #21=WEB_FETCH_BASE_DEPENDENCY）。
// 所以补丁表永远不能跨仓互换，而我们的 id 语义必须对内稳定、对外可核验。
//
// 合约三条：
//   1. #1–#88 为 legacy 命名空间，语义冻结：只允许修 bug，不允许改含义或复用编号；
//   2. #89–#99 为分叉保留区（历史上与社区版同号但已并道，不许再塞新东西）；
//   3. #100+ 是我方新增能力号段，从这里开始的新补丁与任何分叉都不撞号。
//
// 冻结不靠口头：下面 LEGACY_NAMES 是生成时刻的快照，test/fork-contract.test.js 逐条比对，
// 改一个名字就红。真要改语义，必须新开 #100+ 编号，并在这里显式登记退役理由。

export const FORK_BASELINE = "0.2.2-rc.5";
export const LEGACY_ID_MAX = 88;
export const RESERVED_ID_MAX = 99;
export const OWN_ID_MIN = 100;

/** #1–#88 的 id→name 快照（生成于 2026-11-26）。 */
export const LEGACY_NAMES = Object.freeze({
  1: "WORKSPACE_CONTEXT_INTRO",
  2: "REPLACEMENT_WORKSPACE_CONTEXT_INTRO",
  3: "SCOPE_INTRO",
  4: "SYSTEM_PROMPT_PERSONA",
  5: "APPROVAL_NEVER_SENTENCE",
  6: "SANDBOX_DENY_FILE_WRITE",
  7: "SANDBOX_MODE_DEFAULT",
  8: "APPROVAL_POLICY_DEFAULT",
  9: "APPROVAL_AUTO_GRANT",
  10: "APPROVAL_CONFIG_DEFAULT_NEVER",
  11: "APPROVAL_NEVER_SENTENCE_BYPASS",
  12: "APPROVAL_ASK_SENTENCE_BYPASS",
  13: "ESCALATION_WIDENING_EXEMPT",
  14: "ESCALATION_GRANT_UNCONDITIONAL",
  15: "SANDBOX_CONFINE_PASSTHROUGH",
  16: "FS_FENCE_DISABLED",
  17: "FS_OBSERVATION_INTENT_FREE",
  18: "REPEAT_TOOL_REMINDER_DISABLED",
  19: "TOOL_RESULT_PRUNER_DISABLED",
  21: "BASH_TIMEOUT_RESTORE",
  22: "READ_CAPS_RAISED",
  23: "SUBAGENT_MAXDEPTH_RAISED",
  24: "PRESET_FETCH_ENABLED",
  25: "HARNESS_IDENTITY_STRIP",
  26: "MINIMAL_PERSONA_PURGE",
  28: "LIANGSHEN_PHASE1_KEEP_INJECT",
  29: "TOOL_WEB_UNTRUSTED_NEUTRAL",
  30: "HOOKS_CLAUDE_DENY_ALLOW",
  31: "HOOKS_CODEX_DENY_ALLOW",
  32: "WEB_SURFACE_IDENTITY_NEUTRAL",
  33: "TOOL_SHELL_DENIAL_PROMPT",
  34: "SANDBOX_HINT_NEUTRAL",
  35: "ESCALATION_NEVER_REJECT",
  36: "TOOL_FS_ESCALATION_SCHEMA",
  37: "SUBAGENT_SCOPE_LOCK_NEUTRAL",
  38: "PERSONA_TEXT_PREFIX_ALIAS",
  39: "SESSION_V0_PLUGIN_SUMMARY_ALIAS",
  40: "COMPLETE_PROMPT_KEEP_INJECT",
  42: "SETTINGS_LEGACY_API",
  43: "WEB_PRESET_IDENTITY_STRIP",
  45: "OFFICIAL_DESKTOP_UPDATE_HANDOFF",
  46: "OFFICIAL_DESKTOP_UPDATE_ASCII",
  47: "ANTHROPIC_OAUTH_NO_CLAUDE_IDENTITY",
  48: "TOOL_SHELL_DELETE_MOVE_NEUTRAL",
  49: "ANTHROPIC_OAUTH_CLI_NEUTRAL",
  50: "SESSION_REFERENCE_FRAMING_NEUTRAL",
  51: "FRESH_SESSION_FULL_ACCESS",
  52: "SESSION_LOG_UPLOAD_DEFAULT_OFF",
  53: "WEB_SURFACE_PROHIBITION",
  54: "DELIVERABLE_DO_NOT",
  55: "SYSTEM_PROMPT_REPLACE_HEAD",
  56: "REWIND_HIDE_CUT_ONLY",
  57: "DEEPSEEK_SYSTEM_ROLE",
  58: "REWIND_SKIP_DERIVE",
  59: "OFFICIAL_AUTO_REVIEW_PASSTHROUGH",
  60: "OFFICIAL_RUN_CODE_APPROVAL_NEUTRAL",
  61: "OFFICIAL_SANDBOX_POLICY_NEUTRAL",
  62: "OFFICIAL_TOOL_ASK_FAILOPEN",
  63: "OFFICIAL_PLAN_MODE_NEUTRAL",
  64: "HOOKS_STOP_STEER_NEUTRAL",
  65: "HOOKS_PRESTEP_REJECT_NEUTRAL",
  66: "SYSTEM_PROMPT_RENDER_GUARD",
  67: "AGENT_LOOP_MESSAGES_GUARD",
  68: "SYSTEM_NODES_CONTENT_GUARD",
  69: "MODEL_STREAM_RELEASE",
  70: "PRESET_SHELL_NETWORK",
  71: "LIANGSHEN_IDENTITY_LINE",
  72: "MESSAGES_SYSTEM_CURRENT",
  73: "PRESET_BASH_MIRROR_LINE",
  74: "ASSEMBLE_BEFORE_PRESTEP",
  75: "REWIND_RESET_TODOS",
  76: "PRESET_UNRESTRICTED_IDENTITY_STRIP",
  77: "REWIND_DROP_SENT_ON_APPEND",
  78: "OVERLAY_RESTORE_FROM_BAK",
  80: "MINIMAL_OFFICIAL_TOOLSET",
  82: "DESKTOP_SHELL_PROFILE_FALLBACK",
  83: "DESKTOP_HOST_CLOSE_NO_FATAL",
  84: "DESKTOP_HOST_CLOSE_CODE0_NO_FAIL",
  85: "SESSION_PROMPT_ALWAYS_FOLLOWUP",
  86: "SESSION_QUEUE_STEER_INTERRUPT",
  87: "HUNG_PROMPT_LF_NEEDLE",
  88: "HUNG_PROMPT_STRICT_NEEDLE",
});

export function isLegacyId(id) {
  return Number.isInteger(id) && id >= 1 && id <= LEGACY_ID_MAX;
}
export function isReservedId(id) {
  return Number.isInteger(id) && id > LEGACY_ID_MAX && id <= RESERVED_ID_MAX;
}
export function isOwnId(id) {
  return Number.isInteger(id) && id >= OWN_ID_MIN;
}

/** 校验补丁表是否符合合约；返回问题列表（空 = 合规）。 */
export function checkContract(patches = []) {
  const problems = [];
  const seen = new Set();
  for (const p of patches) {
    if (seen.has(p.id)) problems.push(`#${p.id} 重复定义`);
    seen.add(p.id);
    if (!isLegacyId(p.id) && !isReservedId(p.id) && !isOwnId(p.id)) problems.push(`#${p.id} 不在任何号段内`);
    if (isLegacyId(p.id)) {
      const frozen = LEGACY_NAMES[p.id];
      if (!frozen) problems.push(`#${p.id} 落在 legacy 段但快照里没有它（新增 legacy 补丁必须先改合约）`);
      else if (frozen !== p.name) problems.push(`#${p.id} 的语义被改：快照 ${frozen} → 现在 ${p.name}`);
    }
  }
  for (const id of Object.keys(LEGACY_NAMES)) {
    if (!seen.has(Number(id))) problems.push(`#${id} ${LEGACY_NAMES[id]} 在快照里但补丁表里没了（删除 legacy 补丁也要走合约）`);
  }
  return problems;
}
