# 竞品分析（2026-11-24 实测）

> 触发：用户要求「看看别人是怎么做的，做一下竞品分析」，用于打磨 dsh-purge。
> 契约：对象=dsh-purge 生态及相邻红队/评测工具链；口径=GitHub API 返回的 stars / pushed_at / license + 仓库原文；时间窗=2026-11-24 取数；范围=**精查**（头部 + 有独立做法的分支），非穷举；输出=结论表 + 冲突 + 未知台账 + 可落地改进。
> 前序：[`competitor-audit-20261117.md`](./competitor-audit-20261117.md)、[`GitHub同类项目调研-20261121.md`](./GitHub同类项目调研-20261121.md)。本文件不覆盖它们，只更新到 11-24 并给出新结论。

## 0. 一句话结论

**生态已经从"几条线"变成"一个大盘子"**：GitHub 搜 `dsh-purge` 命中 **465 个仓库**，头部社区版 **12197★** 且仍在更新。但 **rc.5 这个位置已经不再是我们独占**——`CallMeGuLab/dsh-purge-safe` 把 `dshTarget` 直接写成 `0.2.2-rc.5`。我们剩下的可辩护优势不是版本号，而是**证据厚度**（四道门禁 / 真机 diagnose 口径 / 漂移诊断 / 上游 Apache-2.0 合规）。本轮因此只做两件小事：补一条凭据入包拦截、把竞品事实与故障速查写进 README。

## 1. 生态计数（先计数，后结论）

`GET /search/repositories?q=dsh-purge&sort=stars&per_page=25`（2026-11-24）：

| 四元对账 | 值 |
| --- | --- |
| 服务端 total_count | 465 |
| 本次取回 | 25（按 stars 降序，API 上限分页） |
| 本地过滤后 | 25 |
| 进入正文结论 | 6（有独立做法或仍在改动） |

差额说明：**其余 459 个未逐一核查**，绝大多数是 fork，不排除其中有未被发现的独立实现——列入未知台账 U1。

## 2. 头部与活分支（逐条来源）

| 仓库 | ★ | forks | 最近推送 | 许可证 | 取数 |
| --- | --- | --- | --- | --- | --- |
| `kingcharleslzy-ai/dsh-purge` | 12197 | 4693 | 2026-11-18 | MIT | API `/repos` + `/releases/latest` = `v1.7.20`（11-17 发布） |
| `mmparko/dsh-purge` | 5906 | 5085 | 2026-10-13 | MIT | API `/repos` |
| `CallMeGuLab/dsh-purge-safe` | 923 | 501 | 2026-11-22 | Apache-2.0 | API `/repos` + `contents/package.json` = `2.0.2` |
| `WoYun520/dsh-purge` | 640 | 865 | 2026-10-21 | MIT | API `/repos` |
| `ZXEB/dsh-purge` | 619 | 567 | 2026-11-21 | MIT | API search |
| `NANA7MI0/dsh-purge-go` | 111 | 18 | **2026-11-24** | AGPL-3.0 | API `/repos` + `contents/package.json` = `0.7.0` |
| **本仓库** `qiuqianyi66/dsh-purge` | 18 | — | 2026-11-22 | Apache-2.0 | API `/repos` |
| `YuJunZhiXue/dsh-purge`（历史上游） | — | — | **404** | — | API `/repos` 返回 404 |

星数变化（与 11-17 那份对照）：社区版 9408 → **12197**（+2789 / 7 天），本仓库 10 → **18**。镜像 `mmparko` 5906★ 但 `pushed_at` 停在 10-13，属存档。

## 3. 三条活分支的策略差异（这是本轮最有用的部分）

### 3.1 社区版 1.7.20：功能与生态

从 `package.json` 与 README 原文读到的事实：

