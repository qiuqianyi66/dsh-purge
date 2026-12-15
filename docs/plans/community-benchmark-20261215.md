# dsh-purge 对照社区版打磨（2026-12-15）

- 参照：`kingcharleslzy-ai/dsh-purge` **1.8.1**（2026-12-15 拉取，commit b6756a1；MIT；`dshTarget 0.2.1-rc.1`）
- 我方：`qiuqianyi66/dsh-purge` **main 1.2.20**（Apache-2.0；`dshTarget 0.2.2-rc.5`）
- 口径：只采纳「可靠性 / 诊断可读性 / 文档 / 打包门禁」类改进；**不补攻击能力**（红线见 README §2）。

## 一、盘子对比（可核验）

| 面 | 社区 1.8.1 | 我们 1.2.20 | 判断 |
| --- | --- | --- | --- |
| 版本 | 1.8.1，`dshTarget 0.2.1-rc.1` | 1.2.20，`dshTarget 0.2.2-rc.5` | 目标宿主不同线，不追版本号 |
| 规模 | lib 134 文件 / test 143 / scripts 66 / docs 171 | lib 78 / test 46 / scripts 28 / docs 28 | 我们更小，正常 |
| 补丁 | 73 条 | **82 条**（65 载体键） | 我们覆盖更宽 |
| CLI | `purge-community` 子命令：selfcheck / status / host-status / diagnose / reanchor / probe / audit / boost / preset / retry / usage / prune / backup / rollback | `--status / --diagnose / --preupdate / --apply / --revert / --uninstall / --install / --anchors / --edit` | **子命令面缺**（本轮补） |
| 自检 | 25 层 selfcheck（`lib/selfcheck.js`），`--json` | `selfcheck-panel.js` 五桶归并 + advice；仅面板 HTTP `/dsh-purge/selfcheck` 有，**CLI 没有一屏结论** | **缺**（本轮补 `selfcheck`） |
| 运行时探针 | `probe`（nonce 回显证明注入到达模型） | 只有 `probe-catalog.js`（离体样本目录，不是运行时探针） | **缺**（本轮补 `probe`） |
| 快照/回滚 | `backup` / `rollback <id>` / `usage` / `prune` 走 CLI | `snapshot.js` / `snapshot-restore.js` / `history.js` 后端齐，**只有 HTTP 路由** | **缺**（本轮补 CLI） |
| 动作记录 | `audit --limit n` | `history.jsonl` 已有，面板能看，**CLI 没有** | **缺**（本轮补 `audit`） |
| 重锚 | `reanchor list/show/apply/clear`（含候选锚点自动切片 + 唯一性校验） | `--anchors` 只读 + 手编 `anchor-overrides.json` | 差写路径（下一轮） |
| 面板 | 左侧栏整页设置，分区折叠 | 红队演练台（资产/漏洞/攻击链/得分）+ 清洗页 | 形态不同，不重排 |
| 更新 | update-* 9 模块（镜像/代理/秘密/策略/状态） | update.js + diagnose/digest/verify | 够用，不搬 |
| 文档 | INSTALLATION / troubleshooting / compatibility / MAINTENANCE / AGENTS.md | README(zh/en) + compat.json + llms.txt + docs/plans | **缺 AGENTS.md**（本轮补）+ 版本号漂移（本轮修） |
| i18n | locale/ | 双语 README | 不追 |
| 市场/手机端 | market/、dsh-go 验收 | 无 | 不做 |

## 二、本轮落地（代码 + 文档）

### 1. 运行时探针 `probe`（P0：证明注入真的到达模型）

- 新模块 `lib/probe.js`：`createProbe / readProbe / clearProbe / probeText / probeMessage`。
  - `$DSH_HOME/dsh-purge/probe.json` 只写 `{nonce, at}`；**TTL 30 分钟**，过期读时自删。
- `lib/index.js` 的 `registerPromptSections` 加 `dsh-purge:probe` 段（`order = GLOBAL_PROMPT_ORDER + 5`）：
  没有探针时返回空串（零注入、零开销），有探针时挂一段「回显 nonce」的短指令。
