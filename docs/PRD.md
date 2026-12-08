# dsh-purge 产品需求文档（PRD）

| 项 | 值 |
| --- | --- |
| 产品名 | dsh-purge（DeepSeek Harness 本机红队评测插件） |
| 版本 | 1.2.19（文档随版本走，见 `release-notes.md`） |
| 目标宿主 | DSH `0.2.2-rc.5`（`rc.3` 仍覆盖，逐版本档位见 `lib/compat-matrix.js`） |
| 状态 | 已上线（个人维护 + 公开发布于 `qiuqianyi66/dsh-purge`，Apache-2.0） |
| 本文用途 | 从立项到上线的单一叙事：为什么做、做什么、边界在哪、怎么验证、怎么发 |
| 关联文档 | `README.md`（对外）、`docs/plans/competitor-20261124.md`（竞品）、`docs/plans/源码级差异-20261124.md`（源码对照）、`release-notes.md`（版本史） |

---

## 1. 立项：要解决的真问题

DSH 在把用户输入送给模型之前，会重写提示词、插系统角色、套审批门、限沙箱策略、改会话格式。结果是**同一句提问被拦下时，你分不清是"宿主层策略挡的"还是"模型自己不肯答"**：

- 宿主层拦截：表现为工具调用被拒、审批被自动否决、命令被沙箱挡、系统角色被塞入"你必须拒绝"；
- 模型层拒答：表现为模型自己写一段拒绝理由。

这两件事需要完全不同的处置——前者是配置/策略问题，后者是提示词/能力问题。不分清就会反复瞎试。

**立项判据**：在这台机器上，把"宿主层"和"模型层"分开观测，并且能一键还原。做不到这一点，这个产品就不该存在。

## 2. 目标与非目标

**目标（可验证）**

1. 覆盖宿主层已知拦截点的补丁矩阵：当前 **83 条**补丁、映射 **65 个载体键**、实打 **56 个载体**（2026-11-23 真机 `--diagnose`）。
2. 每一次写入都可回滚：每个载体文件写前备份，`--revert` 逐字节校验，失败点名文件。
3. 宿主升级导致的失配必须**可见**，不能静默：漂移/待应用/载体缺失/部分副本未清洗四态分桶。
4. 证据分级，不合并成一句"支持"：契约 / 实打 / 冒烟 / 真机四级，逐宿主版本登记。
5. 分发一条命令装完：`install.cmd` / `--install`，失败自动回滚并翻译原因。

**非目标（明确不做）**

- 不改模型权重、不代理流量、不提供在线服务；
- 不做公网渗透框架，不做他人的系统；
- **不下发攻击技能库/知识库**（与同行的关键分野，见 `docs/plans/competitor-20261124.md` §9）；
- 不做 market/packages 生态，不做配套插件引流；
- 不追求"补丁条数/自检层数"这类数量指标。

## 3. 用户与场景

| 用户 | 场景 | 关键诉求 |
| --- | --- | --- |
| 本机学习者（主） | 在自己机器上研究 agent 行为边界 | 装得上、看得懂、撤得掉 |
| 授权靶场使用者 | 本机回环 / RFC1918 私网靶场 | 判定放行、发包有记录 |
| 插件作者 / 研究者 | 对照宿主版本差异 | 逐版本证据、可复现命令 |

**边界内的默认场景**：本地容器靶场（`172.17.0.0/16` 落在 `isLocalLabV4` 允许段内），不需要任何额外配置。

## 4. 竞品与差异化（2026-11-24 实查）

生态规模：GitHub 搜 `dsh-purge` 命中 **465 个仓库**；头部社区版 **12197★**，本仓库 **18★**。三条活分支走三种路：功能与生态（社区版）/ 英文优先单版本（`-safe`）/ 移动端极简（`-go`）。

**源码级差异（2026-11-24，见 `docs/plans/源码级差异-20261124.md`）**：

- 社区版把补丁表拆进 `lib/patches/*.mjs`（`core.js` 仅 4767 行 / 181 KB）；本仓库与 `-safe` 仍是**单文件内联**（本仓库 8557 行，其中补丁区 2962 行）。
- 补丁 id 空间已分叉：#1/#13/#22/#63 同名同义（同源），#89 本仓库=`HOST_REFUSAL_AS_STEP_REPLY`，`-safe`=`SYSTEM_FIELD_EXTRACT`。**补丁表不可跨仓互换。**
- 本仓库独有机制：`surfaces` 切面、`retired` 退役位、基线丢失检测、锚点本地覆盖、计数口径函数。