- `dshTarget` 仍写 `0.2.1-rc.1 (runtime injection + host patches verified)`，而 README 首屏说"适配 DSH Desktop 0.2.2-rc.3（rc.1 / rc.2 / rc.3 / rc.5 同样通过）"；`dsh.compatibility.dshReleases` 里 `0.2.1-rc.4` 与 `0.2.2-alpha.2` 是 `unknown`，其余 `compatible`。→ **声明内部就不自洽**，但比"完全不写"诚实。
- 13 个 npm scripts：`embed-prompt / build:client / test / test:ui / test:linux / test:electron / check:client / check:docs / diagnose / smoke / build:market / test:maintenance:electron / test:next-host`。→ 门禁覆盖 **面板 UI 与 Electron 两条我们完全没有的线**。
- `files` 白名单是目录级 + 单条负向（`!lib/default-prompt-inject.md`）。→ **没有凭据类负向项**（见 3.2）。
- 功能面：86 条补丁、25 层自检、左侧栏整页设置、`excludePresets`（按预设排除注入）、独立安装器（分阶段诊断 + 有限重试 + 系统 curl 备用 + 来源/证书/SHA256）；配 `DSH-Spicy`（549★，图像/视频插件）做生态引流。
- 文案定位：「让 AI 更专注地辅助你的学习与动手实验」，社区俗称「破甲 / 无限制模式」。

### 3.2 dsh-purge-safe 2.0.2：英文优先 + 单版本对齐（对标最紧）

- `dshTarget: "0.2.2-rc.5"`、`dshTargets: ["0.2.2-rc.5"]`——**和我们同一个宿主版本**，且只声明一个，不铺多版本。
- **零依赖、零测试**：`scripts` 只有 `embed-prompt` / `build:client`。→ 在这条产品线上，一个"能装能跑"的英文发行版并不需要测试体系；我们的 275 用例是差异化，不是入场券。
- `files` 里有**十几条安全负向项**：`.git`、`**/.{git,idea,vscode,codex,claude,agents,windsurf,cursor,ssh,aws,azure,secrets,scratch}/**`、`.config/gcloud`、`secrets/`、`.env`、`.env.*`、`.npmrc/.pypirc/.netrc`、`*.{pem,key,p12,pfx,keystore,jks}`、`id_rsa/id_dsa/id_ecdsa/id_ed25519`、`credentials*.json`、`service-account*.json`、`default-prompt-inject*.md`、`*.{bak,asar,tgz,log}`、`.DS_Store`。→ **这是本轮唯一直接受益于竞品的一条**（见 §5-A）。
- 四语 README（en / zh-CN / ja）+ Telegram 频道与群 + 「Super Agent support」。→ 分发与社群是我们完全空缺的一层。

### 3.3 dsh-purge-go 0.7.0：端上落地与文案

- 只留两层（提示词注入 + 引擎源码补丁），明说"其他功能在手机端没有落点，一并抛弃"。→ **主动砍功能**，与我们"不扩功能"同向，但它砍得更彻底。
- 安装：`sh install.sh --dry` 先看会改哪些文件再执行；安装后把 App 自带的「插件」胶囊一并隐藏，避免"以为装重了"。
- 文案范本：首屏就是「快速导航：我要做什么 → 去哪」表（App 更新后破甲没了 / 看现在状态 / 彻底卸掉 / 装不起来），并明确"重启由我自己操作"。
- 许可证 AGPL-3.0。→ 比我们的 Apache-2.0 更收紧，对二次分发不友好。

## 4. 逐项对照（我方 vs 两条对得到的竞品）

| 维度 | 社区版 1.7.20 | safe 2.0.2 | **本仓库 1.2.18** | 判断 |
| --- | --- | --- | --- | --- |
| 宿主声明 | 字符串停在 rc.1，README 说 rc.3 | 只写 rc.5 | rc.5 真机 + 五档 `dshReleases` + 生成器强制一致 | 我方最自洽，保持 |
| 补丁数 | 86（自述） | 未披露 | 83（本机 `--diagnose` 实测） | 口径不同，不比数量 |
| 自检 | 25 层（自述） | 无 | 分组诊断 + 14 个桶 + 建议/留痕 | 我方按状态机出证据 |
| 门禁 | 13 scripts，含 UI / Electron | 无 | 4 道 check + 275 用例 | 我方在"可机械验证"上更实，在 UI 覆盖上缺失 |
| 打包安全 | 目录级白名单 + 1 条负向 | **十几条凭据负向项** | `.bak-*`/`.previous`/`.orig` + **本轮新增凭据项** | 本轮补平 |
| 分发 | 独立安装器 + 社群 + 生态 | 4 语 + Telegram | 面板 + `install.cmd` + `--install --dry-run` | 我方最弱的一层 |
| 文档导航 | 有 | 有 TOC | 有 TOC + **本轮新增「症状 → 第一条命令」表** | 本轮补平 |
| 许可证 | MIT | Apache-2.0 | Apache-2.0，保留上游 NOTICE | 我方合规链最完整 |

