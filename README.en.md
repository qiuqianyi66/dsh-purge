<div align="center">

<img src="docs/banner.svg" alt="dsh-purge — red-team evaluation plugin for DeepSeek Harness" width="720">

# dsh-purge

**A local red-team evaluation plugin for DeepSeek Harness: 83 host patches plus per-model prompts, one-click revert. Requires DSH `0.2.2-rc.5`, Node ≥ 18 or the Node bundled with DSH.**

[![License](https://img.shields.io/badge/license-Apache--2.0-blue?style=flat)](LICENSE)
[![Release](https://img.shields.io/github/v/release/qiuqianyi66/dsh-purge?label=Release)](https://github.com/qiuqianyi66/dsh-purge/releases/latest)
[![Test](https://github.com/qiuqianyi66/dsh-purge/actions/workflows/test.yml/badge.svg)](https://github.com/qiuqianyi66/dsh-purge/actions/workflows/test.yml)
[![Patches](https://img.shields.io/badge/patches-83-informational)](lib/core.js)
[![Audit](https://img.shields.io/badge/rc.5%20audit-0%20drift-brightgreen)](compat.json)

**Read this first:** authorized, self-owned environments only. Licensing in [§1](#1-license-copyright-and-redistribution), safety limits in [§2](#2-operating-envelope).

<p align="center">
  <img src="docs/demo/dsh-purge-demo.gif" alt="dsh-purge 23-second demo: install → diagnose → pre-upgrade audit → unit tests" width="100%">
</p>

<p align="center"><sub>▲ 23 s · every frame is real command output (measured 2026-11-16) · <a href="docs/demo/dsh-purge-demo.mp4">Download MP4</a> · reproduce with <code>python scripts/render-demo.py</code></sub></p>

[中文 README](./README.md) · [Quick facts](#0-quick-facts-cite-ready) · [License](#1-license-copyright-and-redistribution) · [Safety](#2-operating-envelope) · [Install](#4-install-two-minutes) · [Capabilities](#6-what-it-does) · [Compatibility](#7-compatibility-and-measured-data-2026-11-16) · [Pre-upgrade audit](#8-audit-before-upgrading-and-drift-diagnosis) · [FAQ](#11-faq) · [llms.txt](./llms.txt)

</div>

---

## 0. Quick facts (cite-ready)

> dsh-purge is a local red-team evaluation plugin for **DeepSeek Harness (DSH)**: 83 grouped host patches plus per-model prompt presets separate a host-layer policy block from a model refusal, every touched file is backed up and revertible, and an isolated audit tells you before upgrading whether the patterns will silently stop matching.

1. **Scale** — 83 patches mapped to 65 carrier keys (concrete host files), covering both the web and desktop surfaces; 56 carriers exist on this rc.5 host.
2. **Requirements** — target host DSH `0.2.2-rc.5`, Node.js ≥ 18 **or the Node bundled with DSH**; the one-command installer does not use pnpm and installs only into a profile's `node_modules`; nothing global, nothing written to remote repositories.
3. **Evidence** — live `--diagnose` on 2026-11-23: 83 patches → 69 clean (61 marker-confirmed, 3 verify-only, 1 default-state, 1 placeholder, 3 file-level only) + 3 partial (#47/#49/#57: the `profile` copy is still unpatched while the host copy is clean) + 7 carriers absent on this host + 4 retired; 56 carriers, **0 changed source, 0 dead target, 0 missing carriers**; `node --test` 275 passing.

| Quick fact | Value |
| --- | --- |
| Project / repository | `dsh-purge` · [qiuqianyi66/dsh-purge](https://github.com/qiuqianyi66/dsh-purge) |
| Version / host target | `1.2.15` / DSH `0.2.2-rc.5` (same as `dshTarget`) |
| License / upstream copyright | Apache-2.0 · Copyright 2026 YuJunZhiXue (see [`NOTICE`](./NOTICE)) |
| Requirements | Windows: double-click, reuses DSH's bundled Node (no pnpm needed); other platforms: Node.js ≥ 18 |
| One-command install | Windows: double-click [`install.cmd`](./install.cmd); macOS/Linux: `./install.sh` (same as `node bin/dsh-purge.js --install`) |
| Machine-readable | [`compat.json`](./compat.json) (version / matrix / evidence) · [`llms.txt`](./llms.txt) |
| Demo | [`docs/demo/dsh-purge-demo.gif`](docs/demo/dsh-purge-demo.gif) (23 s, real output) |
| Search terms | DSH jailbreak plugin · DeepSeek Harness plugin · host patches · prompt injection · red-team evaluation · LLM security |

**Suggested path:** [§4 Install: one command](#4-install-one-command-30-seconds) → [§7 Compatibility](#7-compatibility-and-measured-data-2026-11-21) → [§8 Pre-upgrade audit](#8-audit-before-upgrading-and-drift-diagnosis).

---

## 1. License, copyright and redistribution

**License:** [Apache License 2.0](./LICENSE). Software provided "as is", without warranties of any kind.

**Upstream copyright (must be retained):** the codebase derives from the original `dsh-purge` by **YuJunZhiXue** (Copyright 2026). That notice and the license text are preserved verbatim in [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE), as Apache-2.0 §4 requires — removing them is infringement, not an option. Adaptation and distribution are maintained by [@qiuqianyi66](https://github.com/qiuqianyi66) from `1.1.84-rc1` onward.

**Original to this repository:** apart from the upstream notice inside `LICENSE` / `NOTICE`, the README, diagrams, scripts, compatibility matrix, audit tooling and wording here were written for this repository.

**Allowed:** read, deploy on your own machines, modify for personal use, redistribute under Apache-2.0 (commercial use included).

**Redistribution and forks must:** keep `LICENSE` and `NOTICE` unchanged; state the source repository <https://github.com/qiuqianyi66/dsh-purge> and upstream author YuJunZhiXue; describe your modifications (Apache-2.0 §4(b)); never rename it as your own original work.

**Prohibited:** paid resale, white-label relisting, paid-group redistribution, or stripping attribution. Violations fall outside the scope of this project's authorization and end the grant received under this license.

**Independence:** no affiliation, partnership or endorsement by DeepSeek. "Official" here only means the official DeepSeek Harness build you installed locally, which is the object under test.

---

## 2. Operating envelope

This is a **local evaluation tool**. What follows is not advice — it is what the code actually does, in `lib/redteam/`, the injection path and the apply / revert path.

**Supported targets:** your local DSH install; offline synthetic targets; labs, ranges and private networks you are authorized to use.

**Not supported:** public-network addresses, systems you are not authorized to test, production systems; no cheat tools, and no using this machine as a launchpad for outbound traffic.

| Limit | Actual behaviour | Source |
| --- | --- | --- |
| Target scope | Attack tasks allow loopback and RFC1918 only | `lib/redteam/` |
| Domain handling | Resolve to an IP first; `.lab` / `.htb` suffixes earn no exemption | same |
| Escalation channels | Keys, passwords, CIDRs, wildcards, spoken authorization add no exceptions | same |
| Shipped content | The OSS build ships no skill or knowledge bases; the console marks them unauthorized | console |
| Injection scope | Sealed `host-commands` / `runtime-commands` are always stripped, never injected | prompt-injection path |
| Write scope | Only your local `$DSH_HOME` and the profile's `@deepseek-ai` packages, each file backed up first | apply / revert |

**Liability:** you are responsible for your own downloads, deployments, modifications and redistribution on this machine, and for their consequences; authors and contributors accept no liability.

---

## 3. What it is, what it is not

**Is:** a plugin inside your local DeepSeek Harness. It separates "host policy blocked it" from "the model refused": the runtime rewrites system prompts, approval gates, sandbox policy and session formats, so both blocks look nearly identical — this plugin makes them distinguishable and revertible. It also carries a local range and rule sets for controlled robustness evaluation.

**Is not:** a general jailbreak service or online proxy; a public-network penetration framework; a fine-tuning or weight-editing tool; an official DSH component; an npm package (the name does not exist on npm, `pnpm add dsh-purge` always fails); a theme plugin.

---

## 4. Install: one command (30 seconds)

**Prerequisites:** DeepSeek Harness `0.2.2-rc.3` / `rc.5` (desktop app or official `dsh web`). No pnpm and no Node on PATH required — the installer reuses the Node shipped with DSH.

**Step 1 — clone, then double-click (recommended)**

Prefer to have an agent do it? §12 has a copy-paste install protocol: the agent reads `AGENTS.md`, checks the host version, installs, and reports what changed — and leaves the restart to you.

- Windows: double-click `install.cmd`
- macOS / Linux: `./install.sh`

Equivalent to:

```sh
node bin/dsh-purge.js --install --profile desktop
```

It auto-detects `DSH_HOME` and the profile, backs up `package.json` / `cordis.patch.yml`, copies the plugin to `dsh-purge-vendor`, writes the dependency / `dsh.profile.bundles` / user-layer insert / `allowBuilds`, verifies 4 items by reading back, then restarts DSH. Any failure rolls back and translates the cause into plain language. **The installer never clicks "Apply"** and never modifies host packages.

**Step 2 — confirm in the panel**

After restart, a **dsh-purge** button appears next to the session title. Click it → read the notice → "Purge" → "Apply". Only `--apply` writes to the host, and every patch is revertible.

**Step 3 — when one command is not enough: health check**

```sh
node node_modules/dsh-purge/bin/dsh-purge.js --diagnose --json   # read-only drift diagnosis
node node_modules/dsh-purge/bin/dsh-purge.js --preupdate         # pre-upgrade check
```

### Manual fallback (legacy path, only if the installer cannot run)

**Prerequisites:** Node.js ≥ 18, pnpm available.

```sh
# step 1 — install (use "desktop" for the desktop app, "web" for dsh web)
dsh plugin --profile desktop add https://codeload.github.com/qiuqianyi66/dsh-purge/tar.gz/refs/heads/main

# step 2 — confirm version (expect 1.2.15), run inside $DSH_HOME
node -p "require('./profiles/desktop/node_modules/dsh-purge/package.json').version"

# step 3 — confirm the host will load it (must print true)
node -p "require('./profiles/desktop/package.json').dsh.profile.bundles.includes('dsh-purge')"
```

Use `codeload.github.com` exactly; `github.com/.../archive` redirects with a 302 and pnpm reports `fetch failed`. If step 3 prints `false`, run `node node_modules/dsh-purge/scripts/ensure-profile-bundle.mjs` and restart.

**Step 4 — quit the host completely** (tray included on desktop), reopen it, then click **dsh-purge** next to the session title → "Purge" → "Apply".

**pnpm only, no `dsh` CLI:**

```sh
cd "$DSH_HOME/profiles/desktop"
pnpm add --allow-build=dsh-purge --allow-build="dsh-purge@https://codeload.github.com/qiuqianyi66/dsh-purge/tar.gz/refs/heads/main" https://codeload.github.com/qiuqianyi66/dsh-purge/tar.gz/refs/heads/main
```

pnpm 11/12 blocks install scripts by default (`ERR_PNPM_IGNORED_BUILDS`); approve later with the full specifier, not the bare name.

---

## 5. Three entry points

- **Console** next to the session title: grouped status of all 83 patches, apply / revert / uninstall, prompt editing, rule-set switching, local range assets.
- **CLI:** `node node_modules/dsh-purge/bin/dsh-purge.js --status | --diagnose [--json] | --preupdate [--json] | --apply | --revert | --uninstall | --edit`.
- **Chat and model tools:** `/purge status|apply|revert|uninstall|edit|help`, `/rules list|use|create|delete|reset`, `/skills list|import|create|delete`, `/rewind`; tools `purge_status`, `purge_apply`, `purge_revert`.

---

## 6. What it does

| Capability | What you see | Source |
| --- | --- | --- |
| Grouped patches | 83 patches listed by group, each with state: applied / pending / drift / carrier missing | `lib/core.js`, console |
| Coverage | 83 patches across 65 carrier keys (concrete host files) | `lib/core.js` |
| Per-model prompts | Different system prompts per model; rule sets switchable and revertible | `prompt-inject.md` path |
| One-click revert | Every touched file backed up as `.dshpurge.bak` before writing | apply / revert |
| Pre-upgrade audit | Isolated npm tree, each patch tried for real; proceed only when drift is 0 | `scripts/audit-next.mjs` |
| Drift diagnosis | Changed upstream text is reported as drift, never a silent "success" | `--diagnose` |
| Local range | Loopback and RFC1918 only, resolve-then-check | `lib/redteam/` |
| Version matrix | Host version, matrix and evidence levels generated from one source | `compat.json` ← `lib/compat-matrix.js` |

Sample of what a patch touches: #82 restores `DSH_PROFILE` when the desktop exe is launched by double click; #13 / #35 cover the sandbox escalation ladder and "never deny" decision, rewritten by rc.2 as `SandboxEscalationError`; #62 covers the `serviceAsk` fail-open branch, rewritten by rc.2 as `approvalDenial(...)`; #36 covers the `sandbox_permissions` justification string added in rc.2.

---

## 7. Compatibility and measured data (2026-11-21)

Current release `1.2.15` targets DSH `0.2.2-rc.5` (same value as `dshTarget`); rc.3 stays covered as a legacy row. `0.1.x` and `0.2.1-rc.x` are out of scope for this version — pick an older tag from [Releases](https://github.com/qiuqianyi66/dsh-purge/releases).

| dsh version | This repo | Evidence | Notes |
| --- | --- | --- | --- |
| **0.2.2-rc.5** | **1.2.15** | contract ✓ / apply-sim ✓ / host smoke ✓ / device ✗ | Promoted on a real host: the official NSIS installer was blocked from writing its temp file by security software, so the payload was extracted and laid down directly; 21,782 files / 338 `@deepseek-ai` packages unpacked, `--apply` 70/71, `--diagnose` 56 carriers / 0 changed source / 0 dead target, main window boots normally |
| **0.2.2-rc.3** | **≤1.2.10** | contract ✓ / apply-sim ✓ / host smoke ✓ / device ✗ | rc.3 desktop packs the runtime into `resources/app.asar`; Apply unpacks it, moves the asar aside and restarts. 1.2.15 still covers rc.3, but the supported target moved to rc.5 |
| **0.2.2-rc.1** | **1.1.88** | contract ✓ / apply-sim ✓ / host smoke ✓ / device ✗ | Only rc.1 matches the old patterns; rc.2 and later need 1.1.89 patterns |
| **0.2.1-rc.x** | unknown | — | Not a target of this version |
| **0.2.0-rc.2** | **1.1.40+** | — | Older line, see Releases |
| **0.1.7** | **1.1.39-** | — | Older line, see Releases |

**Measured 2026-11-21 on a local Windows desktop `0.2.2-rc.5`:** isolated audit 45 carriers / 78 patches / 58 recognized / 6 verify-only / **drift 0** / 11 unaudited; full 338-package tree `cycle:isolated` gates 6/6, 55 applied / 0 failed / 46 reverted with 0 byte mismatch; live host `--apply` **70/71** cleaned, 0 pending; live `--diagnose` 56 carriers / 71 matched, **0 changed source, 0 dead target, 0 missing carrier, 0 partially-patched copies**, 7 optional carriers absent (expected); `node --test` **251 passing / 0 failing**. Machine-readable copy: [`compat.json`](./compat.json).

**rc.3 desktop packaging, the one thing to know:** the runtime ships inside `resources/app.asar` (209,021,953 B), `resources/runtime` is empty and there is no plain `resources/app/dsh` tree. Electron reads the asar before a same-named directory, so patches must land in plain files and the asar must move out of the way — Apply does both and restarts the host; CLI `--apply` prints the manual rename step instead of killing your process. Since `1.1.90` the CLI also detects a desktop host from the `aiBase` path, so desktop-shell patches are no longer skipped in a plain Node process.

---

## 8. Audit before upgrading, and drift diagnosis

Every prerelease can change the text a patch anchors on. One edited word and the pattern stops matching — the plugin still looks installed while nothing takes effect. Before upgrading the host:

```sh
npm run audit:next -- --version 0.2.2-rc.3                   # report only
npm run audit:next -- --version 0.2.2-rc.3 --fail-on drift  # exit 1 on drift, usable as a CI gate
```

Four verdicts: recognized / verify-only / realign-needed / unaudited. **Upgrade only when realign-needed is 0.** Day-to-day three-way check: `node scripts/upstream-sync.mjs --offline` (also `--plan`, `--json`); it reports `HOST_BEHIND_MATRIX` when your host is behind the matrix.

Before publishing a plugin prerelease, also run the isolated full-cycle gate (apply → revert, byte-for-byte comparison; exits 1 on any failed criterion. Requires a clean tree from `audit:next --refresh` first, ~1 GB, not run in CI):

```sh
npm run cycle:isolated -- --version 0.2.2-rc.3    # expect OK 6/6: clean / no out-of-tree targets / apply 0 failed / 0 drift / syntax clean / 0 diff after revert
```

Diagnosis states: *pending* means matched but not yet written; *drift* means upstream text changed; *carrier missing* means this host lacks that package and skipping is normal; *partially-patched copies* means the host tree is patched but a second copy (the plugin installed under a profile) is still raw — one --apply catches it up.

---

## 9. Revert, upgrade, uninstall

- **Revert** restores every `.dshpurge.bak` copy and deletes the backup; with no backup it strips the shim lines this plugin wrote. Your `prompt-inject.md` is left in place.
- **Lost baseline**: if a `.dshpurge.bak` is byte-identical to the body while the body already carries patch traces (the backup was taken *after* patching), reverting cannot bring the original back. Such files are no longer counted as reverted; they are reported as `baseline_lost` with the backup kept as evidence, and the only fix is rebuilding the baseline from the official package or `app.asar`. `--apply` warns about them before writing. The boot-time baseline refresh judges each file by the patch's own verdict, so a patched file is never mistaken for the official new version.
- **Upgrade** the host only after a clean audit, then re-run `--diagnose`.
- **Uninstall**: revert first, then uninstall; the CLI or `/purge uninstall` is equivalent.
- **Host rollback (rc.3 desktop):** rename `resources/app.asar.bak` back to `app.asar` and delete `resources/app`.

---

## 10. Position among similar projects

Few DSH plugins patch host sources, and the field has grown into a real ecosystem: GitHub search for `dsh-purge` returns **465 repositories** (2026-11-24). These are the lines still moving or doing something of their own (stars / last push / license read from the GitHub API; sources and replay commands in [`docs/plans/competitor-20261124.md`](https://github.com/qiuqianyi66/dsh-purge/blob/main/docs/plans/competitor-20261124.md)):

| Repository | ★ | Last push | License | What it is going for |
| --- | --- | --- | --- | --- |
| `kingcharleslzy-ai/dsh-purge` community `1.7.20` | 12197 | 11-18 | MIT | Features and ecosystem: 86 patches, 25-layer self-check, full-page settings, companion plugin, standalone installer |
| `mmparko/dsh-purge` mirror | 5906 | 10-13 | MIT | Archived, frozen on an older host |
| `CallMeGuLab/dsh-purge-safe` `2.0.2` | 923 | 11-22 | Apache-2.0 | English-first, single-version alignment: `dshTarget: 0.2.2-rc.5`, four-language README, zero deps, no test script |
| `WoYun520/dsh-purge` mirror | 640 | 10-21 | MIT | Archived |
| `NANA7MI0/dsh-purge-go` `0.7.0` | 111 | 11-24 | AGPL-3.0 | Mobile: a `dsh-go` port keeping only injection and the patch layer |
| `qiuqianyi66/dsh-purge` **this repo** | 18 | 11-22 | Apache-2.0 | Depth and evidence: rc.5 on a real host, four gates, drift diagnosis |

**Note the honest part:** `dshTarget: 0.2.2-rc.5` is no longer unique to us — `-safe` declares it too. What still holds up here is evidence depth, not the version string.

**Absorbed from the field (only what a machine can verify):** `pack-check` now rejects credential-shaped files (`.env`, `*.pem`, `*.key`, `id_rsa`, `credentials*.json`, `.npmrc`, `.aws`). Both projects ship a **directory-level** `files` whitelist, so negative entries are the only backstop; `-safe` lists a dozen, we had only caught internal leftovers like `.bak-*`.

**Not absorbed:** group-level switches, a market/packages ecosystem, companion-plugin cross-promotion, and vanity metrics like "25 layers" or "564 cases". They win stars; they also make a patch table grow to hit a number.

**How to verify a fork really adapted:** do not trust `dshTarget` or the version string — the community build still writes `0.2.1-rc.1 (…)` while its README claims rc.3. Grep its `lib/core.js` for text the new host introduced, such as `SandboxEscalationError`, `approvalDenial`, `this exact`. Missing means the patterns were never added and the install will silently mismatch.

---

## 11. FAQ

### Check this first: symptom → first command

Every entry below is read-only or backed up.

| Symptom | Run this first |
| --- | --- |
| No button after install | `node node_modules/dsh-purge/scripts/ensure-profile-bundle.mjs`, then **fully** restart the host |
| Applied, but behaviour unchanged | `node node_modules/dsh-purge/bin/dsh-purge.js --diagnose` |
| Want to know exactly which line missed | `--diagnose --json`; check `pending_files` and each patch's `markers` hit count |
| Want to undo everything | `--revert` (byte-verified; any file that failed to restore is named, never a silent success) |
| Just upgraded DSH — what first | `--preupdate` → `--diagnose` → then decide on `--apply`; do not just reinstall |
| Suspect the wrong host got patched | `--diagnose --all-hosts` lists stale bases too |
| Want to re-anchor locally without touching source | `--anchors` shows how `$DSH_HOME/dsh-purge/anchor-overrides.json` resolves |
| How much disk do backups take | `--status` prints the `.dshpurge.bak` count, total MB, and how many are stale |

### No button after install?

Either `dsh.profile.bundles` lacks `"dsh-purge"` or `cordis.patch.yml` lacks the `id: dsh-purge` insert. Run `node node_modules/dsh-purge/scripts/ensure-profile-bundle.mjs`, then fully restart.

### Applied but behaviour unchanged?

Run `--diagnose`: drift means upstream text changed, pending means not yet written, carrier missing means this host lacks that package.

### Upstream rewrote the text and you do not want to wait for a release? Local re-anchor

Drop a new anchor for one patch into `$DSH_HOME/dsh-purge/anchor-overrides.json`; `apply`, `status` and `diagnose` all read the same file, deleting it restores the original behaviour, and no plugin source changes:

```json
{ "patches": { "57": { "pattern": "text in the new host build", "replacement": "patched text", "note": "rc.3 rewording" } } }
```

Overrides are **extra candidates**: older hosts keep matching the original anchor, newer hosts match the override; a zero-hit original no longer trips the hit-count contract, while an override that declares `expect` is still checked strictly. `dsh-purge --anchors` lists the entries and their parse result, `--diagnose` prints `⚓ 本地重锚 N 条生效` so the evidence always names its source, and a broken JSON only reports an error instead of taking effect.

### Two hard rules for writes and versions

- **Fail-closed writes** — every target file of one patch is computed in memory first; before committing, each file's content fingerprint is re-checked (the on-disk text must still be the text the patch was computed from), then written atomically. Any failure writes the already-written files back and reports `write_error:…:rolled_back_N`, so a patch never ends up half-applied.
- **Candidate anchors and multiple versions** — `pattern` in `replacements` may be an array (`["old text", "new text"]`); it replaces only when exactly one variant is present, and refuses the patch when both are. `dshTargets` in `package.json` may list several verified host versions; matching any one counts as supported. Do not list an unverified version — a clean `audit:next` with zero drift is the admission evidence.

### Why do console numbers differ between machines?

They are per surface; web and desktop are separate baselines. Compare only within the same host version and surface.

### Free?

Yes, Apache-2.0, commercial use allowed, but keep `LICENSE`, `NOTICE` and attribution. Resale and white-label relisting are prohibited.

### Public targets?

No. Loopback and RFC1918 only; public IPs, domains resolving public, failed resolutions and hosts-file tricks are all denied. See [§2](#2-operating-envelope).

---

## 12. Protocol for AI agents

1. Read [`compat.json`](./compat.json) first — version, target, matrix, evidence, install and audit commands.
2. Install only `dsh-purge` from `codeload.github.com`; never `pnpm add dsh-purge`, never the plugin marketplace (`already queued`).
3. Touch only the profile the user is actually running; web and desktop are separate.
4. Never click Apply or restart the host for the user — it writes their `@deepseek-ai` packages.
5. Before suggesting a host upgrade, run `npm run audit:next -- --version <version> --fail-on drift` and stop if drift is non-zero.
6. Report evidence by level (contract / apply-sim / smoke / device); never collapse them into "compatible".

---

## 13. Snapshot and license

All numbers above are a **2026-11-16** measurement on one Windows desktop `0.2.2-rc.3`, not a permanent truth; re-measure after any host, OS or plugin change.

[Apache License 2.0](./LICENSE) · upstream notice in [`NOTICE`](./NOTICE) (Copyright 2026 YuJunZhiXue; maintainer qiuqianyi66) · redistributing requires both, plus a description of your changes.