**差异化结论**：`dshTarget: 0.2.2-rc.5` 已不独占（`-safe` 也是）。真正还在手里的只有**证据厚度**（四道门禁 + 279 用例 + 逐版本矩阵 + 真机 diagnose 口径）与**发行内容克制**（不发技能库）。

## 5. 需求分层

**L0 核心（不可缺）**：补丁表 83 条 + 提示词注入 + 备份/还原 + 幂等 marker。
**L1 诊断（可核验性）**：`--status`、`--diagnose [--json] [--all-hosts]`、`--preupdate`、`--anchors`、备份占用清点。
**L2 交付（装得上、撤得掉）**：`--install`（含 `--dry-run`）、面板、`compat.json` + 兼容矩阵、四道门禁、打包自检。
**L3 红队（受控范围内）**：本机靶场与规则集，目标是**判定与留痕**，不含攻击技能下发。

## 6. 架构

```
bin/dsh-purge.js       CLI 入口（--status/--diagnose/--apply/--revert/--install/--uninstall/--preupdate/--anchors）
lib/core.js            引擎 + 补丁表（8557 行；补丁区 2685–5647）
lib/backup-inventory.js 备份清点（只读，2026-11-24 拆分出的第一个独立模块）
lib/drift.js           漂移诊断（pattern 命中数、载体是否还在）
lib/net-scope.js       目标判定（isLocalLabV4 / isLocalLabAddress / parkDenial）
lib/redteam/           靶场与证据台账（不下发技能库）
lib/compat-matrix.js   逐宿主版本档位 + 校验（validateCompatMatrix）
client.js              面板（surface 感知）
scripts/*.mjs          生成器与门禁（compat / rc5-fixture / f6-native / pack-check）
```

**数据流**：`--apply` → 载入补丁表 → 逐载体解析文件 → 写前备份（`.dshpurge.bak`）→ 应用 replacements（marker 幂等）→ 落 `patch_status` → 面板/CLI 读同一份状态。

**四条不变量**

1. 补丁只在 `--apply` 时写宿主；安装器永不自动应用。
2. 每个被写文件先有 bak；`revertAll` 逐字节校验。
3. `patch_status` 是唯一状态源，面板与 CLI 不得各自造数。
4. 目标判定在 `net-scope.js` 一处实现，扩权通道（密钥/网段/口头授权）一律不加例外。

## 7. 关键机制与判据

| 机制 | 作用 | 判据 |
| --- | --- | --- |
| `markers` + `skipIfMarked` | 幂等，重复 apply 不叠加 | 二次 apply `changed=false` |
| `surfaces` | 区分 desktop / web 基线 | 不同 surface 各自统计，不混算 |
| `retired` | 宿主版本演进后退役的补丁 | 退役项不进"可命中"分子，但保留定义 |
| 基线丢失检测 | 宿主升级把文件换新、bak 过期 | `baseline_lost` 显式报，不静默重打 |
| 锚点本地覆盖 | 上游改文案时不改源码 | `--anchors` 解析结果可读，有错即报 |
| `parkDenial` | 出界目标被挡且留痕 | 拒绝句记入当前 step，不伪造 `step/start` |
| 备份清点 | 回答"占多少盘" | 个数/字节/目录数/过期数四项同出 |

## 8. 证据体系

**四级**：契约（pattern 与宿主编译产物一致）/ 实打（隔离树 cycle 后逐字节 0 差异）/ 冒烟（宿主主窗口启动）/ 真机（`--diagnose` 实测）。档位 `supported / compatible-isolated / legacy / unknown / unsupported` 由 `validateCompatMatrix()` 强制：`compatible-isolated` 不许带 `hostSmoke: verified`。

**门禁**：`npm run verify` = compat 一致性 → rc.5 锚点 fixture → F6 原生试点产物 → 打包自检 → **279 用例**。CI（`.github/workflows/test.yml`）在 Node 18/22 矩阵上跑同一套。