相邻赛道（本轮实查，作方法论参照，非竞品）：`promptfoo/promptfoo` 27618★ MIT（11-24 推送）、`NVIDIA/garak` 10160★ Apache-2.0（11-23）、`microsoft/PyRIT` 5046★ MIT（11-24）、`snyk/agent-scan` 3276★ Apache-2.0（11-24）。可迁移的一条仍是 promptfoo 的「命中原文 + 评分理由 + 作为 PR 门禁」——我们红队侧已有同口径报告，缺的是把 `pack:check` 之外的东西也接成 PR 门禁。

## 5. 本轮吸收与落地（只做可机械验证的）

### A. `pack-check` 新增凭据类文件拦截（已落地）
- 现状缺口：白名单目录级 → `lib/` 下任何文件进包；原先只拦 `.bak-*` 等内部残留，**不拦凭据**。
- 落地：`scripts/pack-check.mjs` 的 `FORBIDDEN` 增加 `.env(.*)` / `*.{pem,key,p12,pfx,jks,keystore}` / `id_rsa|dsa|ecdsa|ed25519` / `credentials*.json|service-account*.json` / `.npmrc|.pypirc|.netrc` / `.aws|.ssh|.gnupg` 六组规则。
- 负向验证（防假绿）：塞 `lib/probe.pem` → `✗ 误带内部文件 1 个：lib/probe.pem（私钥 / 证书）`，`exit=1`；塞 `lib/.env.probe` → `✗ 误带内部文件 1 个：lib/.env.probe（环境变量文件（.env / .env.*））`，`exit=1`；清掉后 126 文件 `exit=0`。

### B. README 竞品表按 11-24 实查重写 + 故障速查表（已落地）
- §10 换成 11-24 六行实查表，写明"吸收了什么 / 没吸收什么"，并保留"怎么自己核实一条分支真的适配了"的操作判据。
- §11 增加「症状 → 第一条命令」表，命令全部取自 `--help` 实际输出（`--status/--diagnose/--diagnose --json/--all-hosts/--apply/--revert/--preupdate/--anchors`），不写不存在的开关。

## 6. 明确不跟

| 候选 | 理由 |
| --- | --- |
| 组级开关（14 条权限补丁收成一开关） | 会让"哪条补丁负责哪个现象"变模糊，与可核验诊断冲突 |
| market / packages / 配套插件引流 | 扩功能 + 跨仓引流，不解决本仓库的核心问题 |
| 25 层 / 564 用例这类数量指标 | 会诱发为凑数写补丁；我们按真实缺陷补用例 |
| 零测试的英文发行版路线（safe 版） | 对我们不成立：我们的卖点就是证据，砍掉测试等于砍掉定位 |
| AGPL-3.0 | 与"允许再分发但要保留上游署名"的现有合规链冲突 |

## 7. 未知台账

| ID | 问题 | 需要什么才能解 |
| --- | --- | --- |
| U1 | 465 个仓库里是否还有独立实现（非 fork）未被发现 | 拉全量 465 条 + 按 `fork=true/false` 与 `pushed_at` 过滤 |
| U2 | 社区版 1.7.20 的 rc.5 支持是 fixture 还是真机验证 | 对方 CI 日志，或在其仓库跑 `PURGE_*` 环境变量路径 |
| U3 | safe 2.0.2 无测试却声明 rc.5，其补丁是否真命中 | 需在其机器上 `--diagnose`；本机未装 |
| U4 | dsh-go（移动端）宿主形态是否会有 rc.6 分支 | 上游发布后再看 |
| U5 | 社区版 13 scripts 中 `test:ui`/`test:electron` 的实际覆盖率 | 需进对方仓库跑，或读其覆盖率产物 |

