<div align="center">

<img src="icon.png" width="88" alt="Lv Common Logo" />

# Lv Common (小驴常用)

> **High-Frequency Content Asset Layer & Instant Cross-App Launcher for SiYuan Note**<br>
> Turn scattered code snippets, customer replies, Prompt libraries, tables, and text templates into native SiYuan block assets with metadata, provenance, and parametric evaluation.

**Current Version: v2027.1.1** ｜ [📖 Official Docs](https://docs.68298100.xyz/22-常用/22.1-常用-介绍篇) ｜ [中文说明](README.md) ｜ [Changelog](./CHANGELOG.md)

[![CI](https://github.com/xiaolv-suite/xiaolv-common/actions/workflows/ci.yml/badge.svg)](https://github.com/xiaolv-suite/xiaolv-common/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/v/tag/xiaolv-suite/xiaolv-common?label=version&sort=semver)](https://github.com/xiaolv-suite/xiaolv-common/releases)
[![SiYuan](https://img.shields.io/badge/SiYuan-%3E%3D%203.8.4-brightgreen.svg)](https://b3log.org/siyuan)
[![Docs](https://img.shields.io/badge/Docs-docs.68298100.xyz-5e59cb)](https://docs.68298100.xyz/22-常用/22.1-常用-介绍篇)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[📖 Official Docs](https://docs.68298100.xyz/22-常用/22.1-常用-介绍篇) · [⬇️ Installation](#-installation--upgrade) · [🚀 Quick Start](#-3-step-quick-start) · [🖥️ Panel Guide](#-workbench--panel-guide) · [⚙️ Settings](#-settings-reference) · [⌨️ Shortcuts](#-shortcut-reference) · [🔒 Privacy](#-data--privacy)

🔌 [Xiaolv Suite MCP Integration & Unified Spec Guide](https://github.com/xiaolv-suite/xiaolv-ecosystem-workspace/blob/master/docs/MCP-GUIDE.md)

<br/>

<img src="preview.png" alt="Lv Common Preview" width="880" />

</div>

---

## 🚀 What's New in v2027.1.1 (Persistence-Boundary Compat-Read Gate & Release Closeout Hardening)

> Follows the previous release. This 2027.1.1 closeout release for Lv Common adds a self-contained lightweight compat-read gate guarding five persistence boundaries (`state.json` with serial v1→v2 migration, `config.json`, template export bundles, cross-machine Vault snapshots and the ecosystem data-backup bundle) with fail-closed handling for future/unknown versions and quarantine callbacks; integrates the shared kernel endpoint contract (3.9 zero diff, 4.0 field-level diff); losslessly dedupes repeated CSS (`index.css` −777 B) and tightens budget baselines; syncs the kit #109 projection (unified `isHostReadOnly` checks, bounded trimming for diagnostic and audit logs); and declares the missing `postcss` test dependency alongside npm dependency updates. User Markdown, local storage formats, managed lv-kit files themselves, pins, budget thresholds and the tracked `package.zip.sha256` (keeps the `v2027.1.0` official sidecar) remain unchanged.

- **Persistence-boundary compat-read gate (PR #124)**: `src/model/compat-read-gate.ts` covers `state.json` / `config.json` / template export bundle / Vault snapshot / data-backup, wired into `migrateState`, `StorageManager.loadConfig`, `validateImport`, `importMerge`, `restoreData` and `parseLibraryConfig`; `tests/compat-read-gate.test.cjs` adds 6 real snapshot fixtures, serial v1→v2 migration, future-version fail-closed, quarantine callbacks and zero-side-effect loader checks.
- **Kernel endpoint contract (PR #121)**: adds `scripts/kernel-contract-probe.cjs`, `tests/kernel-endpoint-contract.test.cjs` and the shared `siyuan-api-contract.json` fixture.
- **CSS slim-down and budget (PR #122)**: losslessly dedupes repeated CSS (`index.css` 500,491 → 499,714 B) and ratchets `dist/index.js` / `dist/index.css` baselines from measured builds while preserving >80KB headroom in `hardBytes`.
- **Kit projection and dependencies (PR #123 / #100 / #120)**: syncs root #109 T-W3-13 PR2 (`lv-notice-kit` read-only checks unified; `lv-kernel-mcp` / `lv-secret-host` / `ecosystem-bridge-kit` logs use bounded trimming); declares the `postcss` test dependency and updates npm dependencies.
- **Version & verification**: `package.json` / `plugin.json` / `src/constants.ts`, 2 test literals, bilingual READMEs, `CHANGELOG.md`, `docs/CURRENT-STATUS.md` and the new release notes / change log are synced to `2027.1.1`; `pnpm check`, `check:errors`, `scan`, full `pnpm test`, `build`, `check:budget`, `check:package`, `check:changelog`, `repro:audit`, `check-redlines`, `test:ui` and `test:a11y` are recorded in `docs/CURRENT-STATUS.md`; final artifacts follow the actual `v2027.1.1` tag CI Release.
<details>
<summary>📜 Historical Release Notes Summary (click to expand / collapse)</summary>

- **v2027.1.0**: first-batch four primitives, B8 unknown fail-closed and SQL no-LIMIT cleanup (PR #114/#115/#117).
- **v2026.12.75**: 12.75 Stage B shared kit projection (unload flush and 60s watchdog in `lv-sync-safe-persist`; i18n label injection and pre-execute undo validation in `lv-batch-write`; error-body timeout/abort window in `lv-http`).
- **v2026.12.74**: WP2 Stage B shared kit sync (lv-ui light muted contrast deepened to `#26262eb0`; lv-notice-kit small notice typography unified to 12px; `wp2-whitelist` cleared to the remaining 4 approved exceptions).
- **v2026.12.73**: Re-release fixing the release archive layout check (`verify-archive-layout: false`, same stance as `siyuan-home`, allowing `asset/pinyin-dict.json`).
- **v2026.12.72**: Shared primitives (pinyin, read-only, HTTP/IAL, deterministic zip, WP2, sharded reliability tests); superseded by `v2026.12.73` due to the release template `asset/` check.
- **v2026.12.71**: P3 shared base and 12.71 Stage B base sync (Lv Common).
- **v2026.12.70**: Daily chunk, lossless Zopfli repack and 12.70 Stage B base sync (Lv Common).
- **v2026.12.69**: Path C main-bundle slimming and 12.69 Stage B base sync (Lv Common).
- **v2026.12.68**: Chunk export isolation, Doctor result card contrast and Stage B base sync (Lv Common).
- **v2026.12.67**: Settings accessibility, real version injection and runtime injection dedupe (Lv Common).
- **v2026.12.66**: Compass settings Doctor loop and Stage B base sync (Lv Common).
- **v2026.12.65**: README MCP guide interlink and Stage B base sync.
- **v2026.12.64**: Wave 4 mobile 44px audit tuning and Stage B base sync.
- **v2026.12.62**: Wave 4 lv-doctor diagnostics, micro-kernel canary and Stage B base.
- **v2026.12.61**: Wave 3 dialog domain split, Stage B shared base and deterministic packaging.
- **v2026.12.60**: Wave 2 trims default global hotkeys to 3 high-frequency bindings with dynamic keycap hints, direct empty-library creation, empty/whitespace config sidecar as first-run, unified shared IME guards, and Stage B 36-item shared base with `check-redlines`.
- **v2026.12.57 (2026-12-29)**: Wave 1 three named lazy chunks (`discovery` / `lexicon` / `omni`), security/budget/axe close-out, zero-data-loss uninstall (keeps `config.json` / `state.json`) and shared lv-kit / `check-redlines` sync; user Markdown, budget ceilings and shared-kit behavior unchanged.
- **v2026.12.56 (2026-12-29)**: AXE-CT-01 accessible-name fix for Embed/Ref buttons in the desktop content library pane (2 serious `label-content-name-mismatch` findings cleared; `aria-label` starts with the visible label while keeping the original description); reuses existing i18n keys and titles; budget JSON and shared kit unchanged.
- **v2026.12.52 (2026-12-28)**: completes all-notes `tag:/#tag/cat:` post-filtering; adds the read-only `lv_common` kernel MCP (metadata only; fail-closed for out-of-scope, encrypted and closed notebooks); merges npm minor/patch, GitHub Actions and siyuan 1.2.9→1.3.0 dev-dependency upgrades; budget JSON and gates unchanged.
- **v2026.12.51 (2026-12-28)**: mobile dialog/capture polish and shared lv-kit hardening sync: adds mobile/coarse-pointer dialog autofocus guards and a safe-area single-line lexicon toast, fixes the double bottom safe area and fold-bar clipping in the capture dialog on mobile, and syncs the shared lv-kit hardening projection (PR #10); budget JSON untouched.
- **v2026.12.50 (2026-12-27)**: X-04 semicolon inline shortcodes (`;` / full-width `；`) and bidirectional colon/semicolon prefix isolation, i18n fallback copy and bare-Chinese zero (5→0); version metadata and test literals synced, budget JSON and shared kit unchanged.
- **v2026.12.48 (2026-12-27)**: UI modernization pilot (equivalent cascade cleanup, single action primary color, linear icon protection and heavy-blur reduction) plus T0 real-shot fixes (mobile clipboard notice no longer squeezed, legacy surface contrast close-out), and shared lv-kit T0 sync (real-time `getDoc()` slimming for document plus kernel MCP wrapper); user Markdown, budget JSON and shared kit untouched.
- **v2026.12.43 (2026-12-25)**: Wave 1 core UX for Lv Common: full-library true counts and uncategorized view in the category tree with persisted collapse, filter tools (search/favorites/recent) and desktop load-more; constants and test literals synced, budget JSON and shared kit untouched.
- **v2026.12.42 (2026-12-25)**: maintenance patch (8-repo unified): maintenance version sync only, no feature changes; version metadata and release-doc baseline synced.
- **v2026.12.41 (2026-12-25)**: Wave1 budget slimming: lazy `initial-doc.js` chunk for the initial library document template; main entry raw 708,021→700,728 B / gzip 219,264→215,961 B.
- **v2026.12.40 (2026-12-24)**: UI detail polish P1: 30-day usage heatmap single roving tab stop, multi-source sync dialog card rows at ≤640px with 44px/16px search, denser desktop floating window and ≥44px mobile/coarse touch targets, `transition: all`/100dvh cleanup; constants/test literals synced, budget JSON and shared kit unchanged.
- **v2026.12.39 (2026-12-24)**: English main paths completed (menus/settings/capture/empty states with key parity), local-first search with parallel external merge, and filter-aware sidebar badges with "match N / total M" counts; constants/test literals synced, budget JSON and shared kit unchanged.
- **v2026.12.38 (2026-12-24)**: Experience first-batch polish: danger confirmation before clearing clipboard history or the paste queue, unified favorites wording with inline ☆ and Alt+F hint, zero-result/favorites/load-error empty states with retry, and a one-click clear-filters state for a filtered personal lexicon; constants/test literals synced, budget JSON and shared kit unchanged.
- **v2026.12.37 (2026-12-23)**: Shared security fixes and WP-11 legacy zero: syncs 4 AI security fixes, rebuilds all 8 legacy chunks deterministically from TS, ships the B-01 capture security fix and focus-trap fix, and switches `release.yml` to the organization's reusable-plugin-release template.
- **v2026.12.36 (2026-12-22)**: Shared-base batch 0 security hotfix and release gates: cross-year backup / reconcile fail-closed, Block Assistant / Compass / AI hardening, silent notice archiving and third-party popup collapse; release-gate files-schema budget semantics, i18n baseline refresh and shared-kit regression.

- **v2026.12.34 (2026-12-21)**: WP2 contrast close-out and i18n literal gate: light text/semantic colors reach AA, dark stats-card numbers switch to mint, 20 `dialog.ts` literals move to 16 `gm.*` bilingual keys, and the Chinese-literal scan baseline drops 3647→3627 (decrease-only).
- **v2026.12.33 (2026-12-20)**: Mobile Space & Density Spec v1 batch 2 (≤640px only): top bar 48px, 44px search/history strip with single-row horizontal scroll, 32px visual buttons with real 44px hit areas, first list item y551→497; pixel-identical desktop 1440×900 regression.
- **v2026.12.32 (2026-12-20)**: Syncs shared-layer KIT P1 and follow-up batch (topbar allowlist, bridge re-entry guards, AI routing fallback, secret-host/gate, streaming reader, owner lifecycle, snackbar and external-popup convergence); Common CM-18 raises desktop float-window copy to 12px.
- **v2026.12.31 (2026-12-20)**: Syncs KIT-02 lossless snapshot/DR; CM-01 leading `{{` guard, CM-03 3s ecosystem-bridge timeout isolation, CM-04 diagnostics for critical rollback/retrieval catches.
- **v2026.12.30 (2026-12-20)**: Second-round UI audit and first-run sidecar protection: clear all sub-12px fonts, mobile English word-break fix, discovery/capture first screen and three doc#195 fixes, shared kit B 44px targets, 40 bilingual i18n keys.
- **v2026.12.29 (2026-12-19)**: Q-wave and X-series close-out: range syntax, lexicon modal layers, receipt edit actions, dynamic layers capped at 1349, mobile 44px touch targets, lossless PNG recompression.
- **v2026.12.28 (2026-12-18)**: Syncs shared K-01/K-02 (notice-kit slimming, Compass lazy capture chunk); removes duplicate underscore i18n alias copies (about -41.6 KB).
- **v2026.12.22 (2026-12-17)**: Dead CSS cleanup; 44px discovery/capture inputs and 12px settings notes; one-step capture wired to `lvNotify.card` with an 8-second view/undo receipt; Markdown pack escapes comment boundaries and explicitly rejects oversized bodies.
- **v2026.12.21 (2026-12-17)**: Shared base sync (safe confirm keyboard, honest complete-all-tasks copy, notice/search/settings/recovery/AI/block-assistant/governance gates); Common mobile home spacing and 16px bottom safe area.
- **v2026.12.19 (2026-12-16)**: Large personal-lexicon fast projection/paging with visible counts; M-05/M-06/M-18/M-20/M-32/M-34 backup restore, privacy masking, search truncation and index caps; Compass D4 sync.
- **v2026.12.18 (2026-12-15)**: CY1 draft freeze, CY2 receipt recovery and form lock, CY3 recent search and insertion; GH6 3.8 degraded notice; lv-kit sync plus release provenance/font gates.
- **v2026.12.17 (2026-12-17)**: EN-wire (health check, pre-backup snapshot, four-state notebook picker), config-time encrypted-notebook guard, mobile `dvh`/44px, `⌥⇧B`→`⌥⇧S`, chunk budget, and i18n alias compatibility.
- **v2026.12.14 (2026-12-11)**: Personal-lexicon AI returns to the shared router and destination gate; lazy `lv-ai-router` on single-plugin installs; 3.9 encrypted-notebook admission; z-index and import diagnostics.
- **v2026.12.13 (2026-12-11)**: Unified 8-plugin version; shared AI routing protocol v2, honest capability labels, "SiYuan AI only" no longer over-blocks, settings preflight cleanup.
- **v2026.12.3 (2026-12-02)**: Cross-version `lv-kit` style isolation and Compass self-healing.
- **v2026.12.2 (2026-12-02)**: `local-ui-prefs.ts` convergence and `doc#59` minimalist notifications.
- **v2026.12.1 (2026-12-02)**: Wave 1A hardening: unforgeable ecosystem bridge credentials, re-entrant cross-window mutex, and empty-diary cleanup wizard.
- **v2026.12.0 (2026-12-01)**: Safety hemostasis and kit consistency; strict fail-closed notebook probing.
- **v2026.11.1 (2026-11-30)**: v4.1 unified calendar milestone; quick-edit/Omni block fidelity and attribute restore, inline trigger preservation, XSS/handle cleanup.
- **v0.10.97 (2026-11-30)**: v4.0.1 toggles persisted to SiYuan disk and `make-superblock-card` added to the block-assistant catalog.
- **v0.10.96 (2026-11-30)**: v4.0 kit slimming, Task Horizon compatibility, right-slot hover corridor, and packaging verification.
- **v0.10.95 (2026-11-30)**: v3.1 packaging/marketplace hotfix, cross-plugin closure, block-assistant Plan B, and Android/narrow-desktop fixes.
- **v0.10.94 (2026-11-29)**: Native doc-section and tag projection, clipboard sensitive-data shield, chunk optimization, and v210 third-round cleanup.
- **v0.10.93 (2026-11-28)**: v200 kit slimming, native Compass icon, cross-device snapshot vault, and AI privacy gate.
- **v0.10.92 ~ v0.10.84**: Graphite-Mist three-screen redesign, home clipboard strip, ecosystem milestone (compact topbar/high-density cards/desktop float window/AI wait card), clipboard listener startup and lazy CaptureDialog singleton, LifeLog photo stream and atomic multi-block undo, 3.8.10+ native doc-tree menu/slash protection/Dock IME guard, Compass microtask debounce and drawer mouse lock.
- **v0.10.0 ~ v0.10.83**: Pure text-cleaning toolbox (70+ pure functions), `:shortcode` triggers, Sync Diff/CSV/TSV wizards, native-block single source of truth, Starter Packs and multi-paragraph superblock items (full evolution in CHANGELOG).

> 📌 Full history: [CHANGELOG.md](./CHANGELOG.md).

</details>

![Live Demo](assets/demo-xiaolv-common.webp)

> 📺 Full interactive guides & HD video walkthroughs: [Lv Common Official Docs](https://docs.68298100.xyz/22-常用/22.1-常用-介绍篇) · [Ecosystem Integration Guide](https://docs.68298100.xyz/40-插件联动指南)

---

## 🐴 XiaoLv SiYuan Plugin Ecosystem

Lv Common is one of the 8 official marketplace plugins in the XiaoLv ecosystem. All plugins share Lv Compass (the persistent topbar hub), workspace-wide penetration search, and unified backup/restore:

| Plugin | Core Purpose | Marketplace / Repository |
| :--- | :--- | :--- |
| **Lv Check-in** | Local-first habit tracking, event reminders, and multi-dimensional yearly heatmaps | [`siyuan-checkin`](https://github.com/xiaolv-suite/siyuan-checkin) |
| **Lv Home** | 1-to-1 household archive, license/policy expiry alerts, and LifeLog sync | [`siyuan-home`](https://github.com/xiaolv-suite/siyuan-home) |
| **Lv Contacts** | One-person-one-doc relationship management, offline China map, and pre-meeting briefs | [`siyuan-contacts`](https://github.com/xiaolv-suite/siyuan-contacts) |
| **Lv Glean** | Deep reading of clippings, grounded library Q&A, and four academic citation formats | [`siyuan-glean`](https://github.com/xiaolv-suite/siyuan-glean) |
| **Lv Cards** | Native FSRS scheduling, SiYuan 3.9 V2 dual compatibility, and fast card authoring | [`siyuan-lv-cards`](https://github.com/xiaolv-suite/siyuan-lv-cards) |
| **Lv Exam** | Full mock exam environment, targeted wrongbook drills, and A4 two-column paper printing | [`siyuan-exam`](https://github.com/xiaolv-suite/siyuan-exam) |
| **Lv Common** | Native block snippets, dynamic variable templates, snippet nesting, and safe clipboard history | [`xiaolv-common`](https://github.com/xiaolv-suite/xiaolv-common) |
| **Lv Speed Switch** | Instant tab switching, sequential snippet stack, Snippet Studio, and smart Floating Ball | [`siyuan-speed-switch`](https://github.com/xiaolv-suite/siyuan-speed-switch) |

💬 **Official community & feedback QQ group**: **871707735** (developers online, welcome bug reports, usage feedback, and feature ideas).

---

## 🎯 Why Lv Common?

In daily computer work, writing, coding, and communication, we repeatedly type the same information: company billing details, fixed customer replies, tuned AI prompts, SQL snippets, or boilerplate code.

| Pain Point | Traditional External Clipboard / Phrase Tools | Lv Common Solution |
| :--- | :--- | :--- |
| **Data silos detached from notes** | External tools store data outside the knowledge base with no bidirectional links; edits go stale everywhere. | **Real SiYuan blocks as the single source of truth**: every phrase anchors to a real block with full attributes and backlink traceability; 100% local. |
| **Static templates cannot adapt to dynamic context** | Copied templates need manual edits for names, dates, and amounts, easily making mistakes. | **Dynamic variable cards and 70+ macro engine**: embed `{{xlc:ask:name}}`, date math, uppercase currency conversion, and safe masking for instant form generation. |
| **High-value note snippets are hard to recall** | Finding a good quote or config inside notes requires tedious searching and breaks flow. | **Sub-second Pinyin search and penetration capture**: search by initials, direct Tab alias insertion, and zero-SQL search across the whole workspace; capture any block in one click. |
| **Cross-app switching friction** | Calling note content from WeChat, Word, browsers, or IDEs requires constant window switching. | **Universal invocation and multi-mode output**: insert directly into the editor, copy plain/rich text, or insert as a block reference or live-synced embed block. |

---

## 🌟 Core Capabilities

### 1. Native SiYuan Content Asset Layer (Zero-SQL Source of Truth)
- **Items are native SiYuan blocks**: The item itself is a real block in your notebook; metadata lives in `custom-xlc-*` attributes, and superblocks hold multi-paragraph bodies with code fences. They sync and back up with the workspace.
- **8 content forms**: plain text (`text`), Markdown (`markdown`), code block (`code`), URL (`url`), image (`image`), attachment (`asset`), block reference (`blockref`), and block structure (`structure`).
- **Rich native preview and callout rendering**: Built-in safe rich-text renderer with syntax highlighting, interactive Markdown task lists, table alignment, and card-style callout previews (💡 NOTE, 🚀 TIP, ⚠️ WARNING, etc.).
- **Frecency hybrid ranking**: Combines usage frequency with time-decay buckets (24h / 7d / 30d / 90d) to keep frequently used items near the top.

### 2. Interactive Parameter Forms & Selection Wrapping
- **Interactive fill-in forms**: Supports `{{xlc:ask:client_name}}` (text input), `{{xlc:ask:plan|Basic,Pro,VIP}}` (single-select dropdown), `{{xlc:ask:needs|UI,Dev,QA|multi}}` (multi-select pills), `{{xlc:ask:date|date}}` (date picker), and multi-line text.
- **Selection wrap mode**: Select text in the SiYuan editor and use the item action menu to wrap the selection in a prompt template or code fence.
- **Parameter memory and presets**: Locally remembers recent values (LRU 200) and supports "Save as preset" for one-click switching between business parameter sets.

### 3. 70+ Dynamic Macros & Evaluation Engine
Embed `{{xlc:...}}` in templates for evaluation at insertion:
- **Date & time**: `{{xlc:date}}`, `{{xlc:time}}`, `{{xlc:datetime}}`, `{{xlc:weekday}}`, `{{xlc:lunar}}` (lunar calendar stems/branches/zodiac), and `{{xlc:greeting}}` (time-of-day greeting).
- **Random & generation**: `{{xlc:uuid}}`, `{{xlc:nanoid}}`, `{{xlc:password}}` (strong password), `{{xlc:choose|A,B,C}}`, and `{{xlc:seq|1|10}}`.
- **Finance & math**: `{{xlc:currency|1234.56}}` (Chinese uppercase amount), `{{xlc:calc|100*1.13}}` (zero-eval arithmetic parser), and `{{xlc:thousands|1234567}}`.
- **Text masking & conversion**: `{{xlc:smask|keep|13812345678|3|4}}` (phone/ID masking like `138****5678`), `{{xlc:case:camel|foo_bar}}`, and `{{xlc:json|user.name|...}}` (safe nested JSON extraction).

### 4. Professional Formatting & Engineering Toolbox (70+ Pure Functions)
- **Markdown formatting**: Auto-align table columns (`beautifyMarkdownTable`), Pangu CJK/Latin spacing (`formatPanguSpacing`), multi-level heading numbering/stripping (`numberMarkdownHeadings`), and smart callout conversion.
- **Table & data conversion**: TSV/CSV ↔ Markdown tables, matrix transpose ($M^{TT} = M$), and Markdown table export to CSV / JSON / YAML key-value pairs.
- **List cleanup**: Re-number broken ordered lists, batch-toggle task checklists, and natural Pinyin sorting.

---

## 🖥️ Workbench & Panel Guide

| Panel / View | How to Open | Core Role & Scenario |
| :--- | :---: | :--- |
| **Main Palette** | Topbar icon / shortcut | Main search center: Pinyin initial fuzzy matching, category filters, quick insert/copy, and `Space` large-card preview. |
| **Ultra-Compact Mini Mode** | Toggle in workbench topbar | Minimal single-column floating panel occupying one screen corner; `1`–`9` activate rows directly while referencing other windows. |
| **Sidebar Dock View** | SiYuan right-sidebar Lv Common icon | Persistent dock: shows frequent items grouped by category; drag items straight into the active editor. |
| **Variable Prompt Form** | Opens when triggering an item with variables | Dynamic form with inputs, dropdowns, date pickers, live evaluation preview, and preset saving. |
| **Utility Drawer** | Tool menu in create/edit dialog | Formatting and data conversion drawer: Pangu spacing, table alignment, uppercase currency, JSON formatting, etc. |

---

## 🚀 3-Step Quick Start

### 1. Configure the Content Library
First launch shows an onboarding card:
- **Create a dedicated library document (recommended)**: Creates a `常用内容库` document in an existing notebook;
- **Bind an existing document**: Uses any existing document as the storage target.

### 2. Capture Content Assets
- **Shortcut**: Click the top-bar `+` button or run the "New item" command to open the creation form;
- **Selection capture**: Select text in the editor and click the Lv Common icon in the floating toolbar;
- **Clipboard promotion**: In the search dialog's "📋 Clipboard" view, select a copied snippet and press `Alt+S`;
- **Workspace penetration capture**: Search notes across the workspace in the palette and press `Alt+S` to capture any block.

### 3. Instant Recall & Invoke
- **Open the palette**: Click the topbar icon or use its shortcut;
- **Pinyin search**: Type initials, e.g. `cwbx` for `财务报销`;
- **Action keys**:
  - `Enter`: insert content at the current editor cursor;
  - `Ctrl + Enter` (Mac: `⌘ + Enter`): copy plain text / rich text to the system clipboard;
  - `Shift + Enter`: insert as a live-synced embed block;
  - `Alt + Enter`: insert as a block reference (`((id 'anchor'))`);
  - `Alt + 1 ~ 9`: quick-insert the numbered row;
  - `Alt + Shift + 1 ~ 9`: quick-copy the numbered row;
  - `Space`: open the centered Quick Look preview card.

---

## 📦 Installation & Upgrade

> Host requirement: **SiYuan Note v3.8.4 or newer** (desktop and mobile).

1. **SiYuan Marketplace (Recommended)**: Open `Settings → Marketplace → Plugins`, search for **"Lv Common"** (`小驴常用` / `xiaolv-common`), click Install, and enable it.
2. **Manual offline install / rollback upgrade**:
   - Obtain `package.zip` from the repository build output (or a previous rollback archive);
   - Extract it into `<workspace>/data/plugins/xiaolv-common/` (make sure `plugin.json`, `index.js`, and `index.css` sit at that directory root);
   - Enable **Lv Common** in SiYuan `Settings → Plugins`.

---

## ⚙️ Settings Reference

Open SiYuan `Settings → Plugin Settings → Lv Common`. Core settings take effect immediately:

| Group | Setting | Key | Default | Recommendation & Impact |
| :--- | :--- | :--- | :---: | :--- |
| **Library & Storage** | Common library config | `libraryConfig` (`containerDocIds` / `notebookIds`) | `Unconfigured` | Binds the SiYuan document, document tree, or dedicated notebook holding item superblocks; switchable anytime. |
| **Preferences** | Prompt before inserting variables | `insert.promptVariables` | `true` | Opens the interactive fill-in card automatically when an item contains `{{xlc:ask:...}}` / `{{input:...}}`. |
| **Preferences** | Record usage count | `insert.recordUsage` | `true` | Locally records usage frequency and time for Frecency ranking; never leaves the device. |
| **Clipboard** | Clipboard history capture | `clipboardHistoryEnabled` | `true` | Temporarily stores recent copied text in the local workspace sidecar (`data/storage/petal/xiaolv-common`); **local only, not synced, clearable anytime**; supports one-click promotion to an item. |
| **Clipboard** | Clipboard history limit | `clipboardHistoryLimit` | `30` | Retained clipboard entries (30 / 50 / 80 / 100 or custom 10–100). |
| **Clipboard** | Clipboard smart match | `clipboardSmartMatchEnabled` | `false` | Optional: suggests related common items based on current clipboard content. |
| **Search** | Pinyin fuzzy search | `search.pinyin` | `true` | Enables full-spelling and Pinyin initial matching (e.g. `cwbx` → `财务报销`). |
| **Search** | Dynamic placeholder evaluation | `search.placeholders` | `true` | Evaluates `{{xlc:...}}` macros on insert/copy while keeping template source intact in the library document. |
| **Search** | Document heading section aggregation | `search.docSectionEnabled` / `search.docSectionHeadingLevel` | `true` / `2` | Automatically aggregates `##` (or `###`) sections in the library document as searchable items. |
| **Search** | Workspace tag read-only projection | `search.tagProjectionEnabled` | `true` | Read-only projection of blocks tagged `#常用语#` into search results. |
| **Search** | Inline shortcode expansion | `search.inlineShortcodeExpand` | `false` | Optional: typing `:shortcode` in Protyle expands lightweight inline triggers. |
| **Interface** | Ultra-compact mini floating mode | `search.miniMode` | `false` | Switches between the standard large dialog and the narrow single-column mini floating window. |
| **AI Model** | Enable AI assistant | `ai.enabled` / `ai.shareContent` | `false` / `false` | Off by default; when enabled, reuses SiYuan built-in AI or compatible config with explicit outbound consent. |

---

## ⌨️ Shortcut Reference

| Action | Windows / Linux Default | macOS Default | Context |
| :--- | :--- | :--- | :--- |
| **Open main workbench / search** | `Alt + Shift + A` (or custom) | `⌥ + ⇧ + A` | Global in SiYuan |
| **Save current block as item** | `Alt + Shift + Ctrl + S` | `⌥ + ⇧ + ⌘ + S` | Editor block at cursor (legacy custom `Alt+Shift+S` remains honored by SiYuan keymap) |
| **Quick capture clipboard** | `Alt + Shift + V` | `⌥ + ⇧ + V` | Global in SiYuan |
| **Focus search input** | `/` or `Ctrl + F` | `/` or `⌘ + F` | When the palette is open |
| **Insert into editor** | `Enter` | `Return` | Item selected in palette |
| **Copy to clipboard** | `Ctrl + Enter` | `⌘ + Return` | Item selected in palette |
| **Insert as embed block** | `Shift + Enter` | `⇧ + Return` | Item selected in palette |
| **Insert as block reference** | `Alt + Enter` | `⌥ + Return` | Item selected in palette |
| **Insert as plain text** | `Alt + Shift + I` | `⌥ + ⇧ + I` | Item selected in palette (Markdown syntax stripped before insertion) |
| **Immersive card preview** | `Space` | `Space` | Item selected (not while typing) |
| **Exit / close** | `Esc` | `Esc` | Any overlay |

---

## 🔒 Data & Privacy

- **100% local-first**: All items and configuration live in your SiYuan workspace and local plugin storage — **no cloud, zero telemetry, zero tracking, zero third-party analytics SDKs**.
- **AI outbound privacy gate**: AI is off by default. When enabled, it uses SiYuan built-in AI by default, and the wait card labels the real destination (`SiYuan built-in AI`, `user custom domain`, or `local Ollama`) before sending. Enabling "SiYuan AI only" in ecosystem settings or revoking this plugin's shared-key permission hard-blocks external AI requests; without "allow sending full body text", item bodies are never sent out.
- **Cross-device disaster recovery masking**: The `lvSnapshotVault` snapshot writes per-device isolated shards to `/data/storage/petal/xiaolv-suite/vault/devices/<deviceId>/` (`manifest.json` + `xiaolv-common.lvsnap.gz`). It backs up only common items, templates, trigger rules and preferences, **never clipboard history**, automatically strips passwords, API keys and tokens, and never overwrites a non-empty snapshot from an empty store.
- **Take your data anywhere**: Items are native SiYuan blocks and sync/backup with the workspace. Use "Back up now to Vault" in settings or the ecosystem cross-device restore wizard to export or merge across devices.

---

## 🔒 Design Safety & Known Limits

- **Item container (superblock)**: Each item is a top-level block in the library document; multi-paragraph bodies live inside one superblock, and metadata is stored only in that block's `custom-xlc-*` attributes. End-to-end write, read-back, update, delete and example-pack round trips are verified on SiYuan `v3.8.4+` / `v3.9+` real desktop and isolated kernels (more guides in [Lv Common Official Docs](https://docs.68298100.xyz/22-常用/22.1-常用-介绍篇)).
- **Zero-SQL redline**: Never calls `/api/query/sql`; all block operations use official structured data APIs.
- **Mobile boundary**: Android real-device touch and direct image writes to the system clipboard are constrained by the mobile host sandbox and degrade gracefully with notices.

---

## ❓ Frequently Asked Questions (FAQ)

- **Q1: Where is Lv Common data stored? Will it pollute my regular notebooks?**
  **A:** Item bodies are standard SiYuan blocks in your dedicated library document (e.g. `常用内容库`), never scattered. Metadata is stored in `custom-xlc-*` block attributes, enjoying native backlinks and version history while staying contained in one document.
- **Q2: Can it handle multi-paragraph templates, lists, and code?**
  **A:** Yes. Multi-paragraph content is automatically placed inside one SiYuan superblock (Superblock), preserving paragraphs, ordered lists, code fences, highlighting, and formatting when inserted.
- **Q3: Does the mobile app work normally?**
  **A:** Mobile search and one-click copy are supported, with touch, safe areas, and soft keyboard adaptations. Android real-device and bitmap-to-clipboard acceptance is still pending (`BLOCKERS.md` B-002/B-003); mobile does not provide the desktop sidebar or global hotkeys. Unverified items show a "pending verification" fallback in the UI.

---

## 📄 License

[MIT License](LICENSE) · Copyright (c) 2026 xiaolv-suite