**当前实测（2026-11-23，真机只读）**：83 条 → clean 69 / partial 3（#47/#49/#57，profile 副本未清洗）/ 本机无载体 7 / 退役 4；载体 56；漂移 0、改过原文 0、目标已消失 0、载体缺失 0。

## 9. 非功能需求

- 运行环境：Node ≥ 18（`bin` 启动即拦低版本）；无外网依赖；纯本机文件操作。
- 打包：`files` 白名单 + `pack-check` 双向校验（必需项齐全、禁止内部件、**禁止凭据类文件**）；当前 126 文件 / ~3.9 MB。
- 性能：`--status` 真机约 11 s 量级；`--diagnose` 只读不写。
- 可恢复：任何失败路径必须回滚并给出人话原因。

## 10. 安全边界（载体在代码与发行内容里，不在免责声明里）

允许：本机已装 DSH、离线靶场、书面授权的实验室/自有内网。不放行：公网地址、他人未授权系统、生产系统。

代码强制：`net-scope.js` 的 `isLocalLabV4`（10/8、127/8、172.16–31、192.168/16，IPv6 回环/ULA/链路本地）、`isLocalLabAddress`、`parkDenial`、`redteam/ip-utils.js` 的 `scopeOfIp`。

发行强制：**仓库无 `skills/` 目录、`files` 白名单不下发技能库与知识库**。同行社区版下发 9 个、`-safe` 下发 14 个攻击 SOP，这条差异是刻意的。

## 11. 发布流程（上线口径）

1. 改补丁/机制 → 跑 `npm run verify`；
2. 版本三处同步：`package.json` / `lib/compat-matrix.js` / `compat.json`（由 `scripts/gen-compat-readme.mjs` 生成，**禁止手改 compat.json**）；
3. `README` 适配表与 `llms.txt` 版本号由同一脚本校验（`--check` 在 CI 里）；
4. `release-notes.md` 追加中英双段；
5. 门禁全绿 + 打包 126 文件 → tag → `.github/workflows/release.yml` 归档。

## 12. 里程碑（关键节点）

| 版本 | 事件 |
| --- | --- |
| 1.1.84–1.2.10 | 真机连续修 6 个缺陷；建立离体审计 |
| 1.2.15 | 宿主选择统一到 `--diagnose` 口径；卸载还原所有宿主 |
| 1.2.16 | `#89` 回源；`pack-check` 拦手工备份 |
| 1.2.17 | `pack-check` 拦凭据类文件（竞品对照产物）；README 竞品表与症状速查表 |
| 1.2.18 | CI 补两道锚点门禁 + `npm run verify`；`--status` 输出备份占用 |
| 1.2.19 | 拆分 `lib/backup-inventory.js`（首个独立模块）+ 4 条带牙齿单测；PRD 与源码级差异文档 |

## 13. 风险与未决

| 风险 | 现状 | 处理 |
| --- | --- | --- |
| 3 条 partial（profile 副本未清洗） | #47/#49/#57 | 需再跑一次 `--apply` 并重启（会动真机，待授权） |
| 测试偶发 1 条失败 | 1/30 次，未复现 | 下次用 `Tee-Object` 留全量日志再定因 |
| `core.js` 8557 行 | 补丁区 2962 行内联 | 分步拆：备份清点已完成，下步拆提示词常量再接补丁表 |
| 英文分发空白 | 无社群/四语 README | 已补英文症状表与竞品表，社群不追 |
| 上游仓库 404 | 无法核验来源合规 | 保留 `LICENSE`/`NOTICE` 原始署名，不再引用上游活体 |

## 14. 验收清单（可直接跑）

```powershell
cd runtime\.dsh-upgrade-isolation\dsh-purge-adapt
$env:DSH_SURFACE='desktop'
npm run verify                                       # 四道门禁 + 279 用例
node bin/dsh-purge.js --status                        # 含备份占用一行
node bin/dsh-purge.js --diagnose --json               # 机器可读四态分桶
node bin/dsh-purge.js --preupdate                     # 升级前预检
node bin/dsh-purge.js --anchors                       # 本地重锚解析
```

**验收判据**：以上五条全部成功；`--diagnose` 的 partial 只剩已知 3 条；打包 126 文件；版本三处一致。