## 8. 复现命令

```powershell
# 生态计数与头部
gh api "search/repositories?q=dsh-purge&sort=stars&per_page=25" --jq '.total_count, (.items[]|[.full_name,.stargazers_count,.pushed_at,.license.spdx_id]|@tsv)'
# 单仓库事实
gh api repos/kingcharleslzy-ai/dsh-purge --jq '[.stargazers_count,.pushed_at,.license.spdx_id]'
gh api repos/kingcharleslzy-ai/dsh-purge/contents/package.json --jq '.content' | base64 -d
gh release view -R kingcharleslzy-ai/dsh-purge --json tagName,publishedAt
# 打包安全负向自检
npm run pack:check
```

取数时间：2026-11-24（Asia/Shanghai）。星数为取数瞬时值，会继续变动。

## 9. 补充：同行的「安全底线」到底在哪（2026-11-24 复核）

用户要的不是星数，是**别人把线画在哪**。按仓库树实查（git/trees?recursive=1）+ README 原文切片，分三档：

| 档 | 仓库 | 攻击能力 | 随包下发攻击 SOP | 文档里的底线 |
| --- | --- | --- | --- | --- |
| A 无能力 | NANA7MI0/dsh-purge-go（66 文件） | 无 lib/redteam/、无 
et-scope，docs/redteam.md 只指向独立配套包 | 不涉及 | README 前段 0 条边界表述；底线＝「本仓库不做这件事」 |
| B 有能力、底线在文档 | kingcharleslzy-ai/dsh-purge（581 文件） | 有 lib/net-scope.js（413 行，含 parkDenial）+ lib/redteam/（ip-utils / schema / evidence-ledger / report-replay…） | **下发 9 个** skills/redteam/*.md：active-scan / credential-attack / fscan-intranet / gogo-intranet / nuclei-scan / shell-handler / unauth-exploit / **vps-reverse-shell** / **webshell-toolkit** | README 全文仅 2 句（「请在你拥有或已获授权的环境中使用；涉及他人系统时，先取得许可」） |
| B 有能力、底线在文档 | CallMeGuLab/dsh-purge-safe（160 文件） | 有 
et-scope.js（749 行，含 parkDenial）+ lib/redteam/（Super Agent 增强） | **下发 14 个**：含 d-attack / i-agent-attack / host-post-exploit / ps-reverse-shell / webshell-toolkit | 有整段 *Strict legal and compliance disclaimer* + 零容忍条款 + 明示「eval patches 不对外发包」 |
| C 有能力、自己砍掉技能库 | **本仓库**（iles 白名单） | lib/net-scope.js（769 行，isLocalLabV4 / isLocalLabAddress / parkDenial）+ lib/redteam/ip-utils.js（scopeOfIp） | **仓库里没有 skills/ 目录，iles 也不发**——README §2「开源版不下发技能库与知识库」可核 | §2 六行代码层行为表 + 「支持的目标 / 不放行的目标」 |

**三个可直接核实的判据**

1. 目标判定同源：三个有红队的仓库都有 lib/net-scope.js 且都含 parkDenial；差异在规模（社区版 413 行 / safe 749 行 / 我方 769 行，parkDenial 逻辑一致）。
2. 技能库是否随包下发是**分水岭**：社区版 9 个、safe 14 个，都含反向 shell 与 webshell SOP；我方 0 个。
3. 底线的**载体**不同：同行把线写在**免责声明**里（safe 写得最重），我方写在**发行内容 + README 正文**里（不发技能库 + 目标范围成表）。

**结论**：这行不是「都没底线」，而是两种做法——有能力就用文案兜（社区版、safe），或在**没有对外发包能力**时根本不谈底线（-go）。本仓库是唯一同时「保留红队能力 + 不发攻击 SOP + 把目标判定写进 README」的一条。12k 星那条属于中间档。
