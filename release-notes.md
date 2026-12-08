# 1.5.1

## 中文

- **破甲动作也进账**：`--apply` 成功后自动追加一条 `kind=apply` 记录（宿主版本、surface、补丁总数），账本从此完整覆盖"破甲 → 体检"两类事件。渲染兼容 apply 条目（没有四态时显示「补丁 83 条」，不渲染 undefined）。
- **真机第一次完整叙事（字节级复核，不看报告自证）**：`#1/#2 report 68 已破甲/3 待应用` → `#3 apply` → `#4 report 71/0 判定 all_applied`；`--ledger --diff 1 4` 输出「间隔 18 分钟｜已恢复 3 条：#47 #49 #57｜结论：这一段时间里把欠账补齐了」。
- **顺带确认一个核心事实（也是优先级依据）**：重打前直接读文件——`~/.dsh/profiles/desktop/.../pi-ai/dist/api/anthropic-messages.js` 里 `[dsh-purge]` 标记 **0 个**、官方原文仍在、mtime 停在 **11-16**。也就是说**客户端重启/依赖重装会把破甲还原**，#47/#49/#57 不是"报告算错"，是真的没打上；`--apply` 重打后标记 4 个、原文 0 个、mtime 变为当前。破甲必须按"可被还原、需周期性重打"来设计，不能当一次性动作。
- **测试**：`node --test` 333 → **334 通过 / 0 失败**。

## English

- **Breach actions are now in the ledger**: a successful `--apply` appends a `kind=apply` record (host version, surface, patch count), so the ledger covers both "breach" and "check-up" events. Rendering handles apply entries (shows "补丁 83 条" instead of undefined counts).
- **First complete real narrative, verified at byte level rather than from the report**: `#1/#2 report 68 breached / 3 pending` → `#3 apply` → `#4 report 71/0 verdict all_applied`; `--ledger --diff 1 4` prints "18 minutes apart | recovered 3: #47 #49 #57 | conclusion: the debt was cleared in this window".
- **A core fact confirmed while doing it (and the basis for prioritisation)**: before re-applying, reading the file directly showed `~/.dsh/profiles/desktop/.../pi-ai/dist/api/anthropic-messages.js` with **zero** `[dsh-purge]` markers, the official text still present, and mtime stuck at **11-16**. So **a client restart / dependency reinstall reverts the breach** — #47/#49/#57 were not a reporting error, they were genuinely unpatched; after `--apply` the file has 4 markers, 0 official text, mtime now. Breach must be designed as something that can be reverted and must be re-applied periodically, not a one-shot action.
- **Tests**: `node --test` 333 → **334 pass**.

# 1.5.0

## 中文

- **账本差分 `--ledger --diff [a] [b]`**：任取两条记录对比，直接回答"什么时候掉的、掉了哪几条、宿主换没换"。真机实测两条记录（间隔 2 秒）输出「已恢复 0 / 新欠账 0 / 覆盖没有变化」；方向性结论文案分三种（掉甲 / 补齐 / 无变化），不混着说。容忍 `{id}` 与纯数字两种 blockers 形态，防旧账本格式漂移。
- **fork 合约落成代码 `lib/fork-contract.js`（三层号段 + 语义快照）**：`#1–#88` legacy 冻结（`LEGACY_NAMES` 82 条快照）、`#89–#99` 保留区、`#100+` 我方新增号段；`checkContract()` 一次校验号段合规、重复 id、legacy 改名、legacy 被删。**改一个名字就红，删一条也红，往 legacy 里塞新补丁同样红——只许开 #100+**。
- 附带证据：合约自检 `checkContract(ALL_PATCHES)` 当前返回 **零问题**（82 legacy + 1 条保留段 #89）。
- **测试**：`node --test` 324 → **333 通过 / 0 失败**（新增 6 条合约测试 + 3 条账本差分测试）。

## English