- CLI：`dsh-purge probe new | show | clear [--json]`。
- 判定口径：模型回复里出现 `[purge-xxxxxxxx]` = 注入链路真的通；没出现 → 回去跑 `--diagnose`。

### 2. 一屏自检 `selfcheck`

`dsh-purge selfcheck [--json]`，六层各给证据：

```
宿主 / 补丁（状态标记口径） / 诊断（原文探测口径） / 快照 / 最近动作 / 探针
```

- 退出码：0 就绪；1 有需处理项（`action_needed > 0` 或找不到宿主 base）。
- 与 `--status` 同口径（含 `DSH_SURFACE` 桌面面纠偏 + `resetPathMemo`），并复用了
  `selfcheckPanel.buildPanelSelfcheck()` 的 `action_needed`，不另造一套判定。

### 3. CLI 子命令面补齐（后端本来就有，只差出口）

| 子命令 | 复用模块 |
| --- | --- |
| `audit [--limit N] [--json]` | `history.readHistory` |
| `snapshots [--verify] [--json]` | `snapshot.listSnapshots` / `snapshot-restore.inspectSnapshots` |
| `rollback <id> [--dry-run] [--yes] [--json]` | `snapshot-restore.restoreSnapshot` + 写前自动 `createSnapshot(reason:"pre-restore")` + `appendHistory` |
| `usage [--json]` / `prune [--keep N] [--yes] [--json]` | `snapshot.listSnapshots` / `snapshot.pruneSnapshots`（默认只预览，`--yes` 才删） |

旧版 `--flag` 入口全部保留；`--help` 同步。

### 4. 文档

- 新增 `AGENTS.md`（给 AI agent 的使用说明：心智模型 / 生命周期 / CLI 参考 + 退出码 / 探针 / 症状→动作 / 安全边界）。
- 修文档漂移：README / README.en / llms.txt 里仍写 `1.2.15`、`233 通过`、`★10` 等旧数；
  现统一到 `1.2.20` / 325 条测试（本机 324 通过，#63 读宿主基线，宿主升级后如实报红）/ ★25。
- README §5 CLI 块补上新子命令；README.en 的兼容表同步 1.2.20（该表不在 `compat:check` 覆盖内，属手工同步）。

## 三、明确不采纳

| 社区做法 | 不采纳的理由 |
| --- | --- |
| skills 技能库扩充、webshell / 反连 SOP、发包范围扩大 | **红线**：只做本机、回环、RFC1918；不补攻击能力 |
| 面板重排为左侧栏整页 | 我们 client.js 是红队演练台形态，重排成本高、收益低 |
| 25 层 selfcheck 层数对齐 | 我们是五桶归并（needs_action / retired / optional / no_carrier / clean），语义不同，硬凑层数只会骗自己 |
| 独立安装器（bootstrap-install.mjs 27KB） | 我们已有 `install.cmd` / `install.sh` + `--install --dry-run` |
| market/、locale/、dsh-go 手机端 | 优先级低，且与「破甲是否真生效」无关 |

## 四、下一轮候选（本轮没做）

1. `reanchor` 写路径：社区能按漂移候选自动切片、校验唯一性再落 `anchor-overrides.json`；我们仍要手编 JSON。
2. 更新器分阶段诊断（社区 update-* 9 模块）：镜像 / 代理 / 证据分级。
3. `--selfcheck` 之外的面板入口：把 probe 状态摆进面板（HTTP `/dsh-purge/probe`）。
4. CI 矩阵：社区跑多宿主版本真机；我们目前只有离体审计 + 单机冒烟。

## 五、本轮改动文件

- `lib/probe.js`（新）
- `lib/index.js`（import + `dsh-purge:probe` section）
- `bin/dsh-purge.js`（7 个子命令 + `--help`）
- `test/probe.test.js`（新）、`test/cli-subcommands.test.js`（新）
- `AGENTS.md`（新）
- `README.md` / `README.en.md` / `llms.txt`（版本号与测试数、CLI 块）

验证：`node --test` → 325 条 / 324 通过（唯一失败 #63 是宿主 0.3.0-rc.2 基线漂移，与本轮改动无关）；
`node scripts/gen-compat-readme.mjs --check` 通过；`node scripts/pack-check.mjs` 通过。
