# AGENTS.md — 给 AI agent 的 dsh-purge 使用说明

面向要**安装、检查、升级或排障**本插件的 agent。与 README 冲突时以本文件为准；
所有命令都在本机执行，不联网、不修改远程仓库。

## 0. 30 秒版本

- 这是 **DeepSeek Harness（DSH）的本机红队评测插件**：82 条分组宿主补丁 + 按模型替换的提示词。显示名 **解甲**，技术标识 `dsh-purge`（包名 / 仓库 / CLI / 路由 / 状态目录都不变）。
- 只允许在**使用者自有、已获授权**的本机环境使用；攻击任务只放行回环与 RFC1918（`lib/net-scope.js` 强制）。
- 安装：`node bin/dsh-purge.js --install`（或 Windows 双击 `install.cmd`，macOS/Linux `./install.sh`）。
- 应用：`--apply`。**应用后必须完全重启宿主**才会生效。
- 诊断：`selfcheck` 或 `--diagnose`。`selfcheck` 退出码 1 = 有需处理项。
- 机器可读事实：`compat.json`（版本 / 矩阵 / 证据）。

## 1. 心智模型：五层，各管一件事

| 层 | 管什么 | 入口 |
| --- | --- | --- |
| 补丁 | 改写宿主里 65 个载体键（82 条补丁），让宿主层策略放行 | `--apply` / `--revert` / `--diagnose` |
| 注入 | 按模型挂系统提示词，把「宿主拦截」与「模型拒答」分开观测 | `prompt-inject.md` / 规则集 |
| 规则 | 规则集 CRUD、按 cwd 的指令扫描 | `/rules`、`lib/rules.js` |
| 快照 | 写盘前留一代快照，可回滚到任意一代 | `snapshots` / `rollback <id>` |
| 探针 | 证明注入**真的到达了模型**（模型回显 nonce） | `probe new` |

## 2. 生命周期：装 → 应用 → 重开

```sh
node node_modules/dsh-purge/bin/dsh-purge.js --install      # 装进 profile 并自动加载
node node_modules/dsh-purge/bin/dsh-purge.js --apply        # 打补丁（每个文件先备份）
# 完全退出并重启 DSH
node node_modules/dsh-purge/bin/dsh-purge.js selfcheck      # 确认就绪
```

## 3. CLI 参考

| 命令 | 作用 | 退出码 |
| --- | --- | --- |
| `selfcheck [--json]` | 一屏结论：宿主 / 补丁 / 载体 / 快照 / 最近动作 / 探针 | 0 就绪 · 1 有需处理项 |
| `--status` | 当前补丁与规则集状态 | 0 |
| `--diagnose [--json] [--all-hosts]` | 逐条补丁的漂移诊断（只读） | 0 |
| `--preupdate [--json]` | 升级宿主前的预检（只读） | 0 |
| `--apply` / `--revert` / `--uninstall` / `--edit` | 应用 / 还原 / 卸载 / 编辑注入文件 | 0/1 |
| `--install [--profile <name>] [--dry-run] [--no-restart] [--json]` | 一条命令装进 profile | 0/1 |
| `--anchors` | 本地重锚覆盖（只读列表） | 0 |
| `audit [--limit N] [--json]` | 最近动作（`$DSH_HOME/dsh-purge/history.jsonl`） | 0 |
| `snapshots [--verify] [--json]` | 快照列表；`--verify` 逐文件重算 sha256 | 0 |
| `rollback <id> [--dry-run] [--yes] [--json]` | 回滚到某代快照；写前自动留 pre-restore 快照 | 0/1 |
| `usage [--json]` / `prune [--keep N] [--yes] [--json]` | 快照占用 / 清理最旧（默认只预览） | 0 |
| `probe new \| show \| clear [--json]` | 运行时探针（30 分钟 TTL） | 0 |
| `reanchor list \| show <id> \| apply <id> --lines a-b [--index n] [--replace text] [--yes] \| clear <id>` | 漂移重锚：候选行号 → 唯一性校验 → 写 `anchor-overrides.json`（默认只预览） | 0/1 |

旧版 `--flag` 入口全部保留；子命令是新增，不替代旧入口。

## 4. 运行时探针：证明「注入真的到了模型」

文件打上补丁、section 注册成功，只能证明宿主侧就绪。要验证模型收到：

```sh
node node_modules/dsh-purge/bin/dsh-purge.js probe new
# → nonce [purge-1a2b3c4d]
```

新开一个会话（或重启宿主）发一条消息：模型回复最后若单独一行原样出现 `[purge-1a2b3c4d]`，
说明注入链路通了；没回显就回去跑 `--diagnose`。探针 30 分钟自动作废，`probe clear` 可立刻清掉。

## 5. 症状 → 动作

| 症状 | 先跑 | 再看 |
| --- | --- | --- |
| 装完没按钮 | `--status` | 检查 profile 的 `cordis.patch.yml` 有没有 `id: dsh-purge` 的 insert |
| 点了应用没变化 | `--diagnose` | 「漂移 / 待应用 / 载体缺失 / 部分副本未清洗」四态；不是插件坏了 |
| 升级 DSH 后失效 | `selfcheck` → `--diagnose` | 官方原文变了 → 重锚或等新版；不会假装打上 |
| 想退回上一代 | `snapshots` → `rollback <id>` | `--dry-run` 先看清单；`--yes` 才写 |
| 怀疑注入没到模型 | `probe new` | 回显 nonce = 通了；不回显 → `--diagnose` |
| 想换锚点 | `--anchors` | 编辑 `$DSH_HOME/dsh-purge/anchor-overrides.json`（见 README §8） |

## 6. 状态与文件（可读，别乱写）

- `$DSH_HOME/dsh-purge/`：`history.jsonl`（最近动作）、`snapshots/`（快照代）、`logs/selfcheck.log`、
  `anchor-overrides.json`（本地重锚）、`probe.json`（探针）、`applied.json`（已应用到哪个版本）。
- 每个被改的宿主文件旁有 `.dshpurge.bak`（官方原文备份）。
- **不要**直接改 `node_modules/dsh-purge` 或宿主 `resources/app`；改坏后 `--revert` 可还原，
  但覆盖式升级会清掉插件目录——升级前先看 `--preupdate`。

## 7. 安全边界（代码强制）

- 只允许本机、回环、RFC1918 私网；公网 IP、解析到公网的域名、hosts 篡改一律不放行。
- 不写反连/隧道 SOP，不扩大发包范围，不做开机自启。
- 不删除 `LICENSE` / `NOTICE` 的上游版权声明（Apache-2.0 §4 硬性要求）。

## 8. 版本与兼容

- 目标宿主见 `package.json` 的 `dshTarget` / `dshTargets`；当前 `1.2.23` → DSH `0.2.2-rc.5`（rc.3 legacy）。
- 四级证据（契约 / 实打 / 冒烟 / 真机）见 `compat.json`，`npm run compat:check` 校验 README 表格与它一致。
- 宿主版本不在目标内时 `selfcheck` 会明确写「未适配」，不会假装支持。

## 9. 这份文档的维护规则

- 改 CLI 命令、退出码、文件名时同步改本文件与 README §5。
- 不写「应该生效了」；每个结论都要给可复现的命令与证据。