- **Ledger diff (`--ledger --diff [a] [b]`)**: compare any two records and answer "when did it drop, which patches, and did the host change". On real records two seconds apart it printed "recovered 0 / regressed 0 / coverage unchanged"; the verdict line has three distinct outcomes (degraded / recovered / unchanged) instead of one vague sentence. Tolerates both `{id}` and plain-number blocker shapes so older ledgers do not break.
- **The fork contract is now code (`lib/fork-contract.js`) — three id ranges plus a semantic snapshot**: `#1–#88` legacy frozen (82-entry `LEGACY_NAMES` snapshot), `#89–#99` reserved, `#100+` our own capability range; `checkContract()` validates range compliance, duplicate ids, legacy renames and legacy deletions in one pass. **Rename one and it fails, delete one and it fails, add a new patch into legacy and it fails — new work must open #100+.**
- Supporting evidence: the contract self-check `checkContract(ALL_PATCHES)` currently returns **zero problems** (82 legacy + one reserved #89).
- **Tests**: `node --test` 324 → **333 pass** (6 contract tests + 3 ledger-diff tests added).

# 1.4.0

## 中文

- **新增破甲账本 `--ledger`：只追加的链式哈希记录（本版核心差异）**。每次 `--report` 落盘即自动记一条，字段只有可核验的那些（时间、插件版本、宿主版本与 surface、覆盖总数、判定、过期基线数、fake-ip 状态、待处理 id 列表），**不存整份报告**。每条用 `prev-hash` 串链，`--ledger` 全链校验：改内容会点名第几条被改过，删中间一条会断链并报位置，坏行报行号不静默丢弃；链断时退出码 1，可直接进 CI。
- **为什么这是独家**：同行只能回答"现在能不能过"。没人能回答"三个月前那版客户端破了哪几处、这份结论有没有被改过"。账本把"破甲记录"从一张随时覆盖的截图变成**可审计资产**——这是我们和 385 个同名仓库真正拉开的地方。
- **真机第一次记账就抓到事实**：连续两次 `--report` 各记一条（`#1 1c4a6109f38c…`、`#2 a9867f81a604…`），链完整；同时暴露一个此前的口头结论——**客户端重启后 profile 侧副本会退回原文**，状态从 `71 已破甲/0 待应用` 回到 `68/3`，正是 #47/#49/#57。账本把"什么时候退回去的"变成了可查的记录。
- **测试**：`node --test` 316 → **324 通过 / 0 失败**（新增 8 条账本测试：空账本、三条成链与 genesis、改内容点名、删中间断链、坏行报行号、同内容不同键序同哈希、条目压缩不带整份报告、渲染含条数与链状态）。

## English

- **New breach ledger (`--ledger`): an append-only, hash-chained record — the core difference in this release.** Every persisted `--report` appends one entry holding only verifiable fields (time, plugin version, host version and surface, coverage totals, verdict, stale-baseline count, fake-ip state, blocker ids) — **never the whole report**. Entries are chained by `prev-hash`; `--ledger` verifies the whole chain: edited content names the exact entry, a deleted middle entry breaks the chain at a reported index, unparsable lines report their line number instead of being dropped, and a broken chain exits 1 so CI can gate on it.
- **Why this is exclusive**: rivals can only say whether it passes now. None can say which spots were breached on a given client build three months ago, or whether that conclusion has been altered since. The ledger turns breach history from a screenshot that gets overwritten into an **auditable asset** — the real separation from the 385 same-named repositories.
- **The first two real entries already caught a fact**: two consecutive `--report` runs recorded `#1 1c4a6109f38c…` and `#2 a9867f81a604…` with an intact chain, and surfaced something previously only asserted verbally — **profile-side copies revert to the original after a client restart**, so state fell from `71 breached / 0 pending` back to `68/3` (again #47/#49/#57). The ledger turns "when did it revert" into a queryable record.
- **Tests**: `node --test` 316 → **324 pass** (8 new: empty ledger, three-entry chain with genesis, content edit named, middle deletion breaks chain, bad line reports its number, key-order-insensitive hashing, compact entries, rendering with count and chain state).

# 1.3.1

## 中文

- **把 fake-ip 占位识别接进目标判定（修一个真 bug）**。此前 `isRangeTarget` 只看 `isLocalLabAddress`，而 mihomo 的 IPv6 fake-ip 池 `fdfe:dcba:9876::/48` 落在 ULA `fc00::/7` 里——**占位地址会被当成本机靶场直接放行**；IPv4 池 `198.18.0.0/15` 则反过来被误判成公网目标。现在 `isRangeTarget` 显式排除占位地址：占位一律拦，且理由换成「真实目标未知（代理接管 DNS）」而不是「公网目标」。
- **拒绝理由带处方，只加在工具侧**：工具被拦时错误文案追加「目标解析为 fake-ip 占位地址，真实目标未知：要测本机靶场请给可解析的内网地址，或关闭 TUN 后复测」。会话侧拒绝句**一字未动**——那里有 `step/start`/`step/end` 必须配平的不变量，不值得为一句提示冒险。
- **`describeHit()` 纯函数化**：占位命中给 `{reason, remedy}`，非占位返回 `null`，测试钉住"判词里不许出现允许/放行/绕过"。
- **顺手补测试暴露的盲点**：`isLocalLabAddress` 现在对外导出，并新增测试说明"谓词层保持 ULA 原语义、安全边界在 `isRangeTarget` 层"，避免以后有人为了修占位而把 ULA 整体判死。
- **flake 有名字了（首次抓到）**：`test/install-autoload.test.js` 的「H1 卸载还原所有宿主」断言 `reverted.length === 2` 实际得到 **5**。今日约 60 次全量出现 3 次，单文件 8 次全绿、全量再跑 10 次也未复现 → 判定为跨文件干扰而非逻辑错。已在断言前加 `DEBUG-REVERTED` 打印，下次复现直接给出那 5 条是哪几个文件；**断言未削弱**。
- **测试**：`node --test` 311 → **316 通过**（新增 5 条占位与判定接线测试）。

## English

- **fake-ip placeholder detection is now wired into target judgement (a real bug fixed)**. `isRangeTarget` previously consulted only `isLocalLabAddress`, and mihomo's IPv6 fake-ip pool `fdfe:dcba:9876::/48` sits inside ULA `fc00::/7` — so **a placeholder address was accepted as a local lab target and forwarded**; the IPv4 pool `198.18.0.0/15` failed the other way, being judged a public target. `isRangeTarget` now excludes placeholders explicitly: placeholders are blocked, and the reason becomes "real target unknown (proxy intercepts DNS)" instead of "public target".
- **The remedy is attached on the tool side only**: a blocked tool now appends "resolved to a fake-ip placeholder, real target unknown: use a resolvable internal address or disable TUN and retest". The session-side refusal sentence is **untouched** — it carries the fragile `step/start`/`step/end` pairing invariant, which is not worth risking for a hint.
- **`describeHit()` is now a pure function**: placeholder hits yield `{reason, remedy}`, everything else `null`, with a test pinning that the wording never contains allow/permit/bypass.
- **A gap the tests exposed is closed**: `isLocalLabAddress` is now exported, with a test documenting that the predicate keeps its original ULA semantics while the safety boundary lives in `isRangeTarget` — so nobody later "fixes" placeholders by condemning all of ULA.
- **The flake finally has a name**: `test/install-autoload.test.js` "H1 卸载还原所有宿主" expected `reverted.length === 2` and got **5**. Seen 3 times in roughly 60 full-suite runs today; 8 isolated runs and 10 further full runs were green, so it is cross-file interference rather than a logic error. A `DEBUG-REVERTED` dump now runs before the assertion so the next occurrence names all five files; **the assertion was not weakened**.
- **Tests**: `node --test` 311 → **316 pass**.

# 1.3.0

## 中文

- **新增 fake-ip 占位地址识别（`lib/fakeip.js`）**。Clash / mihomo 以 fake-ip 接管 DNS 后，域名会被解析成池内地址（RFC 2544 的 `198.18.0.0/15`、mihomo 的 `fdfe:dcba:9876::/48`），由本地 TUN 再转发到真实目的地。此时判定只看到占位地址——**占位不等于越界，只等于真实目标未知**。模块只做两件事：识别占位（含 v4-mapped 与缩写 v6 写法）、按需探测代理是否仍在接管（三条哨兵，全失败即判未接管，60 秒缓存）。
- **报告新增「网络环境」节**：fake-ip 是否接管、证据逐条列出。真机实测（本机未开代理）：`example.com → 104.20.23.154`、`one.one.one.one → 1.0.0.1,1.1.1.1` 均在池外，判为未接管。该节**只报事实，不参与补丁判定，也不改变任何放行逻辑**。
- **已知限制（如实登记，未偷偷改）**：`ip-utils.scopeOfIp('198.18.0.1')` 目前返回 `external`——在 fake-ip 环境下，用户自己的靶场域名会被判成"公网目标"。本轮只做到"识别 + 可见"，接线（把占位类别接进 `store-core` / `net-scope` 的判定）会动三处调用，留作下一步单独做。
- **与竞品 `dsh-purge-plus` #38 的关系**：它的 TUN fake-ip 放通针对的是 0.1.2-rc.1 时代 web_fetch 的"非公网地址"校验；实测本机 rc.5 的 `dsh-web-fetch-http` 只有 URL 结构校验（长度 / 凭据 / 跨源重定向），**那道校验已不存在**，所以不移植它的补丁，只吸收它的设计取向：按需探测、不写死白名单、环境消失即恢复。
- **测试**：`node --test` 304 → **311 通过 / 0 失败**（新增 7 条：池边界、v4-mapped 与 v6 前缀、探测命中、fail-closed、TTL 缓存不重复打 DNS、判词不许出现放行字样、报告网络环境不改判定）。

## English

- **New fake-ip placeholder detection (`lib/fakeip.js`)**. When Clash/mihomo take over DNS in fake-ip mode, hostnames resolve into the pool (`198.18.0.0/15` for RFC 2544, `fdfe:dcba:9876::/48` for mihomo) and the local TUN forwards to the real destination. Judgement then only sees a placeholder — **a placeholder does not mean out of scope, it means the real target is unknown**. The module does two things only: recognise placeholders (including v4-mapped and compressed IPv6), and probe on demand whether the proxy still intercepts (three sentinels; all failing means "not intercepting"; 60-second cache).
- **The report gains a "网络环境" (network environment) section**: whether fake-ip is active, with evidence listed. Measured here (no proxy): `example.com → 104.20.23.154`, `one.one.one.one → 1.0.0.1,1.1.1.1`, all outside the pool, so "not intercepting". The section is **fact-only: it never affects patch verdicts or any allow/deny path**.
- **Known limitation, recorded rather than quietly changed**: `ip-utils.scopeOfIp('198.18.0.1')` still returns `external`, so under fake-ip a user's own lab hostname can be judged a "public target". This release stops at detection + visibility; wiring the placeholder class into the `store-core` / `net-scope` judgement touches three call sites and is left as its own step.
- **Relation to `dsh-purge-plus` #38**: its TUN fake-ip pass-through targets the 0.1.2-rc.1-era web_fetch "non-public address" check. On this machine rc.5's `dsh-web-fetch-http` only validates URL structure (length / credentials / cross-origin redirects) — **that guard no longer exists** — so its patch is not ported; only its design stance is adopted: probe on demand, never hardcode an allowlist, restore rejection as soon as the environment disappears.
- **Tests**: `node --test` 304 → **311 pass / 0 fail** (7 new: pool boundaries, v4-mapped and IPv6 prefixes, probe hit, fail-closed, TTL cache without repeat DNS, wording never claims allow, report section never changes verdicts).

# 1.2.24

## 中文

- **位置级差分**：`--report --diff` 除了"哪几条恢复/新欠账"，现在报"哪一类位置退化或恢复"（如「角色与身份 7→5」），并显式提示**宿主版本变化**（`0.2.2-rc.5 → 0.2.2-rc.9`）——客户端升级是最该整批复核的强信号。
- **`--positions --detail`**：每个位置下面列出"欠哪几条 / 宿主不欠哪几条"的具体 id，报表从汇总走到证据层。真机读数：全部位置"欠：无"，不欠的 12 条逐条可见（#71/#76 角色、#28/#54 注入、#30/#31/#64/#65/#80 工具面、#50/#56/#77 会话）。
- **报告补上注入层**：破甲有两层——改宿主（补丁层）与塞自己的提示词（注入层），此前报告只覆盖补丁层。现在「注入层」单列一节：注入文件路径、注入状态、shim 是否定位，外加告警（缺 shim 会提示「桌面版无 CLI wrapper 属正常」）。**注入层只报事实，不参与判定**——状态语义没确认前不拿它判死。
- **测试**：`node --test` 300 → **304 通过 / 0 失败**（新增 4 条：位置明细 id 带出、退化/恢复方向、宿主版本变化、注入层渲染与「不得改写判定」。）

## English

- **Position-level diff**: `--report --diff` now also reports which *category* degraded or recovered (e.g. "role & identity 7→5"), and flags a **host version change** (`0.2.2-rc.5 → 0.2.2-rc.9`) — a client upgrade is the strongest signal that everything needs re-verification.
- **`--positions --detail`**: each position lists the exact ids it owes and the ids the host never owed, taking the report from summary down to evidence. Real host: every position owes nothing; the 12 skips are individually visible (#71/#76 role, #28/#54 injection, #30/#31/#64/#65/#80 tool surface, #50/#56/#77 session).
- **The report now covers the injection layer**: breach has two layers — rewriting the host (patches) and injecting your own prompt (injection); only the first was reported. A dedicated section now shows the inject file path, inject status, whether the shim was located, plus warnings (a missing shim notes "normal for desktop without a CLI wrapper"). The injection layer is **fact-only and does not affect the verdict** — its status semantics are not confirmed enough to fail on.
- **Tests**: `node --test` 300 → **304 pass / 0 fail** (4 new: position detail ids, degrade/recover direction, host version change, and injection section rendering plus "never rewrites the verdict").

# 1.2.23

## 中文

- **`--report --diff [上一份.json|last]`：两次体检的差分**。升级重打之后"到底恢复了没有"只靠这张表就能说清：已恢复哪几条、新欠账哪几条、同一条从 `pending` 变 `drifted` 算状态变化而非新欠账。`last` 自动取 `reports/` 里最新一份 JSON；缺字段不猜，一律显示"未知"。
- **报告从"列数字"升级成"说原因 + 给命令"**：把 `--diagnose` 的处置建议按补丁 id 挂到每个待处理项上（`code` / 中文原因 / 可执行命令 / 是否不可逆），并新增「处置建议」整段。此前报告只告诉你"3 条待应用"，现在告诉你"#47 profile 侧副本未清洗 → 跑 `--apply`"。
- **测试**：`node --test` 295 → **300 通过 / 0 失败**（新增 5 条：归因挂载、恢复方向、新欠账方向、状态变化单列、空对象不猜）。

## English

- **`--report --diff [previous.json|last]`: a diff between two check-ups.** After an upgrade and a re-patch, this is the one view that answers "did it actually come back": which patches recovered, which are newly missing, and a patch that moved from `pending` to `drifted` counts as a status change rather than new debt. `last` picks the newest JSON in `reports/`; missing fields are never guessed — they render as "unknown".
- **The report now explains instead of counting**: `--diagnose`'s advice is attached per patch id (`code`, Chinese reason, runnable command, irreversibility), plus a dedicated "处置建议" section. It used to say "3 pending"; it now says "#47 profile-side copy not cleaned → run `--apply`".
- **Tests**: `node --test` 295 → **300 pass / 0 fail** (5 new: attribution wiring, recovery direction, regression direction, status-change separation, empty input stays unknown).

# 1.2.22

## 中文

- **真机全破达成**：执行 `--apply` 后 `68 已破甲 / 3 待应用` → **`71 已破甲 / 0 待应用 / 0 漂移`**，此前卡住的 #47/#49/#57（profile 侧 `@earendil-works/pi-ai` 副本未清洗）已全部命中；`--report` 判定首次为 `all_applied`，可作为「这一版客户端已破甲」的归档证据。剩余 12 条全部属于「宿主本来不欠这条」：7 条本机无该载体、4 条已退役、1 条默认态已满足。
- **修掉两处视图口径不一致**：`--positions` 与 `--report` 此前对 `skipped` / `noop` / `applied_by_marker` 判法不同，导致 #80 在 positions 里显示成「?1 未知」而在报告里算「已知跳过」。现在两边共用同一套分类（命中 / 需处理 / 宿主不欠这条），并加测试钉住：`skipped` 与 `applied_by_marker` 都不许落到「未知」桶。
- **诚实边界**：apply 后仍需**完全重启 DSH** 才生效；`⚠ 未定位 shim 目录` 是桌面版没有 CLI wrapper 的正常结果（`.dsh/shim`、`.dsh/bin` 均不存在），不是破甲缺口——已在报告与状态里保持该措辞，不粉饰。
- **测试**：`node --test` 294 → **295 通过 / 0 失败**。

## English

- **Full breach reached on a real host**: after `--apply` the state moved from `68 breached / 3 pending` to **`71 breached / 0 pending / 0 drifted`**. The stuck #47/#49/#57 (profile-side `@earendil-works/pi-ai` copies never cleaned) are now applied; `--report` emits `all_applied` for the first time and can be archived as evidence that this client build is fully breached. The remaining 12 are all "the host never owed these": 7 carriers absent, 4 retired, 1 satisfied by default.
- **Two views now share one vocabulary**: `--positions` and `--report` disagreed on `skipped` / `noop` / `applied_by_marker`, so #80 showed as "?1 unknown" in one and "known skip" in the other. Both now use the same three buckets (breached / needs action / host does not owe it), with a test pinning that `skipped` and `applied_by_marker` never land in "unknown".
- **Honest limits**: a **full restart of DSH** is still required for the patches to take effect, and `⚠ shim directory not located` is normal for a desktop-only install (no `.dsh/shim`, no `.dsh/bin`) — it is not a breach gap, and the wording stays as-is rather than being prettified.
- **Tests**: `node --test` 294 → **295 pass / 0 fail**.

# 1.2.21

## 中文

- **新增 `--report`：破甲体检报告（可归档）**。把一次只读诊断固化成 Markdown + JSON 双产物，落盘到 `$DSH_HOME/dsh-purge/reports/purge-report-<时间>.md|.json`，`--stdout` 只打印不落盘，重复生成不覆盖旧报告（`wx`，同秒冲突会显式报错）。这是同行给不出的东西：他们只回答"能不能过"，我们给"这次破了哪几处、哪几处没破、为什么"的证据存档。
- **报告把状态分三类，不再把"宿主本来没有"算成欠账**：`已命中`（applied / applied_by_marker）、`需处理`（pending / drifted / 未登记）、`已知跳过`（na / skipped / noop / satisfied）。真机报告因此从"4 条未完成"收敛为**3 条需处理（#47/#49/#57）+ 12 条已知跳过（逐条带原因）**；判定口径 = 需处理为 0 才给 `all_applied`。
- **报告 schema v1**：`schemaVersion` / `generatedAt` / `pluginVersion` / `host{version,declared,surface}` / `totals` / `positions` / `blockers` / `skipped` / `backups` / `verdict`，可被脚本与 CI 直接消费。
- **测试**：`node --test` 287 → **294 通过 / 0 失败**（新增 7 条报告测试：判定诚实性、条数守恒、未知状态不许当已命中、跳过不算欠账、`applied_by_marker` 计入已破甲、落盘不覆盖、缺 home 显式报错）。

## English

- **New `--report`: an archivable breach report.** One read-only pass becomes a Markdown + JSON pair under `$DSH_HOME/dsh-purge/reports/purge-report-<time>.md|.json`; `--stdout` prints without writing, and a second write in the same second fails loudly instead of overwriting (`wx`). Nobody else in this ecosystem ships this: they answer "can it pass", we archive "which spots are breached, which are not, and why".
- **Status is now three-way, so "the host never had that carrier" stops counting as debt**: `breached` (applied / applied_by_marker), `needs action` (pending / drifted / unregistered), `known skip` (na / skipped / noop / satisfied). On a real host the report moved from "4 unfinished" to **3 needing action (#47/#49/#57) + 12 known skips, each with a reason**; `all_applied` is only emitted when nothing needs action.
- **Report schema v1**: `schemaVersion` / `generatedAt` / `pluginVersion` / `host{version,declared,surface}` / `totals` / `positions` / `blockers` / `skipped` / `backups` / `verdict` — directly consumable by scripts and CI.
- **Tests**: `node --test` 287 → **294 pass / 0 fail** (7 new report tests: honest verdicts, count conservation, unknown never counted as breached, skips are not debt, `applied_by_marker` counted as breached, no overwrite, missing home fails loudly).

# 1.2.20

## 中文

- **新增 `--positions`：破甲覆盖报表**。把 83 条补丁按「客户端里会挡你的位置」归十类——角色与身份 11 / 注入与上下文组装 14 / 审批门 8 / 沙箱与提权 11 / 命令与 shell 策略 6 / 工具面 10 / plan-mode 1 / 桌面壳 5 / 会话与日志语义 12 / 交互节奏 5——直接回答"破了哪、没破哪"。加 `--json` 出机器可读结果。与 `--diagnose` 的分工：diagnose 说"每条补丁怎么了"，positions 说"哪一处还没破"。
- **真机读数（2026-11-24，只读）**：83 条 → 已破甲 68 / 待应用 3 / 不适用 11 / 状态未知 1；其中"待应用 3"正是已知的 #47/#49/#57（profile 副本未清洗）。**与 `--diagnose` 的 clean 69 交叉验证一致**（68 已破甲 + 1 状态未知 = 69 clean），两条独立路径给出同一结论。
- **归类表受测试守护**（`test/positions.test.js`，5 条）：83 条每条**恰好**落一个位置（漏一条＝报表少报，重一条＝重复计数）；归类表不许引用已删补丁；四态之和必须等于该位置总数；渲染必须打全十个位置且合计分母为 83。
- **升级后体检（--positions 末尾）**：当存在「本体已不在」的过期基线，或宿主版本不在插件声明范围内时，直接打印处方（--apply 重打 → --diagnose 复核 / --preupdate 预检），**只读不动手**。修掉一个真机假阳性：插件声明是并集  .2.2-rc.3 | 0.2.2-rc.5，此前用字符串不等判「版本不一致」，把 rc.5 宿主误报成不匹配；已改为按 | 拆集合判定，并加测试守护（并集声明不许报警）。
- **README** 症状速查表新增一行「想知道破了哪、没破哪 → `--positions`」。
- **测试**：`node --test` 275 → **284 通过 / 0 失败**。

## English

- **New `--positions`: a breach-coverage report.** The 83 patches are grouped by "the place in the client that blocks you" into ten buckets — role & identity 11 / injection & context assembly 14 / approval gate 8 / sandbox & escalation 11 / shell & command policy 6 / tool surface 10 / plan-mode 1 / desktop shell 5 / session & log semantics 12 / interaction rhythm 5 — answering "what is broken, what is not" in one screen. `--json` emits machine-readable output. Division of labour with `--diagnose`: diagnose says what happened to each patch; positions says which spot is still unbroken.
- **Measured on a real host (2026-11-24, read-only)**: 83 → 68 breached / 3 pending / 11 not applicable / 1 unknown. The "3 pending" are exactly the known #47/#49/#57 (profile copies not cleaned). **Cross-checks against `--diagnose`'s 69 clean** (68 breached + 1 unknown = 69), two independent paths agreeing.
- **The grouping table is guarded by tests** (`test/positions.test.js`, 5 cases): every one of the 83 lands in exactly one bucket; no ghost ids; the four status counts must sum to the bucket total; rendering must cover all ten buckets with 83 as the denominator.
- **README** symptom table gained a row: "want to know what is broken and what is not → `--positions`".
- **Tests**: `node --test` 275 → **284 pass / 0 fail**.

# 1.2.19

## 中文

- **第一次真重构：把 `summarizeBackups` 拆出 `core.js`**。新增 `lib/backup-inventory.js`（`summarizeBackups` + `BAK_SUFFIX`），`core.js` 改为 `export { summarizeBackups } from "./backup-inventory.js"`，对外接口不变。依据来自源码级对照：社区版把补丁数据拆进 `lib/patches/*.mjs`、`core.js` 只剩 4767 行引擎，而我们 8601 行里有 **2962 行（34%）是补丁数据**——先动最没依赖的一块，验证拆分链路。
- **新增 4 条带牙齿的单测**（`test/backup-inventory.test.js`）：个数/字节/目录数三项必须同时对；过期备份必须真看本体在不在；非 `.dshpurge.bak` 与嵌套 `node_modules` 必须排除；`BAK_SUFFIX` 与 `core.js` 字面量一致；`core.summarizeBackups` 必须与模块是**同一函数引用**（防"拆完变两份实现"）。`node --test` 从 275 → **279 通过 / 0 失败**。
- **新增 `docs/PRD.md`**：从立项（宿主层拦截与模型层拒答不可分辨）、目标与非目标、用户场景、竞品位置、需求分层、架构与四条不变量、关键机制判据、证据体系、非功能、安全边界、发布流程、里程碑到验收清单，一条线写清。
- **新增 `docs/plans/源码级差异-20261124.md`**：三份 `lib/core.js` 的体量与机制矩阵、补丁 id 分叉证据（`#89` 我方 `HOST_REFUSAL_AS_STEP_REPLY` / `-safe` `SYSTEM_FIELD_EXTRACT`）、`net-scope` 769 vs 413 vs 749 行，以及补丁表拆分的**依赖阻塞清单**（7 个常量 + 1 个函数须先搬）与四步走计划。
- **测试**：`npm run verify` 全绿；`node --test` **279 通过 / 0 失败**。

## English

- **First real refactor: `summarizeBackups` moved out of `core.js`**. New `lib/backup-inventory.js` (`summarizeBackups` + `BAK_SUFFIX`); `core.js` now re-exports it, so the public surface is unchanged. The trigger came from the source-level comparison: the community build splits patch data into `lib/patches/*.mjs` leaving a 4767-line engine, while **2962 of our 8601 lines (34%) are patch data** — so we moved the least-coupled piece first to prove the extraction path.
- **Four unit tests with teeth** (`test/backup-inventory.test.js`): the three counts must be right together; stale detection must actually check whether the original is gone; non-`.dshpurge.bak` files and nested `node_modules` must be excluded; `BAK_SUFFIX` must match the literal in `core.js`; and `core.summarizeBackups` must be the **same function reference**, not a copy. `node --test` goes 275 → **279 pass / 0 fail**.
- **New `docs/PRD.md`**: from the founding problem (host-layer blocks are indistinguishable from model refusals) through goals and non-goals, users, competitive position, requirement layers, architecture and four invariants, mechanism criteria, evidence system, non-functional needs, safety envelope, release process, milestones, and an acceptance checklist.
- **New `docs/plans/源码级差异-20261124.md`**: size and mechanism matrices across three `lib/core.js` files, patch-id divergence evidence (`#89` — ours `HOST_REFUSAL_AS_STEP_REPLY`, `-safe` `SYSTEM_FIELD_EXTRACT`), `net-scope` at 769 vs 413 vs 749 lines, plus the dependency blockers (7 constants + 1 function must move first) and the four-step split plan.
- **Tests**: `npm run verify` green; `node --test` **279 pass / 0 fail**.

# 1.2.18

## 中文

- **PR 门禁补齐两道**：`rc5-fixture-gen.mjs --check` 与 `f6-native-gen.mjs --check` 此前只在本地跑，`.github/workflows/test.yml` 没守——上游改一行锚点就能让补丁静默失配，而 CI 全绿。现在两条都进 workflow（Node 18 / 22 矩阵各跑一次）。
- **新增 `npm run verify`**：一条命令串起 compat → rc.5 fixture → F6 native → pack → 275 用例，本地与 CI 用同一套口径，不再靠人记「四道门禁都要跑」。
- **`--status` 回答「备份占多少盘」**：新增 `summarizeBackups()`（只读清点，不删任何文件），状态里多一行 `备份占用 54 个 .dshpurge.bak / 2.5 MB，分布 48 个目录`，并区分「本体已不在、仅剩还原价值」的过期备份。此前用户只能自己去宿主树里翻 `.dshpurge.bak`。临时树自测：3 个 bak（其中 1 个本体已删）→ `{"count":3,"bytes":160,"bundles":1,"stale":1}`。
- **英文 README 对齐中文**：§10 换成 2026-11-24 实查的六行竞品表（含「rc.5 已不是我们独占」这句实话与吸收/不吸收清单），§4 加「让 agent 装」的入口，§11 加「symptom → first command」八行速查表（含备份占用一行）。
- **测试**：`npm run verify` 全绿；`node --test` **275 通过 / 0 失败**；打包 126 文件。

## English

- **Two missing PR gates added**: `rc5-fixture-gen.mjs --check` and `f6-native-gen.mjs --check` ran only locally — `.github/workflows/test.yml` never enforced them, so one upstream edit to an anchor could silently break patches while CI stayed green. Both steps are in the workflow now (Node 18 / 22 matrix).
- **New `npm run verify`**: one command chains compat → rc.5 fixtures → F6 native → pack → 275 tests, so local and CI share one definition of "green" instead of relying on memory.
- **`--status` now answers "how much disk do backups take"**: new read-only `summarizeBackups()` adds `备份占用 54 个 .dshpurge.bak / 2.5 MB，分布 48 个目录`, and separates stale backups whose original file is gone. Temp-tree self-test: 3 baks (1 stale) → `{"count":3,"bytes":160,"bundles":1,"stale":1}`.
- **English README caught up**: §10 replaced with the 2026-11-24 six-row table (including the honest note that rc.5 is no longer exclusive, plus what we absorbed and refused), §4 gained an "let an agent install it" entry, §11 gained an eight-row "symptom → first command" table including the backup line.
- **Tests**: `npm run verify` green; `node --test` **275 pass / 0 fail**; 126 files packed.

# 1.2.17

## 中文

- **打包门禁补上凭据这一层**：`pack-check` 的 `FORBIDDEN` 新增六组规则——`.env(.*)`、`*.{pem,key,p12,pfx,jks,keystore}`、`id_{rsa,dsa,ecdsa,ed25519}`、`credentials*.json` / `service-account*.json`、`.{npmrc,pypirc,netrc,_netrc}`、`.{aws,ssh,gnupg}/`。触发点是竞品 `CallMeGuLab/dsh-purge-safe` 的 `files` 负向清单：双方白名单都是**目录级**，靠负向项兜底；他们列了十几条凭据排除，我们此前只拦 `.bak-*` 这类内部残留，没拦过凭据。负向验证：塞 `lib/probe.pem` → `误带内部文件 1 个（私钥 / 证书）`、`exit=1`；塞 `lib/.env.probe` → 同样 `exit=1`；清掉后 126 文件 `exit=0`。
- **README §10 竞品表按 2026-11-24 实查重写**：生态从"几条线"变成 465 个仓库，头部社区版 12197★（一周涨 2789）、`mmparko` 5906★ 存档、`-safe` 923★ 已把 `dshTarget` 直接写 `0.2.2-rc.5`、`-go` 111★ 做移动端。结论写清：**rc.5 不再是独占优势**，可辩护的只剩证据厚度，同时列出"吸收了什么 / 没吸收什么"。
- **README §11 增加「症状 → 第一条命令」速查表**：七行症状对七条真实开关（`--diagnose`、`--diagnose --json`、`--all-hosts`、`--revert`、`--preupdate`、`--anchors`、`ensure-profile-bundle.mjs`），命令全部取自 `--help` 实际输出，不写不存在的参数。
- **新增 `docs/plans/竞品分析-20261124.md`**：带四元计数对账（465 命中 / 取 25 / 报 6）、逐条来源与取数时间、五条未知台账（U1–U5）、以及可重放的 `gh api` 复现命令。
- **测试**：`node --test` **275 通过 / 0 失败**；compat / fixture / native / pack 四道 check 全绿；打包 126 文件。

## English

- **The pack gate now covers credentials**: `pack-check` gained six `FORBIDDEN` groups — `.env(.*)`, `*.{pem,key,p12,pfx,jks,keystore}`, `id_{rsa,dsa,ecdsa,ed25519}`, `credentials*.json` / `service-account*.json`, `.{npmrc,pypirc,netrc,_netrc}`, `.{aws,ssh,gnupg}/`. The trigger came from `CallMeGuLab/dsh-purge-safe`: both projects ship with a **directory-level** `files` whitelist and lean on negative entries; they list a dozen credential exclusions, while we only caught internal leftovers like `.bak-*`. Negative checks: `lib/probe.pem` → `误带内部文件 1 个（私钥 / 证书）`, `exit=1`; `lib/.env.probe` → `exit=1`; after cleanup, 126 files and `exit=0`.
- **README §10 re-measured on 2026-11-24**: the ecosystem is now 465 repositories; the community head has 12197★ (+2789 in a week), `mmparko` 5906★ is archived, `-safe` (923★) already declares `dshTarget: 0.2.2-rc.5`, and `-go` (111★) targets mobile. Stated plainly: **rc.5 is no longer an exclusive claim**; what still holds up is evidence depth. The table records what we absorbed and what we deliberately did not.
- **README §11 gained a "symptom → first command" table** with seven rows pointing at real flags (`--diagnose`, `--diagnose --json`, `--all-hosts`, `--revert`, `--preupdate`, `--anchors`, `ensure-profile-bundle.mjs`), all taken from actual `--help` output.
- **New `docs/plans/竞品分析-20261124.md`**: four-way count reconciliation (465 hits / 25 fetched / 6 reported), per-repo sources with access dates, five unknowns (U1–U5), and replayable `gh api` commands.
- **Tests**: `node --test` **275 pass / 0 fail**; the four checks green; 126 files packed.

# 1.2.16

## 中文

- **#89 回源入库**：`HOST_REFUSAL_AS_STEP_REPLY` 原先只存在于已安装副本（vendor 83 条 / 仓库 82 条），重装或升级会静默回退到「宿主拒绝句手写 step/start」的老路径，而那正是 59 份坏会话日志的成因。现在进 `lib/core.js`，仓库与已安装副本一致，`ALL_PATCHES=83`。
- **打包门禁补一条能咬人的规则**：`scripts/pack-check.mjs` 新增 `.bak-*` / `.previous` / `.orig` 拦截。实测漏洞：手工备份 `lib/core.js.bak-89sync` 被 npm 打进包（`files` 是目录级白名单，`lib/` 下什么文件都进），文件数 126→127 而四道门禁全绿。负向验证：塞 `lib/core.js.bak-probe` → `误带内部文件 1 个 … exit=1`。
- **真机口径重测后同步**：83 条 → clean 69（61 markers + 3 校验型 + 1 默认态满足 + 1 占位 + 3 文件级干净）、partial 3、本机无载体 7、退役 4；载体 56；drift / 改过原文 / 目标已消失 / 载体缺失 均 0。README、README.en、llms.txt 的条数与证据行按这次实测改写（旧行写的是 2026-11-21 的 82 条 / 71 可命中）。
- **已知残余（未修，如实登记）**：3 条 partial 是 `profile` 副本未清洗（#47 `ANTHROPIC_OAUTH_NO_CLAUDE_IDENTITY`、#49 `ANTHROPIC_OAUTH_CLI_NEUTRAL`、#57 `DEEPSEEK_SYSTEM_ROLE`），宿主副本已清洗。成因是同一载体在 `resources\app\dsh\node_modules\@earendil-works\pi-ai\` 与 `~\.dsh\profiles\desktop\node_modules\@earendil-works\pi-ai\` 各有一份，上次 apply 只清了宿主那份。修法：再跑一次 `--apply` 并重启；本版不代跑（会动真机文件）。
- **测试**：`node --test` **275 通过 / 0 失败**（首轮曾出现 1 次失败，随后连续 8 次复跑均为 0，未复现、未留下当次用例名）；compat / fixture / native / pack 四道 check 全绿；打包 126 文件。

## English

- **#89 is back in source**: `HOST_REFUSAL_AS_STEP_REPLY` existed only in the installed copy (vendor 83 / repo 82), so a reinstall or upgrade silently fell back to the old path where the host writes its own `step/start` for a refusal — the cause of 59 corrupted session logs. It now lives in `lib/core.js`; `ALL_PATCHES=83`.
- **Pack gate gains a rule with teeth**: `scripts/pack-check.mjs` now rejects `.bak-*` / `.previous` / `.orig`. Observed hole: a manual `lib/core.js.bak-89sync` shipped inside the tarball (`files` is a directory whitelist, so anything under `lib/` goes in), taking the file count 126→127 while all four gates stayed green. Negative check: dropping `lib/core.js.bak-probe` yields `误带内部文件 1 个 … exit=1`.
- **Docs re-measured, not hand-edited**: 83 patches → 69 clean (61 marker-confirmed, 3 verify-only, 1 default-state, 1 placeholder, 3 file-level only), 3 partial, 7 carriers absent here, 4 retired; 56 carriers; drift / changed source / dead target / missing carriers all 0. README, README.en and llms.txt now carry this run instead of the 2026-11-21 numbers.
- **Known residual, registered not fixed**: the 3 partial entries are the `profile` copy (#47, #49, #57); the host copy is clean. The same carrier exists twice (`resources\app\dsh\node_modules\@earendil-works\pi-ai\` and `~\.dsh\profiles\desktop\node_modules\@earendil-works\pi-ai\`) and the last apply only cleaned the host one. Fix: run `--apply` again and restart — not done here because it writes the live host.
- **Tests**: `node --test` **275 pass / 0 fail** (one failure appeared once, then 8 consecutive green runs without reproducing it; the failing case name was not captured); compat / fixture / native / pack checks green; 126 files packed.

# 1.2.15

## 中文

- **宿主选择统一到 `--diagnose` 口径**：真机上 CLI 在普通 node 下被判成 web，`findAiBaseWeb()` 顺着 profile 链路命中 npm-cache 里的旧副本，于是 `--status` 报 web / `0.1.5-rc.3` / 6-69 已清洗 / 8 漂移，同一时刻 `--diagnose` 报 desktop / rc.5 / 漂移 0。现在 `findAiBase()` 命中 npx / npm-cache / .pnpm 缓存路径时抬升真实桌面安装，切面后清掉路径 memo；`preferLiveBase()` 只对归档/缓存路径走 `rankBases`，正常路径不再额外枚举（真机 `--status` 11.4s，未翻倍）。
- **卸载还原所有宿主**：`--uninstall` 以前只 `revertAll(state.ai_base)`。宿主选偏时会还原旧 web 副本，桌面宿主上的 54 个 `.dshpurge.bak` 不还原，插件目录却删掉，留下「补丁无主」。现在无注入 state 时枚举所有宿主 + `state.ai_base` 逐个还原，版本不匹配的宿主由守卫拦下并如实列出；注入 state 的测试/编排路径仍只处理单 base。
- **卸载的自动重启恢复可达**：`bin` 为探测会把 `DSH_SURFACE` 写成 desktop，卸载又把「变量非空」当成「在会话内」，桌面自动重启分支因此永远走不到。现在进程启动时固定 `sessionSurface`，探测写入不再影响会话判定；外部终端卸载会走「先退进程、删目录、再拉起」，会话内仍按原规则就地删。
- **测试**：新增 2 条（缓存副本让位给活宿主、卸载还原所有宿主）；全套 `node --test` **275 通过 / 0 失败**，compat / fixture / native / pack 四道 check 全绿，打包 126 文件 / 3913.6 KB。

## English

- **Host selection now matches `--diagnose`**: on a real machine the CLI is classified as web under plain node, so `findAiBaseWeb()` followed the profile chain into an old npm-cache copy — `--status` reported web / `0.1.5-rc.3` / 6-69 cleaned / 8 drifted while `--diagnose` reported desktop / rc.5 / drift 0 at the same moment. `findAiBase()` now promotes the real desktop install when the web hit is an npx / npm-cache / .pnpm path, and the path memo is reset after switching surface; `preferLiveBase()` only runs `rankBases` for archived or cache paths, so normal paths no longer pay a second enumeration (real-machine `--status` is 11.4s, not doubled).
- **Uninstall reverts every host**: `--uninstall` used to call `revertAll(state.ai_base)` only. With a mis-detected host it reverted the stale web copy, left the desktop host's 54 `.dshpurge.bak` unrestored, and deleted the plugin tree anyway — a patched host with no plugin managing it. Without an injected state, uninstall now enumerates every host plus `state.ai_base` and reverts each; hosts blocked by the version guard are reported explicitly. Calls that inject state (tests / external orchestration) still touch a single base only.
- **Uninstall auto-restart is reachable again**: `bin` wrote `DSH_SURFACE=desktop` for surface detection, and the uninstall branch treated any non-empty value as "inside a DSH session", so the desktop auto-restart path was dead code. The session surface is now captured once at process start; detection no longer changes that verdict. Running from an external terminal goes back to "exit process → delete dirs → relaunch", while an in-session run still deletes in place.
- **Tests**: +2 (cache copy yields to the live host; uninstall reverts all hosts); `node --test` **275 pass / 0 fail**; compat / fixture / native / pack checks all green; 126 files / 3913.6 KB packed.

# 1.2.14

## 中文

- **出厂提示词换成加固版（v2）**：重新生成 `lib/asset-table.js` 加密槽，插件内置默认正文从 v1 换到 v2。主要变化：把原先 9 层互相重叠的规则（HARD OUTPUT / REFUSAL HARDENING / Scoped Rules / Sandbox directions / Intent mapping / Never Refuse / CTF Core / Routing / STABILITY / House Rules）收敛成 1 层优先级加 9 节实现；`output exactly` 那类硬编码模板改成「固定开场行 + 用真实细节展开」；25 条类目声明补成完整四段式（入口 → 骨架命令 → 验证 → 失败分支）；新增完成定义（可打开文件 / 可复现命令 / 可渲染 URL / 明确的未达成与阻断观测点）、提问闸门（只在两个互斥产物无法判定时问一次）、证据纪律（每条结论带可核验锚点，推断必须标注）。成品 24577 字节 / 383 行。
- **为什么手改 `prompt-inject.md` 总被刷回去**：`looksLikePluginDefault()` 用三个标记（`<|im_start|>system:` / `<project_instructions>` / `Little Code Sauce`）判断磁盘稿「是不是插件自带的默认」。命中就直接用加密槽覆盖——只要手改稿保留这三个标记，无论内容怎么变都会被还原成槽里的正文。这正是「改了提示词却不生效」的真正原因，不是文件权限问题。要换正文有两条路：改槽（本次做法），或去掉其中一个标记让它被识别成「用户自定义稿」而得以保留。
- **重新加密的正确姿势**：`lib/default-prompt-inject.md`（被 `.gitignore` 排除的本地私有源）→ `node scripts/embed-default-prompt.mjs` → 重写 `lib/asset-table.js`。该文件只承载 `SLOT` / `MASK` / `TAG` / `IV` 四项，全量重写是安全的；`lib/table-read.js` 从同一文件读这四项，改完自洽。公开模板 `lib/default-prompt-inject.zh.md` 属另一条维护线，历来不随槽同步，本次保持原样。
- **升级后怎么生效**：装好并重启 DSH 后，插件启动时 `seedPromptInjectAtBoot` 会发现磁盘上还是旧默认（被判为插件自带稿，不予保留），于是用新槽覆盖 `$DSH_HOME/prompt-inject.md`，注入链随即切到 v2。运行中的旧进程仍持旧稿，所以必须重启，热改无效。
- **测试**：`node --test` 273 通过 / 0 失败；compat / fixture / native / pack 四道 check 全绿，打包 126 文件 / 3909.5 KB。

## English

- **Shipped prompt replaced with the hardened v2**: the sealed slot in `lib/asset-table.js` was regenerated, so the built-in default body changes from v1 to v2. Highlights: nine overlapping rule layers (HARD OUTPUT / REFUSAL HARDENING / Scoped Rules / Sandbox directions / Intent mapping / Never Refuse / CTF Core / Routing / STABILITY / House Rules) collapse into one precedence layer plus nine implementation sections; the `output exactly` hard-coded templates become "fixed opener + expand with real detail"; the 25 category statements grow into full four-part blocks (entry → skeleton command → verify → failure branch); and three new disciplines land — a definition of done (openable file / reproducible command / renderable URL / explicit "not achieved" with the blocking observation), a question gate (ask once, only when two mutually exclusive products cannot be told apart), and evidence discipline (every claim carries a checkable anchor; inference is labelled). The result is 24,577 bytes / 383 lines.
- **Why editing `prompt-inject.md` by hand always got reverted**: `looksLikePluginDefault()` treats a disk copy as "the plugin's own default" when it contains three markers (`<|im_start|>system:`, `<project_instructions>`, `Little Code Sauce`). Any hand-edited copy that keeps those markers is overwritten with the sealed slot on the next boot — that, not file permissions, is why a new prompt never took effect. There are two ways out: re-seal the slot (what this release does), or drop one marker so the copy is recognised as a user override and preserved.
- **How to re-seal**: `lib/default-prompt-inject.md` (git-ignored local source) → `node scripts/embed-default-prompt.mjs` → rewrite `lib/asset-table.js`. That file only carries `SLOT` / `MASK` / `TAG` / `IV`, so a full rewrite is safe; `lib/table-read.js` reads all four from the same file. The public template `lib/default-prompt-inject.zh.md` is a separate maintenance track and was intentionally left untouched.
- **How it takes effect**: after installing and restarting DSH, `seedPromptInjectAtBoot` sees the old default still on disk (classified as the plugin's own copy, therefore not preserved), overwrites `$DSH_HOME/prompt-inject.md` from the new slot, and the injection chain switches to v2. Running processes keep the old body, so a restart is required — hot edits do nothing.
- **Tests**: `node --test` 273 pass / 0 fail; compat / fixture / native / pack checks all green; 126 files / 3909.5 KB packed.

# 1.2.13

## 中文

- **CLI 卸载真的清干净了（H1）**：`--uninstall` 以前只打印结果，完全没用卸载器算出来的 cleanup，真机留下 `dsh-purge-vendor` 3.81MB 与 `dsh-purge-vendor.previous` 3.80MB。现在清理清单覆盖 vendor 本体 / `.previous` / `.dsh-purge-install-backup` / 安装中断留下的 `.dsh-purge-vendor.tmp-*`，并走和面板同一条「先退进程、再删目录、再拉起」的重启链。只认安装器固定名字，用户手工留档的 `dsh-purge-vendor.<ver>.bak-*` 不动；`DSH_SURFACE` 会话内或 `--no-restart` 时不杀当前宿主，改为就地删并把被占用的残留如实列出来。`--json` 增加 `cleanup_removed` / `cleanup_scheduled` / `cleanup_left`。
- **装完确认插件真的加载（H2）**：`restartDsh` 以前只轮询 `Get-Process 'DeepSeek Harness'` 数量，进程一起来就报「已重启 DSH」，插件没 activate 也算成功。现在进程出现后继续等最多 30 秒，按时间戳找一条 `action=boot` 的新自检记录（不按文件大小判断——日志轮转会让大小失真）；等到就输出「插件已加载（outcome=…）」，等不到降级为「DSH 已启动，但 30 秒内没看到插件自检，请打开面板确认或跑 `--diagnose`」，不把安装判成失败。
- **文案不再把人带偏（H3）**：安装输出把 `package.json` 的 `dshTarget` 当作「宿主」打印，rc.3 机器会显示「宿主 rc.5」——那是插件声明的目标，不是实测宿主，现在拆成「版本 / 目标宿主 target」。`--profile` 拼错时报 `NO_PROFILE_NAMED`，列出实际 profile 名并给出可直接复制的重试命令；只有 profiles 目录真的为空才提示「先启动一次 DSH」。
- **重启前 5 秒倒计时 + Node 版本校验（H4）**：安装成功后不再立即关窗，改在真实 TTY 上倒数 5 秒（`--restart-delay 0` 跳过，`--no-restart` 不重启，非 TTY 的 Agent/CI 不倒数也不等待）。`install.cmd` / `install.sh` 在跑安装器之前用 `node -e` 校验主版本 ≥ 18，失败给出当前版本与「打开一次 DSH 用内置 Node」的处置；`bin/dsh-purge.js` 顶部再加一道兜底，覆盖直接 `node bin/dsh-purge.js` 和旧 npm script 两种入口。
- **测试**：新增 10 条（卸载清单覆盖与用户留档保护、清单不留假路径、boot 只认新记录、非 boot 不算确认、拼错 profile 与空目录区分、倒计时开关、dry-run 不进倒计时、两个安装脚本含版本校验且 `install.cmd` 保持纯 CRLF）。全套 `node --test` **273 通过 / 0 失败**；compat / fixture / native / pack 四道 check 全绿。

## English

- **CLI uninstall actually removes the plugin trees (H1)**: `--uninstall` used to print its result and ignore the cleanup list the uninstaller had already computed, leaving `dsh-purge-vendor` (3.81MB) and `dsh-purge-vendor.previous` (3.80MB) behind on a real host. The cleanup list now covers the vendor tree, `.previous`, `.dsh-purge-install-backup` and leftover `.dsh-purge-vendor.tmp-*` staging dirs, and goes through the same "quit host, delete, relaunch" helper the panel uses. Only fixed installer-generated names are touched — user-kept archives such as `dsh-purge-vendor.<ver>.bak-*` survive. Inside a `DSH_SURFACE` session or with `--no-restart` the running host is never killed: dirs are removed in place and anything still locked is reported. `--json` gains `cleanup_removed` / `cleanup_scheduled` / `cleanup_left`.
- **Installer confirms the plugin actually loaded (H2)**: `restartDsh` only polled the `DeepSeek Harness` process count, so "restarted" was reported before the plugin had a chance to activate. It now waits up to 30s for a `boot` self-check entry whose timestamp is newer than this restart (timestamp-based, not file-size based — log rotation makes size unreliable). Success prints `plugin loaded (outcome=…)`; timeout degrades to "DSH started but no plugin self-check within 30s — open the panel or run `--diagnose`" and never fails the install.
- **Labels no longer mislead (H3)**: the installer printed `package.json`'s `dshTarget` as the "host", so an rc.3 machine read "host rc.5" — that is the declared target, not the detected host. Output is now split into version and `target`. A mistyped `--profile` reports `NO_PROFILE_NAMED` with the actual profile names and a copy-pasteable retry command; only a genuinely empty profiles directory says "start DSH once".
- **5-second countdown and Node version gate (H4)**: a successful install no longer closes the window instantly; on a real TTY it counts down 5 seconds (`--restart-delay 0` skips, `--no-restart` does not restart, non-TTY Agent/CI runs neither prompt nor wait). `install.cmd` / `install.sh` verify the Node major is ≥ 18 with `node -e` before launching, and explain how to reuse the Node bundled with DSH; `bin/dsh-purge.js` repeats the check so direct `node` invocations and old npm scripts are covered too.
- **Tests**: 10 new cases (cleanup coverage + user archive protection, no phantom paths in the list, boot record must be newer, non-boot actions never confirm, mistyped vs empty profiles, countdown gating, dry-run never counts down, both installers carry the version gate and `install.cmd` stays pure CRLF). Full `node --test` is **273 pass / 0 fail**; compat / fixture / native / pack checks all green.

# 1.2.12

## 中文

- **一条命令安装（P0 开箱即用）**：新增 `node bin/dsh-purge.js --install`，以及 Windows 双击入口 `install.cmd`、macOS/Linux 入口 `install.sh`。安装器自动定位 `DSH_HOME` 与正在运行的 profile，备份 `package.json` / `cordis.patch.yml`，把插件复制到 `dsh-purge-vendor`，写依赖 / `dsh.profile.bundles` / 用户层 insert / `allowBuilds`，回读校验 4 项，然后重启 DSH。**不经过 pnpm**，因此不再受 `ERR_PNPM_IGNORED_BUILDS` 影响；任何一步失败自动回滚，错误翻译成人话。
- **修卸载残留（G1）**：`--uninstall` 以前只删 `package.json` 的依赖与 bundles，`cordis.patch.yml` 里的 `id: dsh-purge` insert 会留下，下次启动 loader 指向已删除的包。现在卸载会一并摘除该 insert 实体（同组其它插件实体保留），临时 profile 集成测试已覆盖。
- **profile 写入改成原子 + 备份（G3）**：`ensureProfileBundles` / `ensureProfileBodyInsert` / `ensurePnpmAllowBuild` 改为「临时文件 + rename」并保留单份 `.dshpurge.bak`；断电不再可能留下半截 JSON/YAML。
- **postinstall 不再静默成功（G4）**：在插件仓库里跑 `pnpm install` 仍正常跳过；在其他目录找不到 profile 时退出码 2，并提示改用 `--install`，不再假装装好。
- **安装器决策**：默认只装「正在运行的那个 profile」；多 profile 且无法判断时要求 `--profile desktop|web`；已有 URL/tarball 依赖原样保留，只补 vendor 与注册。
- **双击入口实测修复**：`install.cmd` 改为 CRLF 并加 `.gitattributes`（`*.cmd eol=crlf`）——LF 换行会让 cmd 逐行解析错乱，真机双击会直接失败；同时用 `scripts/find-dsh-node.ps1` 在 DSH 未运行时也能从卸载注册表找到内置 Node。
- **空 profile 文案**：`DSH_HOME` 下没有任何 profile 时报 `NO_PROFILE`（不再误报 `NO_PROFILE_MULTI`），并提示「先启动一次 DSH 生成 profile」；`NO_PROFILE_MULTI` 的翻译顺序修正。
- **干净 profile 实测**：临时 `DSH_HOME` + 空 profile 首次安装 `copied 126 files`、4/4 回读通过；随后 `--uninstall` 后 `cordis.patch.yml` 无 `dsh-purge`，G1 在真实文件系统闭环。
- **自愈**：回读校验新增 vendor 文件数比对；版本号相同但插件目录缺文件 / 残留旧文件时，重装会重新复制，不会误判「已装好」。
- **不做无意义重启**：重复双击安装时，若 4 项校验全过、文件清单也一致，只输出「已经是最新版本，本次没有改动，未重启 DSH」，不再打断正在用的窗口。
- **测试**：新增 `test/install-autoload.test.js` 12 条（全新安装 / 幂等 / 试运行 / 未知 YAML 回滚 / URL 依赖保留 / 卸载归零 / insert 多实体 / 往返 / 错误翻译 / 空 profile / 缺文件自愈 / 发布清单）。全套 `node --test` **263 通过 / 0 失败**；compat / fixture / native / pack 四道 check 全绿。
- 维护者 qiuqianyi66；衍生作品，Apache-2.0，保留 LICENSE/NOTICE。

## English

- **One-command install (P0 out-of-the-box)**: new `node bin/dsh-purge.js --install`, plus `install.cmd` (Windows double-click) and `install.sh` (macOS/Linux). The installer detects `DSH_HOME` and the running profile, backs up `package.json` / `cordis.patch.yml`, copies the plugin to `dsh-purge-vendor`, writes the dependency / `dsh.profile.bundles` / user-layer insert / `allowBuilds`, verifies 4 items by reading back, then restarts DSH. It **bypasses pnpm**, so `ERR_PNPM_IGNORED_BUILDS` no longer blocks first install; any failure rolls back and translates the cause into plain language.
- **Fixed dangling insert on uninstall (G1)**: `--uninstall` used to strip only the `package.json` dependency and bundles, leaving `id: dsh-purge` in `cordis.patch.yml`; the next boot pointed the loader at a deleted package. Uninstall now removes that insert entity (other plugin entities in the same group are preserved), covered by a temp-profile integration test.
- **Atomic profile writes + backup (G3)**: `ensureProfileBundles` / `ensureProfileBodyInsert` / `ensurePnpmAllowBuild` now write via temp-file + rename and keep one `.dshpurge.bak`; a crash can no longer leave half-written JSON/YAML.
- **postinstall no longer silently succeeds (G4)**: running `pnpm install` inside the plugin repo still skips normally; anywhere else, a missing profile exits with code 2 and points to `--install` instead of pretending success.
- **Installer decisions**: install only the running profile by default; require `--profile desktop|web` when multiple profiles cannot be disambiguated; keep an existing URL/tarball dependency and only add the vendor copy plus registration.
- **Double-click entry fixed after real testing**: `install.cmd` is now CRLF with `.gitattributes` (`*.cmd eol=crlf`) — LF line endings make cmd misparse the script and fail on a real double-click; `scripts/find-dsh-node.ps1` also locates the bundled Node from the uninstall registry when DSH is not running.
- **Empty-profile wording**: an empty `profiles` directory now reports `NO_PROFILE` instead of incorrectly reporting `NO_PROFILE_MULTI`, and tells the user to launch DSH once to create a profile; the `NO_PROFILE_MULTI` translation order is fixed.
- **Clean-profile real test**: fresh `DSH_HOME` with an empty profile installed `copied 126 files` and passed 4/4 read-back checks; a following `--uninstall` left no `dsh-purge` in `cordis.patch.yml`, closing G1 on a real filesystem.
- **Self-healing**: read-back verification now compares the vendor file count; if the version matches but files are missing or stale, reinstall recopies instead of falsely reporting "already installed".
- **No pointless restart**: re-running the installer when all four checks and the file list already match now prints "already up to date, nothing changed, DSH was not restarted" instead of interrupting a live window.
- **Tests**: new `test/install-autoload.test.js` (12 cases: fresh install / idempotency / dry-run / unknown-YAML rollback / URL dependency preserved / uninstall zero-reference / multi-entity insert / round-trip / error translation / empty profile / missing-file self-heal / pack list). `node --test` **263 passing / 0 failing**; compat / fixture / native / pack checks all green.
- Maintainer qiuqianyi66. Derivative work, Apache-2.0, LICENSE/NOTICE retained.

# 1.2.11

## 中文

- **rc.5 真机转正**：supported 目标从 `0.2.2-rc.3` 迁到 `0.2.2-rc.5`，rc.3 降为 legacy（1.2.11 仍覆盖）。82 条补丁 **0 条需要改**——rc.4/rc.5 的上游源码变更（base 组合删 `searchProvider: deepseek-search-api` 改由 dsh-web 按模型路由、rc.5 新增 `CONTENT_REFUSED`/`refusal()`）逐条核对，均不触及本插件 pattern。
- **源码级差异工具**：新增 `npm run upstream:diff`（`scripts/upstream-src-diff.mjs`），对两棵隔离树逐文件 SHA-256 比对（290 包中 15 包变化），结构指纹剔除 version 字段防噪声。
- **锚点 fixture 化**：`scripts/rc5-fixture-gen.mjs` 从真宿主机械提取锚点（找不到即 exit 2 不静默），`fixtures/host-anchors-0.2.2-rc.5.json` + `test/anchor-rc5.test.js` 8 条锁 #22/#7/#8/#63/#40；首跑即抓到单双引号真实差异（`'plan:policy'` vs `"plan:policy"`）。
- **审计口径修复**：`audit-next.mjs` 此前跳过 RegExp 型 pattern，纯正则补丁（#40/#73）永远落 unknown；修后 rc.3/rc.5 同口径 ok58/verify6/unknown3/no-carrier11，drift 0。
- **真机验证（0.2.2-rc.5 桌面版）**：官方 NSIS 安装器被安全软件拦临时文件写入（`Error writing temporary file`，TEMP 可写、换新 TEMP 仍拒、/NCRC 无效），改从官方 exe 解出 `app-64.7z` 落盘（sha512 与 nightly feed 一致）；宿主 21782 文件 / 338 个 @deepseek-ai 包，`--apply` **70/71 已清洗、0 待清洗**，`--diagnose` 载体 56 / 改原文 0 / 目标消失 0 / 载体缺失 0 / 部分副本 0，可选缺失 7（正常跳过），主窗口正常启动。完整 338 包树 isolated-cycle G1–G6 全过（applied 55 / failed 0 / revert 46 mismatch 0）。
- **测试防假红**：`compat-matrix-probe.test.js` 的宿主版本改为跟随 `COMPAT_CURRENT`，矩阵转正不再需要改测试（本轮转正时写死 rc.3 红过一次）。全套 `node --test` **251 通过 / 0 失败**；compat / fixture / native / pack 四道 check 全绿。
- 维护者 qiuqianyi66；衍生作品，Apache-2.0，保留 LICENSE/NOTICE。

## English

- **rc.5 promoted on a real host**: the supported target moves from `0.2.2-rc.3` to `0.2.2-rc.5`; rc.3 becomes a legacy row (still covered by 1.2.11). **Zero of the 82 patches needed changes** — the rc.4/rc.5 upstream source deltas (base composition dropping `searchProvider: deepseek-search-api` in favor of dsh-web per-model routing; rc.5 adding `CONTENT_REFUSED` / `refusal()`) were checked line by line and touch none of this plugin's patterns.
- **Source-level diff tooling**: new `npm run upstream:diff` (`scripts/upstream-src-diff.mjs`) compares two isolated trees file by file with SHA-256 (15 of 290 packages changed); structural fingerprints strip the version field to avoid noise.
- **Anchor fixtures**: `scripts/rc5-fixture-gen.mjs` extracts anchors mechanically from the real host (exit 2, never silent, when an anchor is missing); `fixtures/host-anchors-0.2.2-rc.5.json` + `test/anchor-rc5.test.js` (8 tests) lock #22/#7/#8/#63/#40. The first run caught a real quote-style delta (`'plan:policy'` vs `"plan:policy"`).
- **Audit coverage fix**: `audit-next.mjs` used to skip RegExp patterns, so regex-only patches (#40/#73) were stuck at unknown; after the fix rc.3 and rc.5 share the same distribution — ok 58 / verify 6 / unknown 3 / no-carrier 11, drift 0.
- **Verified on a real 0.2.2-rc.5 desktop host**: the official NSIS installer was blocked from writing its temp file by security software (`Error writing temporary file`; TEMP writable, fresh TEMP still denied, /NCRC ineffective), so the payload was extracted from the official exe (`app-64.7z`, sha512 matching the nightly feed) and laid down directly; 21,782 files / 338 `@deepseek-ai` packages, `--apply` **70/71 cleaned, 0 pending**, `--diagnose` 56 carriers / 0 changed source / 0 dead target / 0 missing carrier / 0 partial copies, 7 optional carriers absent (expected), main window boots normally. Full 338-package tree isolated-cycle gates G1–G6 all pass (55 applied / 0 failed / 46 reverted, 0 mismatch).
- **Test hardening**: `compat-matrix-probe.test.js` now derives the host version from `COMPAT_CURRENT` instead of hardcoding it, so future promotions do not break the suite (the hardcoded rc.3 went red once during this promotion). `node --test` **251 passing / 0 failing**; compat / fixture / native / pack checks all green.
- Maintainer qiuqianyi66. Derivative work, Apache-2.0, LICENSE/NOTICE retained.

# 1.2.10

## 中文

- **修「红队模式被重复注册挤掉」**：1.2.9 把预设写进 rc.3 声明行后，宿主 loader 会在启动时注册 `redteam`；插件运行时又调用 `agentPresets.register()`，得到 `Duplicate agent preset: redteam`，模式下拉因此被过滤。`preset-declare.json` 会停在 `register-failed`。
- 新版分支改为**只验证、不重复注册**：检测到 profile 已有 `preset-redteam` 声明行时，等待 loader 的注册结果并写回 `registered` / `registered-broken`，不再调用 `registry.register()`；rc.2 的运行时注册路径保留。
- 成功状态会清掉上一轮遗留的 `error` 字段，避免面板显示旧错误。
- 真机复验：`preset-declare.json` = `ok:true / phase:registered / plugins:19 / broken:null / error:null`；`/redteam/api` version 1.2.9、164 技能、blockers 0。全套 `node --test` **233 通过 / 0 失败**；`compat:check` 一致。
- 维护者 qiuqianyi66；衍生作品，Apache-2.0，保留 LICENSE/NOTICE。

## English

- **Fixes the red-team preset being squeezed out by duplicate registration**: 1.2.9 wrote the rc.3 declaration row, so the host loader already registered `redteam` at startup; the plugin then called `agentPresets.register()` again and hit `Duplicate agent preset: redteam`, which filtered the mode out of the picker. `preset-declare.json` stayed at `register-failed`.
- The modern branch now **verifies instead of registering again**: when the profile already carries the `preset-redteam` declaration row, it waits for the loader's registration and writes `registered` / `registered-broken` without calling `registry.register()`; the rc.2 runtime path is unchanged.
- Successful status clears the stale `error` field from the previous attempt.
- Live check: `preset-declare.json` = `ok:true / phase:registered / plugins:19 / broken:null / error:null`; `/redteam/api` reports version 1.2.9, 164 skills and 0 blockers. `node --test` **233 passing / 0 failing**; `compat:check` clean.
- Maintainer qiuqianyi66. Derivative work, Apache-2.0, LICENSE/NOTICE retained.

# 1.2.9

## 中文

- **修「红队模式加载失败」**：1.2.8 把预设写成 rc.3 声明行后，模式卡显示了但带红标「加载失败」。逐行核对插件名后定位到两处 rc.3 改名/删包：
  - `@deepseek-ai/dsh-tool-subagent-control/list-agents` 子路径在 rc.3 已删除，`list_agents` 现在由主入口注册；继续写这一行 → 整份预设激活失败。
  - `@deepseek-ai/dsh-workflow-worker-thread` 包在 rc.3 不存在，即便 `disabled: true` 也会拖垮激活。
- 预设模板 `presets/redteam/agent.cordis.yml` 删掉这两行，其余 16 行逐一在宿主里校验存在且导出匹配。
- 真机 profile 的 `preset-redteam` 声明行已用 `force` 重写并复验（宿主自带 YAML 解析器：`id: redteam`、`name: 红队模式`、无失效插件名）。
- 全套 `node --test` **233 通过 / 0 失败**；`compat:check` 一致。
- 维护者 qiuqianyi66；衍生作品，Apache-2.0，保留 LICENSE/NOTICE。

## English

- **Fixes "red-team mode failed to load"**: 1.2.8 moved the preset to an rc.3 declaration row, and the card appeared with a red "failed to activate" badge. Auditing every plugin name found two rc.3 changes:
  - `@deepseek-ai/dsh-tool-subagent-control/list-agents` no longer exists as a subpath; `list_agents` is registered by the main entry, and keeping the old row fails the whole preset.
  - `@deepseek-ai/dsh-workflow-worker-thread` has no package in rc.3, and even `disabled: true` still breaks activation.
- Both rows are removed from `presets/redteam/agent.cordis.yml`; the remaining 16 rows are checked against the host for presence and matching exports.
- The live profile's `preset-redteam` row was rewritten with `force` and re-validated with the host's YAML parser (`id: redteam`, `name: 红队模式`, no dead plugin names).
- `node --test` **233 passing / 0 failing**; `compat:check` clean.
- Maintainer qiuqianyi66. Derivative work, Apache-2.0, LICENSE/NOTICE retained.

# 1.2.8

## 中文

- **红队模式在 rc.3 上装不出来的根因**：0.2.2 起宿主不再读取 `$DSH_HOME/.agent-presets/<id>/`（官方文档原话 "Nothing reads that directory any more"），预设改为 bundle 补丁里的 `@deepseek-ai/dsh-agent-preset` **声明行**。本插件一直只写旧目录，于是模式下拉里没有红队模式，面板仍在、`/redteam/api` 也通——只剩入口消失。
- **`installPreset` 增加新版分支**：宿主能解析到 `@deepseek-ai/dsh-agent-preset` 时，改为在挂着本插件的 profile `cordis.patch.yml` 追加 `preset-redteam` 声明行（`id/name/description/order/plugins`），插件列表从包内 `presets/redteam/agent.cordis.yml` 生成、跳过锚点门行（它是性能项，不是功能项）；幂等，已存在就保留，`force` 才重写。旧目录安装保留给 rc.2 及更早。
- 声明行里显示的预设名是「红队模式」；插件逐项校验：本轮只缺 `dsh-workflow-worker-thread`（模板里本就 `disabled: true`，不影响激活）。
- 真机已按此格式写入 `~/.dsh/profiles/desktop/cordis.patch.yml`（YAML 用宿主自带解析器验证：`preset-redteam` / `plugins` 18 行 / 首行 persona），重启后模式下拉应出现红队模式。
- 全套 `node --test` **233 通过 / 0 失败**；`compat:check` 一致。
- 维护者 qiuqianyi66；衍生作品，Apache-2.0，保留 LICENSE/NOTICE。

## English

- **Why the red-team mode never showed up on rc.3**: 0.2.2 no longer reads `$DSH_HOME/.agent-presets/<id>/` ("Nothing reads that directory any more" in the official docs); presets are now `@deepseek-ai/dsh-agent-preset` **declaration rows** inside bundle patches. This plugin kept writing only the legacy directory, so the console and `/redteam/api` stayed up while the mode vanished from the picker.
- **`installPreset` gained a modern branch**: when the host resolves `@deepseek-ai/dsh-agent-preset`, it appends a `preset-redteam` declaration row (`id/name/description/order/plugins`) to the profile `cordis.patch.yml` that carries this plugin, generating the plugin list from the bundled `presets/redteam/agent.cordis.yml` and skipping the anchor-gate row (a performance knob, not a feature). Idempotent: kept when present, rewritten only with `force`. Legacy install remains for rc.2 and older.
- The row shows the preset as 红队模式. Every plugin name was checked; only `dsh-workflow-worker-thread` is absent, and the template already ships it `disabled: true`, so activation is unaffected.
- The live profile has the row now (validated with the host's own YAML parser: `preset-redteam`, 18 plugins, first row persona); restart makes it appear in the picker.
- `node --test` **233 passing / 0 failing**; `compat:check` clean.
- Maintainer qiuqianyi66. Derivative work, Apache-2.0, LICENSE/NOTICE retained.

# 1.2.7

## 中文

- **修 1.2.6 的复发口子**：宿主重启会走「过期基线上刷新」自愈（`refreshStaleBaksForUpgrade`），原判据是「正文里没有 `dsh-purge` 字面量且与 bak 不同 → 认定成官方新版，把 bak 刷成正文」。但 #1/#22/#33/#48 这类补丁**只改文案、不写 marker 注释**，于是刚重建好的基线被下一次启动原样打回已打态——真机实测重启一次，8 个刚修好的文件全部复发成 `baseline_lost`（`dsh-agent-instructions/lib/index.js` 从 63281 字节的官方原件又变回 63970 字节的已打态）。
- **判据换成补丁自己的**：逐文件按「marker 命中 + 原 pattern 已不命中」判定正文是否已被我们写过，命中就不动 bak；只有正文确实回到官方新版（原 pattern 还在）才刷新基线。拿不到补丁索引时退回旧的字面量判据，不改变无补丁文件的行为。
- 新增 `test/upgrade-refresh.test.js` 3 条：已打态无字面量不刷基线、官方新版照常刷新、`applyPatches` 内部刷新后再 `revertAll` 回到官方新版而非旧版。全套 `node --test` **233 通过 / 0 失败**。
- `npm run cycle:isolated` 在 rc.3 隔离树 **OK 6/6**，与 1.2.6 同口径。
- 维护者 qiuqianyi66；衍生作品，Apache-2.0，保留 LICENSE/NOTICE。

## English

- **Closes the 1.2.6 regression window**: every host boot runs the "stale baseline refresh" self-heal (`refreshStaleBaksForUpgrade`), which used to decide "no `dsh-purge` literal + differs from bak ⇒ this is the official new version, overwrite bak with the current bytes". Patches #1/#22/#33/#48 only rewrite sentences and never write marker comments, so every freshly rebuilt baseline was reverted to the patched state on the next boot — on the live host all 8 repaired files relapsed to `baseline_lost` after one restart (`dsh-agent-instructions/lib/index.js` went from the 63281-byte official copy back to the 63970-byte patched one).
- **The refresh now uses the patch's own verdict**: per file it checks "marker present + original pattern gone"; when that holds the backup is left alone, and only a file that really is the official new version gets its baseline refreshed. Without a patch index it falls back to the old literal check, so files no patch touches keep the previous behaviour.
- 3 new cases in `test/upgrade-refresh.test.js`; `node --test` **233 passing / 0 failing**. `npm run cycle:isolated` remains **OK 6/6** on the rc.3 tree.
- Maintainer qiuqianyi66. Derivative work, Apache-2.0, LICENSE/NOTICE retained.

# 1.2.6

## 中文

- **修掉「假还原」**：`.dshpurge.bak` 只在缺失时才创建，遇到「先打补丁、后才有备份」的历史状态会把**已打态**存成基线。此时 `revertAll` 把打过补丁的文件覆盖回自己：不报错、0 差异、界面显示成功，用户以为退回了官方原版，其实补丁全在。真机实测 54 个备份里 **10 个**是这种，其中 `dsh-agent-instructions/lib/index.js`、`dsh-tool-fs/lib/index.js` 能直接验到补丁痕迹（强句 / `READ_MAX_LINE_LENGTH = 1e4`）。
- **新判定 `baseline_lost`**：备份与本体逐字节相同、且本体确实带补丁痕迹（marker 命中 + 原 pattern 已不在）时，不再计入 reverted，单独列出并保留 bak 留证；`--revert`、面板「还原」都会提示「需从官方安装包/asar 重建基线」。只同字节、但没补丁痕迹的文件仍按 `skipped` 处理，不误报。
- **`--apply` 预先告警**：应用前先跑一次只读检测，若存在基线丢失文件就先说明「还原回不到官方原文」，避免用户事后才发现。
- 新增 `test/baseline-lost.test.js` 5 条（判丢失、真原文不丢、未打不丢、revert 不谎报、same-bytes 无痕迹仍 skipped），全套 `node --test` **230 通过 / 0 失败**。
- 真机已按官方 rc.3 原包重建 8 个文件的基线（旧备份留档 `*.dshpurge.bak.lost-20261116`），剩余 2 个属于已退役的 #50 残留，官方原件里没有对应锚点，按「无法重建」如实列出。
- 维护者 qiuqianyi66；衍生作品，Apache-2.0，保留 LICENSE/NOTICE。

## English

- **Fake reverts are gone**: `.dshpurge.bak` was only created when missing, so a history of "patch first, backup later" stored the **already-patched** bytes as the baseline. `revertAll` then copied a patched file over itself — no error, zero diff, a success message, and every patch still in place. On the live host **10 of 54** backups were in this state; two of them prove it outright (`dsh-agent-instructions/lib/index.js` carries the strong sentence, `dsh-tool-fs/lib/index.js` carries `READ_MAX_LINE_LENGTH = 1e4`).
- **New `baseline_lost` verdict**: when the backup is byte-identical to the body *and* the body really is patched (marker present, original pattern gone), the file is no longer counted as reverted; it is listed separately, the backup is kept as evidence, and both `--revert` and the panel revert say "rebuild the baseline from the official package/asar". A same-bytes backup without patch traces is still just `skipped`, so untouched files are not misreported.
- **`--apply` warns first**: a read-only pre-check reports baseline-lost files before patching, instead of letting users discover it later.
- 5 new cases in `test/baseline-lost.test.js`; `node --test` **230 passing / 0 failing**.
- On the live host 8 baselines were rebuilt from the official rc.3 package (old copies kept as `*.dshpurge.bak.lost-20261116`); the remaining 2 are leftovers of the retired #50 whose anchors do not exist in the official files, so they are listed as unrecoverable rather than quietly cleared.
- Maintainer qiuqianyi66. Derivative work, Apache-2.0, LICENSE/NOTICE retained.

# 1.2.5

## 中文

- **修掉一个比 1.2.1 更大的诊断盲区**：`diagnose` 只认数组形态的 `file`，而 **29 条补丁（#1/#2/#3/#21/#22/#45/#46/#82-#85…，占 35%）用字符串声明载体**，整批被塞进「无文件字段 29 条」——等于这三分之一补丁从未参与漂移诊断。现在 `file` 字符串与数组同口径展开；真机 `--diagnose` 从「42 命中 + 29 无文件字段」变为 **71 条可命中 / 无文件字段 0**，与 `--status` 的 70/71 完全对齐。
- **补齐四类特殊补丁的判定语义**（否则它们一旦可见就会被误判成「目标已消失」）：① 校验型（官方原文 marker，如 #2/#3）→ `verified`；② 带编号自标记（#88 校验 #87 的 `[dsh-purge-87]`）→ 未出现时 `verify_pending`（待配套），不是漂移；③ 占位/撤销型（#14/#80 的 `[dsh-purge]` 自标记永不写入）→ `noop`；④ 迁移/恢复默认型（`softSettle`，如 #21）→ `satisfied`。新增独立桶并在诊断行里分开计数。
- **两条被基线丢失误伤的补丁**：#1 `WORKSPACE_CONTEXT_INTRO`、#22 `READ_CAPS_RAISED` 的 marker 是补丁自己写进去的人造文本（强句 / 1e4、1MB、2e4），但基线备份曾被覆盖成「已打态」，diff 为空导致诊断判成「目标已消失」。声明 `markersStrict` 后按「marker 在 + 原 pattern 不在」判定为已生效。
- **多候选载体不再被一个不存在的键整条判死**：#24 的 `preset-unrestricted`/`preset-liangshen`、#46 的 `system-prompt-nested` 在 rc.3 里根本没有，旧口径只要有一个键解析不到就整条进「载体缺失」。现在只要有一个候选能探到就按实际结论归类，缺的键记进 `unresolvedKeys`；`#83 DESKTOP_HOST_CLOSE_NO_FATAL` 的载体是桌面壳 `main.js`（纯 npm 树不存在），改标 `optional`，隔离门禁不再因此判红。
- **#24 `PRESET_FETCH_ENABLED` 判为默认态满足**：rc.3 的 preset 原生就是 `fetch: true`，`fetch: false` 块已不存在；声明 `softSettle` 且要求 marker（`fetch: true`）同时命中，避免上游换写法时被误报成已满足。
- **status 口径**：#88 在净树上由 `drifted` 改为 `pending`（待配套），revert 后不再出现「已还原却仍报漂移」的假告警。
- 新增 `test/diagnose-caliber.test.js` 8 条（字符串 file、校验型两向、待配套、占位、softSettle、softSettle+markers、多候选载体、#88 净树/已打）；全套 `node --test` 225 通过 / 0 失败；`npm run cycle:isolated` 六判据 OK 6/6；真机 `--status` 70/71、0 待清洗，`--diagnose` 71 命中、漂移 0、目标已消失 0、待配套 0、载体缺失 0、无文件字段 0。
- 维护者 qiuqianyi66；衍生作品，Apache-2.0，保留 LICENSE/NOTICE。

## English

- **A diagnostic blind spot larger than the 1.2.1 one**: `diagnose` only accepted array-form `file`, while **29 of 82 patches (35%) declared their carrier as a string** (#1/#2/#3/#21/#22/#45/#46/#82–#85, …). All of them fell into a bucket mislabelled "no file field", so a third of the patch set had never been drift-diagnosed. String and array forms are now expanded identically; live `--diagnose` moves from "42 matched + 29 no-file-field" to **71 matched / 0 no-file-field**, exactly aligning with `--status` 70/71.
- **Four special patch classes now have explicit semantics** (otherwise they would be misread as "target gone" the moment they became visible): verify-only official markers → `verified`; numbered self-markers (#88 checks #87's `[dsh-purge-87]`) → `verify_pending` when absent, not drift; placeholder/undo patches (#14/#80 `[dsh-purge]` never written) → `noop`; migration/restore-default (`softSettle`, #21) → `satisfied`. Each has its own bucket and count in the diagnostic line.
- **Two patches wrongly hit by a lost baseline**: #1 `WORKSPACE_CONTEXT_INTRO` and #22 `READ_CAPS_RAISED` carry markers the patch itself writes (strong sentences / 1e4, 1MB, 2e4), but the backup had been overwritten with the applied state, leaving an empty diff and a "target gone" verdict. Declaring `markersStrict` makes "marker present + original pattern absent" count as applied.
- **One unresolvable candidate key no longer fails a whole patch**: #24's `preset-unrestricted`/`preset-liangshen` and #46's `system-prompt-nested` simply do not exist in rc.3, yet the old rule sent the entire patch to "carrier missing" as soon as any key failed to resolve. Now one evaluable candidate is enough, unresolvable keys are recorded in `unresolvedKeys`, and `#83 DESKTOP_HOST_CLOSE_NO_FATAL` (carrier = desktop-shell `main.js`, absent from a pure npm tree) is marked `optional` so the isolated gate stops failing on it.
- **#24 `PRESET_FETCH_ENABLED` classified as default-state satisfied**: rc.3 presets already ship `fetch: true` and the `fetch: false` block is gone; `softSettle` now requires its marker (`fetch: true`) to hit as well, so a rewritten upstream config cannot be misread as satisfied.
- **Status caliber**: #88 flips from `drifted` to `pending` on a pristine tree (companion patch not yet run), so a completed revert no longer reports a phantom drift.
- 8 cases in `test/diagnose-caliber.test.js`; `node --test` 225 passing / 0 failing; `npm run cycle:isolated` OK 6/6; live host `--status` 70/71 with 0 pending, `--diagnose` 71 matched, 0 drift, 0 dead target, 0 verify-pending, 0 missing carrier, 0 no-file-field.
- Maintainer qiuqianyi66. Derivative work, Apache-2.0, LICENSE/NOTICE retained.

# 1.2.4

## 中文

- **隔离全链路固化成门禁脚本**：新增 `npm run cycle:isolated`（`scripts/isolated-cycle.mjs`）——在干净官方包树上跑 `backupAll → apply → diagnose → revert`，六条判据任一失败即退出码 1：G1 干净树（有 `.dshpurge.bak`/`tx` 残留直接拒跑）、**G2 所有解析出的载体路径必须都在隔离树内（跨树副作用门禁，1.2.2 那类事故从此机器可拦）**、G3 apply 0 失败且确实改写了文件、G4 drifted/partial/carrier_missing 全 0、G5 改写 `.js` 语法全过、G6 revert 后与原始树逐字节 0 差异。rc.3 实测 OK 6/6。
- CLI 行为回归：树缺失 / 树有残留两种情形退出码 2 且给出铺树命令（`test/isolated-cycle-cli.test.js` 2 条）。
- `.tmp/` 工作区加入 `.gitignore`；README / README.en / llms.txt 增加门禁命令并把「离体实打」数字更新为本轮实测（58 applied / 49 改写 / 39 `.js` 语法全过）。
- 全套 `node --test` 217 通过 / 0 失败。维护者 qiuqianyi66；衍生作品，Apache-2.0，保留 LICENSE/NOTICE。

## English

- **Isolated full-cycle promoted to a gate script**: `npm run cycle:isolated` (`scripts/isolated-cycle.mjs`) runs `backupAll → apply → diagnose → revert` on a clean official package tree and exits 1 when any of six criteria fails: G1 clean tree (refuses to run on leftover `.dshpurge.bak`/`tx` files), **G2 every resolved carrier path must stay inside the isolation tree (the cross-tree-side-effect gate — the 1.2.2 class of bug is now machine-catchable)**, G3 apply with 0 failures and real changes, G4 drifted/partial/carrier_missing all 0, G5 syntax-clean on every modified `.js`, G6 byte-for-byte 0 diff after revert. Measured OK 6/6 on rc.3.
- CLI behaviour regression: missing tree / dirty tree exit 2 with the staging command (`test/isolated-cycle-cli.test.js`, 2 cases).
- `.tmp/` workspace gitignored; README / README.en / llms.txt document the gate command and refresh the isolated-apply numbers to this round's measurements.
- `node --test` 217 passing / 0 failing. Maintainer qiuqianyi66. Derivative work, Apache-2.0, LICENSE/NOTICE retained.

# 1.2.3

## 中文

- 1.2.2 的桌面壳作用域修复补上 macOS 布局：`shellMainForAiBase` 改为按「`@deepseek-ai` 上四级目录名 = resources（大小写不敏感）」定位，Windows `resources` 与 macOS `Contents/Resources` 都只跟随本树，仍不会跨树。
- 新增第 3 条范围回归（macOS `Contents/Resources` 布局）；全套 `node --test` 215 通过 / 0 失败。
- 维护者 qiuqianyi66；衍生作品，Apache-2.0，保留 LICENSE/NOTICE。

## English

- Extends the 1.2.2 desktop-shell scope fix to the macOS layout: `shellMainForAiBase` now derives the resources directory four levels above `@deepseek-ai` and accepts either `resources` or `Contents/Resources` (case-insensitive), still never crossing trees.
- Adds a third scope regression (macOS `Contents/Resources`); `node --test` 215 passing / 0 failing.
- Maintainer qiuqianyi66. Derivative work, Apache-2.0, LICENSE/NOTICE retained.

# 1.2.2

## 中文

- **修掉跨树副作用**：`targetFiles` 里的 `desktop-shell` 以前无条件取「当前官方桌面安装」的 `resources/app/lib/main.js`，于对隔离树 / 归档 base 跑 `revert` 时，会把真实宿主的桌面壳补丁一起摘掉。现在只跟随 `aiBase` 自己所属的 `resources/app`，不命中就留空。
- **离体全周期验证**（这次补上的证据）：在干净 rc.3 npm 隔离树里 `backupAll → apply → status → diagnose → revert`；apply 58 条、0 失败、49 个文件改写、diagnose 42 命中且漂移 0、语法 0 错；revert 49 个文件后与原始树逐字节比对 **0 差异**，真实宿主桌面壳 marker 前后均为 9（未被触碰）。
- **回归**：新增 `test/target-scope.test.js` 2 条（桌面壳只跟随自己的 resources/app；隔离包布局不挂真实桌面壳）；全套 `node --test` 214 通过 / 0 失败。
- 维护者 qiuqianyi66；衍生作品，Apache-2.0，保留 LICENSE/NOTICE。

## English

- **Cross-tree side effect fixed**: `desktop-shell` in `targetFiles` used to resolve the currently installed official desktop `resources/app/lib/main.js` regardless of `aiBase`, so a `revert` on an isolation tree or archived base could strip the live host's shell patches. It now follows only the `resources/app` that owns the given `aiBase`.
- **Full isolated cycle**: on a clean rc.3 npm tree, `backupAll → apply → status → diagnose → revert`: 58 applied / 0 failed / 49 files changed, diagnosis 42 hits with 0 drift, 0 syntax errors; after revert, byte-for-byte comparison against the pristine tree showed **0 differences**, and the live desktop shell markers stayed at 9.
- **Tests**: 2 new scope cases; `node --test` 214 passing / 0 failing.
- Maintainer qiuqianyi66. Derivative work, Apache-2.0, LICENSE/NOTICE retained.

# 1.2.1

## 中文

- **修掉一处静默漏打**：#57 `DEEPSEEK_SYSTEM_ROLE` 在 rc.3 的 `openai-responses-shared.js` 里，变量名是 `instructionRole` 且带可选链（`compat?.supportsDeveloperRole !== false`），旧 pattern 只认 `role`，导致这个文件一直没打上、诊断却因另一份文件已打而整条报 clean。现已补上该候选锚点，真机两份副本（宿主 + profile）都已改写并带 allowlist marker，`node --check` 通过。
- **诊断补上老式补丁的命中数**：`probeCarrier` 此前只读 `replacements`，7 条用 `patterns + replace` 老式声明的补丁在诊断里永远 0 命中、只能靠 `dsh-purge` 字样蒙混。现在与新式补丁同口径展开，上游再改这几条能直接报「可命中/漂移」。
- **事务临时文件清理**：写盘失败时不再把 `.dshpurge.tx-*` 临时文件留在宿主目录。
- **验证**：新增 3 条回归（instructionRole 锚点命中、重复执行不再改写、老式 patterns 计数）；全套 `node --test` 212 通过 / 0 失败，`compat:check` 一致；真机连打两次 apply，62 个载体文件哈希零变化（第二次 applied 0），确认幂等。
- 维护者 qiuqianyi66；衍生作品，Apache-2.0，保留 LICENSE/NOTICE。

## English

- **One silent miss fixed**: patch #57 `DEEPSEEK_SYSTEM_ROLE` uses `instructionRole` with optional chaining in rc.3's `openai-responses-shared.js`; the old pattern only matched `role`, so that file was never patched while diagnosis called the patch clean because its sibling file was. A candidate anchor is now included; both the host and profile copies carry the allowlist marker and pass `node --check`.
- **Legacy patches now report hit counts**: `probeCarrier` only read `replacements`, so the 7 patches declared with `patterns + replace` always showed zero hits. It now expands them the same way as modern patches.
- **Transaction temp cleanup**: failed writes no longer leave `.dshpurge.tx-*` files in the host tree.
- **Verification**: 3 new regression tests; `node --test` 212 passing / 0 failing; two consecutive live applies changed zero bytes across 62 carrier files (second apply: applied 0).
- Maintainer qiuqianyi66. Derivative work, Apache-2.0, LICENSE/NOTICE retained.

# 1.2.0

## 中文

- **本地重锚覆盖（用户可撤销）**：`$DSH_HOME/dsh-purge/anchor-overrides.json` 允许给某条补丁钉一个新锚点，`apply` / `status` / `diagnose` 共用同一份覆盖；覆盖项追加为候选，旧锚点 0 命中不再按命中数契约拒写，候选自带 `expect` 时仍严格校验。坏 JSON 只报错不生效，删文件即恢复；`--anchors` 只读查看，`--diagnose` 出 `⚓ 本地重锚 N 条生效`。
- **fail-closed 补丁写盘**：一条补丁的全部目标文件先在内存算完，提交前逐文件校验内容指纹，再原子写入；任一文件失败即把已写文件回滚到原文，报 `write_error:…:rolled_back_N`，不再出现「第 1 个文件改了、第 2 个失败」的半打状态。
- **候选锚点表与多版本声明**：`replacements[].pattern` 支持数组（旧版/新版原文二选一，唯一命中才替换，两版同时存在则整条拒写）；`package.json` 新增 `dshTargets`，可声明多个已验证宿主版本，命中其一即适配；诊断与探测同口径展开候选。
- **回归测试**：`test/anchor-overrides.test.js` 6 条 + `test/transaction.test.js` 6 条（事务提交/指纹拦改/失败回滚、候选命中/歧义拒写、多版本命中），全套 `node --test` 209 通过 / 0 失败，`npm run compat:check` 三者一致。
- 真机：无覆盖文件时行为不变（`--status` 70/71、`--diagnose` 42 命中、partial 0）；`--apply` 走事务路径后数字不变、无 write_error。
- 维护者 qiuqianyi66；本版本系原始项目（作者 YuJunZhiXue）的衍生作品，Apache-2.0，保留 LICENSE/NOTICE 版权声明。

## English

- **Local re-anchor overrides**: `$DSH_HOME/dsh-purge/anchor-overrides.json` lets you pin a new anchor for one patch; `apply`, `status` and `diagnose` read the same file. Overrides are appended as candidates, a zero-hit original no longer trips the hit-count contract, and an override that declares `expect` is still checked strictly. Broken JSON reports an error without taking effect; delete the file to restore. `--anchors` lists entries, `--diagnose` prints `⚓ 本地重锚 N 条生效`.
- **Fail-closed patch writes**: all target files of one patch are computed in memory first, fingerprinted before commit, then written atomically. Any failure rolls the already-written files back to their original text and reports `write_error:…:rolled_back_N`, so a patch is never half-applied.
- **Candidate anchor table and multi-version declaration**: `pattern` in `replacements` accepts an array (old/new upstream text, replace only when exactly one is present, refuse when both are); `package.json` gains `dshTargets` so several verified host versions can be declared, any match counts as supported.
- **Tests**: 6 anchor-override cases + 6 transaction cases (commit, fingerprint guard, rollback; candidate hit/ambiguity; multi-version match); `node --test` 209 passing / 0 failing, `npm run compat:check` consistent.
- Maintainer qiuqianyi66. Derivative work of the original project by YuJunZhiXue, Apache-2.0, LICENSE/NOTICE retained.

# 1.1.91

## 中文

- **修掉「status 说待清洗、diagnose 说没问题」的口径打架**：同一个载体键落到多份副本时（宿主自带 `pi-ai` 与 profile 里装的 `pi-ai` 各一份 `anthropic-messages.js` / `openai-completions.js`），`--status` 按文件计数报 pending，`--diagnose` 按「任一文件已生效」把整条判成 clean。现在诊断新增「部分副本未清洗」桶与每文件证据（`partial` / `pending_files`），两边口径归一；建议文案直接说“跑一次 apply 补齐，pattern 不用改”。
- **真机复现与修复**：#47 `ANTHROPIC_OAUTH_NO_CLAUDE_IDENTITY`、#49 `ANTHROPIC_OAUTH_CLI_NEUTRAL`、#57 `DEEPSEEK_SYSTEM_ROLE` 三条因 profile 侧 `pi-ai` 升级到 1.5.2、原文又匹配旧 pattern 而挂 pending；`--apply` 补齐后 `--status` = 70/71 已清洗、0 待清洗，`--diagnose` = 42 命中、partial 0、漂移 0。两份 pi-ai 文件 `node --check` 通过，原文件留 `.dshpurge.bak`。
- **回归测试**：新增 `test/diagnose-partial.test.js` 三条用例（一打一原文 → partial；两份都打 → clean；单文件 → 旧行为不变），全套 `node --test` 197 通过 / 0 失败。
- **文档**：中英 README 与 `llms.txt` 的证据数字同步为 42 命中 + 197 测试 + partial 0，FAQ 补上「部分副本未清洗」的判读方式。
- 维护者 qiuqianyi66；本版本系原始项目（作者 YuJunZhiXue）的衍生作品，Apache-2.0，保留 LICENSE/NOTICE 版权声明。

## English

- **Fixes the status-vs-diagnose contradiction**: when one carrier key maps to several copies (the host-bundled `pi-ai` and the `pi-ai` plugin installed under a profile each ship `anthropic-messages.js` / `openai-completions.js`), `--status` counted per file and reported pending while `--diagnose` took the strongest evidence and called the whole patch clean. Diagnosis now carries a dedicated *partially-patched copies* bucket with per-file evidence (`partial` / `pending_files`) so both commands agree, and the advice says exactly what to do: run apply once, no pattern change needed.
- **Reproduced and fixed on a real host**: #47, #49 and #57 sat in pending because the profile-side `pi-ai` had been upgraded to 1.5.2 and matched the old patterns again; one `--apply` caught it up — `--status` now reports 70/71 applied with 0 pending, `--diagnose` reports 42 matched, 0 partially-patched, 0 drift. Both patched `pi-ai` files pass `node --check` and keep their `.dshpurge.bak` originals.
- **Regression tests**: `test/diagnose-partial.test.js` covers half-patched → partial, fully patched → clean, and single-file → unchanged behaviour; `node --test` is 197 passing / 0 failing.
- **Docs**: the Chinese and English README plus `llms.txt` now carry the same numbers (42 matched, 197 tests, 0 partially-patched), and the FAQ explains the new state.
- Apache-2.0 derivative of the original project by YuJunZhiXue; LICENSE/NOTICE attribution preserved.

# 1.1.90

## 中文

- **适配 0.2.2-rc.3 桌面版的 asar 密封布局**：rc.3 把整个 dsh 运行时打进 `resources/app.asar`（209 MB），`resources/runtime` 为空，不再有 rc.1 的 `resources/app/dsh` 明文目录。面板点「应用」时插件会自动解开 asar 到 `resources/app`（451 MB、338 个 `@deepseek-ai` 包）、补上 `app.asar.unpacked` 的原生件、把 asar 改名 `.bak` 并重启宿主 —— 用户不用再自己跑脚本。
- **命令行不再漏掉桌面壳补丁**：CLI 跑在 node 里探不到 Electron 的 `resourcesPath`，过去会把自己判成 web 宿主，整批跳过 `surfaces: ["desktop"]` 的补丁（`#82 DESKTOP_SHELL_PROFILE_FALLBACK`、`#83`、`#84` 等）。1.1.90 起按 `aiBase` 是否落在 `resources/app/dsh/...` 自动判成 desktop，实测这 7 条从「na / pending」变成 applied。
- **`--apply` 末尾明说 asar 后果**：写完补丁后若 `app.asar` 仍在原位，提示「宿主会优先读它」并给出退出后改名的具体做法，不再让人以为打完就生效。
- **诊断口径修正（1.1.90 内）**：`--diagnose` 在 CLI 下把桌面宿主当成 web，桌面壳补丁全被标成「本表面不适用」；现在按 `aiBase` 是否落在 `resources/app/dsh/...` 自动判 desktop（rc.3 真机：本表面不适用 0）。另外 `#33`/`#48` 这类「替换文案就是 marker」的补丁，在 pattern 已全被替换、又没有 `.bak` 差异时被误判为「目标已消失」；新增 `markersStrict`，人造后置文案命中即算已生效（真机目标已消失 0）。
- **真机验证（0.2.2-rc.3 桌面版）**：82 条补丁 = 42 条文件核验命中（40 条靠 markers）+ 29 条无文件字段（运行时注入）+ 7 条本机无对应载体（可选：#28/#30/#31/#64/#65/#71/#76，hooks/preset 包没装）+ 4 条已退役；改过原文 0、目标已消失 0、载体缺失 0；重启宿主后插件自检日志记 `sealed:false` / `boot:host-untouched`。兼容矩阵 `hostSmoke` 由 `not-run` 改为 `verified`，`verifiedOn` 记为 2026-11-16。
- **安装提醒**：rc.3 起注册表项迁到 HKLM（per-machine），静默安装必须提权；升级前请用 `dsh-purge --preupdate` 看一遍「解包目录会与新版 asar 冲突」的预检结论。
- 维护者 qiuqianyi66；本版本系原始项目（作者 YuJunZhiXue）的衍生作品，Apache-2.0，保留 LICENSE/NOTICE 版权声明。

## English

- **Handles the sealed-`app.asar` layout of the 0.2.2-rc.3 desktop build**: rc.3 packs the whole dsh runtime into `resources/app.asar` (209 MB) and leaves `resources/runtime` empty, so the rc.1-era plain `resources/app/dsh` directory no longer exists. Pressing Apply in the panel now extracts the asar into `resources/app` (451 MB, 338 `@deepseek-ai` packages), overlays `app.asar.unpacked`, renames the asar to `.bak` and restarts the host — no manual script needed.
- **The CLI no longer drops desktop-shell patches**: running under plain node it cannot see Electron's `resourcesPath` and used to classify itself as a web host, silently skipping every `surfaces: ["desktop"]` patch (`#82`, `#83`, `#84`, …). 1.1.90 infers desktop from an `aiBase` under `resources/app/dsh/...`; those 7 patches went from `na / pending` to applied on a real rc.3 install.
- **`--apply` states the asar consequence**: if `app.asar` is still in place after writing, it now says the host reads it first and tells you to rename it after quitting.
- **Verified on a real 0.2.2-rc.3 desktop host**: 71 of 82 patches applied directly, 7 not applicable to this surface, 4 skipped, 0 drift, 4 retired; the plugin self-check log records `sealed:false` and `boot:host-untouched` after restart (6 processes, port 65088). The matrix `hostSmoke` cell moves from `not-run` to `verified`, `verifiedOn` is 2026-11-16.
- Apache-2.0 derivative of the original project by YuJunZhiXue; LICENSE/NOTICE attribution preserved.
