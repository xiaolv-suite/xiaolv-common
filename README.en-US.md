<div align="center">

<img src="icon.png" width="88" alt="Lv Common Logo" />

# Lv Common (小驴常用)

> **High-Frequency Content Asset Layer & Instant Cross-App Launcher for SiYuan Note**<br>
> Consolidate scattered code snippets, customer service replies, Prompt engineering libraries, tables, and text templates into parametric, source-traceable native SiYuan block assets.

**Current Version: v2026.12.34** ｜ [📖 Official Docs](https://docs.68298100.xyz/22-常用/22.1-常用-介绍篇) ｜ [中文说明](README.md) ｜ [Changelog](./CHANGELOG.md)

[![CI](https://github.com/xiaolv-suite/xiaolv-common/actions/workflows/ci.yml/badge.svg)](https://github.com/xiaolv-suite/xiaolv-common/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/v/tag/xiaolv-suite/xiaolv-common?label=version&sort=semver)](https://github.com/xiaolv-suite/xiaolv-common/releases)
[![SiYuan](https://img.shields.io/badge/SiYuan-%3E%3D%203.8.4-brightgreen.svg)](https://b3log.org/siyuan)
[![Docs](https://img.shields.io/badge/Docs-docs.68298100.xyz-5e59cb)](https://docs.68298100.xyz/22-常用/22.1-常用-介绍篇)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

<br/>

<img src="preview.png" alt="Lv Common Preview" width="880" />

</div>

---

## 🚀 What's New in v2026.12.34 (WP2 Contrast Close-out & i18n Literal Gate)

> Follows `v2026.12.33`. This release closes two quality items: WP2 light text/semantic contrast improvements (same-hue minimal darkening for light text tokens, dedicated lilac/accent text tokens, mint tokens for dark stats-card numbers) and the WP4 i18n Chinese-literal scan with a decrease-only baseline gate (baseline 3647→3627; 20 user-visible literals in `dialog.ts` wired to 16 `gm.*` bilingual keys). User Markdown, shared kit, existing English key semantics and budget JSON stay unchanged.

### Highlights in v2026.12.34

- **WP2 contrast (topic#158)**: light text tokens darkened to the minimal AA value (dark/Graphite Mist explicit values untouched); `data-accent` / `success`, `tok-comment` in code blocks, and bento mango values reach ≥4.5:1 on light surfaces; dark stats-card numbers use mint tokens; new `tests/topic158-common-contrast.test.cjs` (5 checks) with updated `r384` contract.
- **WP4 i18n literal gate (topic#158)**: new zero-dependency `scripts/check-i18n-literals.cjs` lexer (excludes comments, `console.*` logs, complete URLs, non-Han symbols, regex, tests/shared layers) and `tests/fixtures/i18n-literals-baseline.json` decrease-only baseline (3647→3627); `tests/i18n-literals.test.cjs` (3 contracts), `pnpm run check:i18n-literals`, and `docs/i18n-literals.md`.
- **Copy migration**: 20 user-visible Chinese literals in `src/ui/dialog.ts` wired to 16 `gm.*` bilingual keys (zh/en 1020→1036 keys, identical key sets); remaining literals stay in the baseline for later batches.
- **Verification**: `pnpm check`, full `pnpm test` (1900/1900), `pnpm build`, `check:budget`, `check:package`, `check:changelog`, `check:ui`, `check:viewport`, `scan`, `check:i18n-literals` per release record.

## 🚀 Previous Release · v2026.12.33 (Mobile Spacing & Density v1 Batch 2)

> Follows `v2026.12.32`. This release delivers batch 2 of the mobile spacing and density spec v1 for Common, effective on the ≤640px phone branch only: top bar 57→48, search/history strip 44px single-line horizontal scroll, history chips visual 32, clipboard rows 59→48, action buttons visual 32 with real 44px pseudo-element hit targets, and first list item y551→497; dark/320×568/130% font and pixel-identical 1440×900 desktop regressions pass; user Markdown, shared kit and budget baselines stay unchanged.

### Highlights in v2026.12.33

- **Mobile density (topic#151 batch 2)**: appended an `@media (max-width: 640px)` override block at the end of `src/styles/index.scss`, scoped by `.xlc-dialog--mobile[class][class]` with `--lv-m-*` tokens (no `:root`, no `:has()`); top bar 48px (primary CTA visual 34/hit 44), search 44px, history strip 44px single-line horizontal scroll (chips 32/hit 44), clipboard header 32px (links visual 30/hit 44), clipboard rows 48px, action buttons visual 32/hit 44 (bordered buttons compensated with `::after` left/right -1px).
- **Verification**: new `tests/topic151-mobile-density.test.cjs` static + 390/320 browser gate and 23-control × 9-point hit matrix; `check`, full `test` (1892/1892), `scan`, `build`, `check:budget`, `check:package`, `test:ui` pass; `dist/index.css` +3,266 B to 534,993 B (272 B below ratchet 535,265), `dist/index.js` unchanged at 708,579 B.

## 🚀 Previous Release · v2026.12.32 (KIT P1 Batch & Shared-Layer Reliability Close-out)

> Follows `v2026.12.31`. This release syncs the shared-layer code-review P1 batch and follow-up batch: top-bar convergence whitelist and restore, bridge loop protection, AI routing fallback with source-aware configuration, unified secret-host write entry and gate default-deny, streaming reader release, explicit install lifecycle for router/gate/ui-prefs, owner-scoped notice listeners, post-receipt snackbar hiding, external-popup convergence default-off/hide-without-clicking, and 12px alignment; plus CM-18 desktop float window 12px floor and CI test stability fixes. User Markdown and approved budget baselines stay unchanged.

### Highlights in v2026.12.32

- **KIT P1 batch**: KIT-01 top-bar convergence with exact 8-plugin whitelist and restore; KIT-13 bridge loop/re-entry protection and structured check-in outcome; KIT-06 AI routing fallback without breaking the waterfall and source-aware `isConfigured`; KIT-07/08 unified secret-host write entry, gate default-deny, router/notice integration and 12px alignment.
- **Shared follow-up batch (KIT-09/10/11/04/05)**: streaming reader try/finally release and 404/405-only fallback; explicit install lifecycle and restorable global aliases for router/gate/ui-prefs; notice listeners and import-time side effects follow owner lifecycle and can reload; native snackbar posts receipt before hiding; external popup convergence defaults off and hides without auto-clicking.
- **Common-specific fixes**: desktop float window 8 inline font-size rules raised from 11/11.5px to 12px (CM-18 residual) with a Q-02 static gate; test helper resets KIT-11 runtime to fix cross-test lvSurfaceStack failure in CI.
- **Verification**: `check`, `check:errors`, `test`, `build`, `check:budget`, `check:package`, `scan`, `test:ui` per release record.

## 🚀 Previous Release · v2026.12.31 (Lossless DR Sanitization & Code-Review P1 Fixes)

> Follows `v2026.12.30`. This release syncs shared-layer KIT-02 lossless snapshot/DR sanitization (no longer damaging ordinary text and fields) and completes the code-review P1 batch: CM-01 embed-line guard for omni quick edit and lexicon writes, CM-03 3-second timeout isolation for ecosystem sibling bridges, CM-04 diagnostics on critical rollback/retrieval empty catches. User Markdown and budget configs stay unchanged.

### Highlights in v2026.12.31

- **Shared base (KIT-02)**: lossless snapshot/DR sanitization removes only truly sensitive fields without damaging ordinary text and fields.
- **P1 CM-01**: ZWSP-pad lines starting with `{{` in omni quick edit and lexicon writes, preventing the kernel from rewriting the block as an embed query.
- **P1 CM-03**: 3-second timeout on ecosystem sibling bridge async calls; a forever-pending sibling no longer stalls search aggregation.
- **P1 CM-04**: critical rollback/retrieval empty catches now report to the diagnostics ring instead of failing silently.
- **Verification**: `check`, `test`, `build`, `check:budget`, `check:package`, `check:changelog` per release record.

## 🚀 Previous Release · v2026.12.30 (Second-Round UI Audit Fixes & First-Run Sidecar Protection)

> Follows `v2026.12.29`. This release focuses on second-round real-device UI audit fixes and first-run stability: mobile discovery/capture first-screen fixes, repo-wide sub-12px font cleanup and English word-break fix; doc#195 three fixes (lexicon modal z-index restore, narrow dock action row, setup dialog bottom clipping); shared lv-kit "B Modern Card" styling and 44px touch targets; transient sidecar read failures no longer misclassified as corrupt read-only; 40 i18n keys for main English flows and 12px keyword hints. User Markdown and budget configs stay unchanged.

### Highlights in v2026.12.30

- **Sidecar first-run guard**: transient read timeouts/errors get bounded backoff rereads and are no longer marked `corrupt/futureVersion` or permanently lock `configWritable`; true future/corrupt payloads stay read-only.
- **Mobile & typography (09–12)**: repo-wide sub-12px fonts cleared; mobile English no longer broken mid-word by `word-break:break-all`; discovery filters fit two rows with ≥2 full candidates above the fold; desktop capture dialog height auto content-driven.
- **Audit fixes (doc#195)**: lexicon modal restores host z-index; narrow dock action row aligned; setup dialog sticky footer and desktop spacing fixed.
- **Shared base (kit B)**: lv-kit overlay buttons/controls reworked in "B Modern Card" style with coarse-pointer 44px targets; production Terser excludes `lv-kit-*.js` so dist matches public byte-for-byte.
- **i18n & readability**: 40 zh/en keys for discovery length filter, capture placeholders/draft actions, sample banner, adjacent context and preview truncate notice; keyword `.xlc-form-hint` inline 11px raised to 12px token.
- **Verification**: `check`, `test`, `build`, `check:budget`, `check:package`, `check:changelog` per release record.

## 🚀 Previous Release · v2026.12.29 (Q-Wave UX Fixes: X-Series Close-out, Layer Tokens & 44px Touch)

> Follows `v2026.12.28`. This release focuses on Q-wave UX fixes and X-series close-out: X-01 range-syntax completion, X-02 lexicon modal dynamic layers, X-06 receipt edit actions; Q-01 preview/portal/search dynamic layers capped at 1349 with layer helpers; Q-02 mobile sub-12px fonts cleared and 44px touch floors (switch hit area via `::before`); lossless PNG recompression restores zip headroom. User Markdown and budget configs stay unchanged.

### Highlights in v2026.12.29

- **X-series close-out**: X-01 range syntax, X-02 lexicon modal layers, X-06 receipt edit actions (retested across 1847 tests).
- **Q-01 layer tokens**: preview/portal/search dynamic layers capped at 1349 via layer helpers.
- **Q-02 mobile**: sub-12px fonts cleared; switch and other touch targets reach the 44px floor via `::before`.
- **Artifact slimming**: lossless recompression of preview/icon/sponsor-card PNGs restores zip headroom.
- **Shared base**: lv-kit Wave1 K-03~K-06 sync; new read-only Linux zip preflight workflow.
- **Verification**: `check`, `test`, `build`, `check:budget`, `check:package`, `check:changelog`, `scan` per release record.

## 🚀 Previous Release · v2026.12.28 (Shared Base Slimming Sync & i18n Alias Dedupe)
> Follows `v2026.12.22`. No new features: syncs the shared lv-kit K-01 notice-kit zero-behavior slimming and K-02 Compass `lv-kit-capture.js` lazy chunk (backup/restore moved into `lv-kit-vault.js`), and removes duplicate underscore i18n alias copies (`zh_CN`/`en_US`, about 41.6 KB saved). User Markdown and budget configs stay unchanged; Stage 1 items are deferred by the cut line.

### Highlights in v2026.12.28

- **Shared base (K-01/K-02)**: zero-behavior slimming of `lv-notice-kit`; Compass splits out the `lv-kit-capture.js` lazy chunk with backup/restore in `lv-kit-vault.js`; `publish.resources` updated.
- **i18n alias dedupe**: only `i18n/zh-CN.json` and `i18n/en.json` are packaged; `check:package` rejects alias copies.
- **Verification**: `check`, `test`, `build`, `check:budget`, `check:package`, `check:changelog`, `scan` per release record.

## 🚀 Previous Release · v2026.12.22 (UX/Budget Close-out, One-Step Capture Receipt & Markdown Pack Safety)

> Follows `v2026.12.21`. This release removes dead CSS to recover bytes, makes mobile discovery/capture inputs 44px and settings notes 12px, unifies one-step capture naming with an 8-second view/undo receipt, and escapes Markdown pack comment boundaries with explicit overflow errors; user Markdown and budget configs stay unchanged. LP5 (Compass) stays blocked.

### Highlights in v2026.12.22

- **UX & CSS**: dead rules/duplicate declarations removed; discovery/capture inputs 44px and settings notes 12px; one-step capture uses `lvNotify.card` (8-second real view/undo).
- **Markdown pack safety**: export escapes `<!-- xlc-item`/`xlc-pack` in code entries; import records `content-too-long` and skips oversized bodies instead of silent truncation.
- **Verification**: `check`, `build`, `check:budget`, `check:package`, `check:changelog`, `scan` and full tests per release record.

## 🚀 Previous Release · v2026.12.21 (Shared Base Sync: Safe Confirm Keyboard, Notice/Search/Settings/Recovery/AI Honest Copy & Block Assistant Fixes)

> Follows `v2026.12.19`. This release includes the shared lv-kit base sync; it also includes Lv Common mobile home UI fixes (tighter mobile top/bottom bars and list spacing, 16px bottom safe area, denser filter layout); user Markdown is unchanged. Other per-repo business UX refinements are deferred to the next release; LP5 (Compass) is recorded as blocked by ruling and is not part of this release.

### Highlights in v2026.12.21

- **Safe confirm keyboard (P0)**: danger confirmations focus Cancel first; Enter on Cancel/Close/outside the dialog does not confirm and Esc cancels.
- **Honest "complete all today's tasks" copy/receipt**: the badge count (which may include make-up chances) is no longer presented as the number to complete; zero pending skips the continue confirmation; success offers a real "open check-in" action, failures give an error receipt and no batch undo is promised.
- **Notices/search/quick actions/settings/recovery**: dynamic notice source filters and clear-read (keeping unread), action button font/touch sizes; clickable search relay with query restore; renamed and routed quick actions keeping legacy aliases; 9 settings sections with deduped mobile entry; M-23 restore checksum fix, export failure list entry and restore result panel.
- **AI & block assistant**: honest AI copy on key storage/clear-key, public-pool masking scope and custom-channel masking limits; contacts multi-candidate/conflict status dispatch, de-gleaned read-only AI companion and Alt+B rebind yielding to native backlinks.
- **Governance gates**: release-gate truth fixes, real dist-chunk smoke in check-kit, down-only artifact baselines and artifact-meta version checks.
- **Lv Common mobile home UI fixes**: mobile top bar vertical padding 10→6 (keeps safe-area-inset-top), bottom bar `padding: 4px 6px max(16px, calc(4px + env(safe-area-inset-bottom, 0px)))`, workspace `padding: 6px 12px 0; gap: 6px`, top-main gap 6, `.xlc-top` mobile padding-top 0 and list-col `padding: 2px 0 8px`; in-memory source SCSS compile estimated +17 B, still within the ratchet (final `check:budget` verified after build).

## 🚀 What's New in v2026.12.19 (Large Lexicon Projection/Paging, Backup Privacy & Clipboard Privacy)

> Follows `v2026.12.18`. This release fixes blank/filtered entries in large personal lexicons (fast path, 987-entry projection, visible count and paging), delivers the wave2 audit fixes for backup restore/export integrity, lexicon caching, search truncation and clipboard privacy, and syncs the shared lv-kit Compass D4. LP5 (Compass) is recorded as blocked by ruling and is not part of this release.

- **Large lexicon projection**: a 1982-block document (including 986 meta-only entries with no body) used to take 12.1s and time out, leaving entries blank or filtered; the fast path now projects 987 entries and shows "Showing X of Y" with paged loading, consistent on desktop and mobile.
- **Backup restore and state consistency (M-05)**: a valid backup restore replaces state in place, explicitly unlocks read-only config protection before saving, and rolls back with protection restored on partial failure; `onDataChanged` flushes local edits before merging so a stale remote snapshot no longer overwrites local changes or revives old keys.
- **Joint backup integrity/privacy (M-06/M-18)**: export fails closed on index truncation, scan errors or body read failures; clipboard history, profile presets, variable memory and presets are excluded by default and the local values of those sensitive buckets are preserved on restore.
- **Lexicon stability (M-20)**: a transient refresh failure keeps the last-good entries and binding for the same document and only records `lastError`; attribute and body reads are chunked by 100 blocks.
- **Config protection, search truncation and index limits (M-32)**: future-version or corrupt config enters read-only protection and only explicit reconfiguration or a valid restore unlocks it; search over 100 hits marks truncation and reports total matches; `#常用语` projection is paged and read in 100-block chunks; notebook mode caps documents at 200 and marks truncation.
- **Clipboard privacy and lifecycle (M-18/M-34)**: the privacy shield now covers phone numbers, emails, password text and Chinese verification codes, checking the full text before the 8000-character cut; fuzzy search is length-bounded with early exit; yesterday grouping follows the local calendar; persist gets a sidecar-ready guard, unload uses a bounded flush, and quick search dedupes in-flight opens.
- **Shared base (Compass D4)**: syncs the Compass quick-bar rename and confirm, notification count and clear confirmation, and search-scope/truncation notes.
- **Checks**: `check` / `test` / `build` / `check:budget` / `check:changelog` / `check:package` / `check:errors` / `scan` are green.

### v2026.12.18 Draft & Receipt Protection, Recent Search and 3.8 Compatibility Notice

> Follows `v2026.12.17`. CY1 draft freeze/lock, CY2 receipt recovery and form lock, CY3 recent search history visibility/clearing, IME handling, the same insert path on mobile and caret restoration, the GH6 3.8 `degraded38` notice and the shared lv-kit sync. LP5 (Compass) is recorded as blocked by ruling and is not part of this release.

- **Draft protection (CY1)**: snapshots the whole form on submit and locks editable fields during duplicate check/save/confirm; a double submit saves only A while later edits B stay as a recoverable draft; closing keeps an unconfirmed draft and its write key; failure/cancel unlocks and a changed body rotates the idempotency key.
- **Receipt recovery (CY2)**: an append timeout keeps the `append-unconfirmed` state; retry locates the written block via the pre-append snapshot and exact body match and completes attributes without appending twice; attribute failure rolls back only blocks confirmed created by this attempt and reports their IDs; form lock and focus guards prevent stray edits.
- **Recent search & insert (CY3)**: empty/secret queries are not stored and are sanitized on reload; the recent-search history bar is visible again with reuse, single delete and clear-all persisted; the Enter after IME `compositionend` is swallowed; mobile "Insert selection" shares the desktop Enter insert path and falls back to copy when no target exists; after insert the caret no longer jumps to the start.
- **3.8 compatibility notice (GH6)**: on 3.8 the library status reuses the shared `degraded38` branch to show "encrypted-notebook write blocked / read-only check unavailable"; 3.9 stays unchanged.
- **Shared base & size**: syncs lv-kit 2026-12-14 (including the `./lv-safe-mode` test stub and LP3 fixes); the desktop floating-window template moves into the existing `search-dialog` lazy chunk while main raw stays under the 680,178 B ratchet; GH2 release provenance and GH5 font parity join the gates.
- **Checks**: `check` / `test` / `build` / `check:budget` / `check:changelog` / `check:package` / `check:errors` / `scan` / `test:ui` are green.

### v2026.12.17 Ecosystem Stable (EN-wire, Config-Time Encrypted Guard & i18n Compatibility)

> The unified 8-plugin stable release with a feature freeze: EN-wire (EN-01/03/04), a config-time encrypted-notebook guard, mobile interaction polish and i18n compatibility. `index.js` had only 7,183 B of ratchet headroom, so that release carried no other business-code changes.

- **EN-wire (EN-01/03/04)**: registers the read-only `common.library` health check (library landing spot and target counts; pure counts with `safeForExport:true`, no titles or bodies); the full-backup restore callback takes a `withPreMigrationSnapshot` first and fails closed when the snapshot fails; the notebook "not selectable" decision now comes from the shared `annotateNotebookOptions` (encrypted / unlocked / state), leaving only i18n copy here.
- **Encrypted notebooks and config-time guard (OPT-08)**: during configuration, encrypted notebooks are greyed out with a Chinese reason, matching documents are not selectable, one-click library creation skips encrypted notebooks, and historical configs show a read-only hint with an `applyConfig` fallback; AI preflight lazy-mounts `lv-ai-router` before probing local Ollama and gains a 60s default timeout.
- **Interaction and budget (OPT-08)**: Dock drag Alt/Shift and insert semantics share `buildBlockRef`/`buildEmbedBlock`; memo dates use the local date (no more wrong day between 00:00 and 08:00); `⌥⇧B` moves to `⌥⇧S` to avoid a collision; five numeric anonymous chunks get names, and `bundle-budget.json` + `check:budget` (hard/baseline+2% ratchet, zero numeric chunks, complete publish.resources) join the gates.
- **Mobile interaction polish (OPT-11a)**: 15 `vh` values gain a `dvh` fallback (4 style files, desktop unchanged); 390-wide primary touch targets reach 44×44 under narrow-screen/coarse-pointer media queries.
- **i18n compatibility (OPT-11b)**: `dist/i18n/` emits `zh-CN/zh_CN` and `en/en_US` (byte-identical aliases), `plugin.json` gains `zh_CN`/`en_US`/`en` keys, and the `package.zip` baseline moved to 1,526,929 B (aliases ship in the archive; hard limit stays 1,560,000).
- **Size and gates**: `index.js` was 672,995 B against a 680,178 ratchet; `index.css` 51,767 B; `pnpm test` 1766/1766 and `check` / `build` / `check:budget` / `check:package` / `scan` / `check:errors` / `test:ui` all passed.

### v2026.12.14 Release Content

- **Lexicon AI returns to the single outbound path**: personal-lexicon AI generation now goes through `requestCommonAiCompletion` and the unified destination gate, following ADR-0169, `aiSiyuanOnly` and local Ollama; failures map to `LexiconAiError` and an offline draft is never treated as success.
- **Lazy-mounted shared router for single-plugin installs**: when Lv Common is the only plugin installed, the `lv-ai-router` chunk is loaded on demand instead of being bundled into the main entry; the shared-key gateway is used only when the router is missing or every hop fails.
- **3.9 encrypted-notebook admission**: a thin adapter at `src/service/encrypted-notebook.ts` guards lexicon creation, library docs, entry create/update/delete, asset import and quick-edit updates; a confirmed encrypted notebook is refused, while read failures stay fail-open.
- **z-index cleanup**: the copy-format menu no longer hardcodes `99999` and uses `resolveMiniPreviewZIndex` to follow the SiYuan dialog level.
- **Diagnosable import failures**: a failed common-asset import now writes a diagnostic log instead of returning failure silently.

### v2026.12.13 Release Content

- **Unified 2026.12.13**: all 8 plugins in the ecosystem share this version; this repository has no feature changes and fully carries over the 2026.12.12 work (shared ecosystem AI routing, honest capability display and lv-kit protocol v2).
- **AI goes through the shared ecosystem router (ADR-0169)**: requests prefer the shared route (SiYuan built-in AI → your own key → local Ollama) and only fall back to your own key when the router is missing or every hop fails; a degraded draft is never returned as a real result.
- **Honest capability display**: settings state whether you are on the "shared ecosystem router" or "own key only", so you no longer have to guess which features are available.
- **"SiYuan AI only" stops over-blocking**: with that policy on and the shared route available, only the SiYuan channel is checked, so a usable setup is no longer judged unusable.
- **Settings cleanup and faster preflight**: the Quicker / AHK / Raycast / cURL samples are gone, leaving the `window.xiaolvCommon` bridge docs and example; AI preflight now only lists models and probes the Ollama port instead of running the whole chain.
- **Ecosystem base (lv-kit)**: AI routing moves to protocol v2 with one shared router instance per page; the overall wait is now a real hard budget instead of open-ended waiting; a new read-only destination preflight shows each plugin's real first hop and whether data leaves the device; tier 5 is fixed to the "offline rule draft" label; tier copy drops over-promises (tier 4 documents ~45s per call and a 100/day cap).

![Live Demo](assets/demo-xiaolv-common.webp)

> 📺 Full interactive guides & HD video walkthroughs: [Lv Common Official Docs](https://docs.68298100.xyz/22-常用/22.1-常用-介绍篇) · [Ecosystem Integration Guide](https://docs.68298100.xyz/40-插件联动指南)

<details>
<summary>View Historical Release Highlights (v2026.12.3 and earlier)</summary>

- **v2026.12.3 (2026-12-02 Ecosystem Hotfix & Style Isolation Release)**: Cross-version `lv-kit` style isolation (`<style id="lv-chunk-style-...">`), monotonic version guard, and Compass CSS self-healing.

- **v2026.12.2 (2026-12-02 Wave 1B Sharding & Kit UX Release)**: Consolidated `local-ui-prefs.ts` into `localStorage` without polluting `state.json`/Vault, plus `doc#59` minimalist notifications and 7 Compass fixes.

- **v2026.12.1 (2026-12-02 Wave 1A Ecosystem Hardening & Kit Release)**: Integrated `WeakMap`-backed `callerProof` + live host-registry verification and Wave 1A shared `lv-kit` hardening.

- **v2026.12.0 (2026-12-01 Safety Hemostasis & Kit Consistency Release)**: Shared `lv-kit` alignment (`listOpenNotebooksStrict` fail-closed probe) and ecosystem reliability contract sync.

- **v2026.11.1 (2026-11-30 Ecosystem v4.1 CalVer Milestone)**: P0 Quick-Edit/Omni block fidelity & attribute restore, P1 inline expansion token safety, and P2 XSS/target cleanup.

- **v0.10.97 (2026-11-30 v4.0.1 Release)**: Shared `lv-kit` disk persistence for toggles and `make-superblock-card` catalog entry.

- **v0.10.96 (2026-11-30 v4.0 Release)**: Shared `lv-kit` slimming, Task Horizon compatibility, Block Assistant 8px right-slot corridor, and release gate closure.

- **v0.10.95 (2026-11-30 v3.1 Release)**: Build/marketplace fixes, `exam.statsRead` & `captureQuote` bridge closure, `lv-kit` Plan B Block Assistant, and Android/desktop-mirror fixes.

- **v0.10.94 (2026-11-29 V3 Release)**: Native doc-section (`custom-sy` IAL) projection, clipboard privacy shield, prebuilt pinyin indexing, and `lv-kit` v210 R3 UI/Block-Assistant polish.

- **v0.10.93 (2026-11-28 V2 Release)**: Shared `lv-kit` v200 slimming, restored SiYuan `litheness` compass icon, `lvSnapshotVault` disaster recovery, and `lvAiGate` privacy gate.

- **v0.10.92 (2026-11-27 Maintenance Release)**: Graphite-Mist 3-screen redesign, home recent clipboard strip, and multi-round walkthrough polish.

- **v0.10.91 (2026-11-26 Milestone Release)**: Compact topbar & unmasked floating, high-density cards, standalone always-on-top desktop float window, shared Launchpad/AI Router/Block Assistant hubs, `.lv-ai-thinking` AI wait UX, and zero `:has()` / zero heavy-blur 60fps polish.
</details>

---

## 💡 Why Lv Common?

In our daily writing, coding, communicating, and administrative workflows, we repeatedly type the same information: billing details, customer replies, well-tuned AI prompts, boilerplate SQL, and code snippets.

Traditional solutions fall short:
- **Pain point 1: External clipboard managers detach from your knowledge base**
  Data in external tools forms isolated silos without bi-directional links back to notes and loses contextual relevance.
- **Pain point 2: Static templates cannot adapt to dynamic contexts**
  Copied templates often require manual edits (client name, date, amount, options), leading to frequent typos.
- **Pain point 3: High-value snippets across notes are hard to retrieve instantly**
  Valuable quotes and configs buried in your notes require tedious manual searching, disrupting your workflow.

**Lv Common's Solution**:
- **Anchored to real SiYuan blocks**: Every item is backed by a native SiYuan block with full metadata attributes and bi-directional links.
- **8 content forms out of the box**: plain text (`text`), Markdown (`markdown`), code fence (`code`), URL (`url`), image (`image`), attachment (`asset`), block reference (`blockref`), and block structure (`structure`), all previewed and inserted natively.
- **Dynamic variables & macro evaluation**: Embed input fields, date math, random options, currency conversion, and data masking directly into templates.
- **Sub-second Pinyin search & Omni-Search**: Instant recall via initial letter abbreviations, alias Tab direct insertion, and zero-SQL full-notebook search.
- **Cross-app global usability**: Open APIs, window bridges, and scripts for Quicker, Raycast, and AutoHotkey.

---

## 🎯 Five Primary Use Cases

| Scenario | Typical Content | Key Features |
| :--- | :--- | :--- |
| **👩‍💼 Customer Support & Operations** | Canned replies, refund policies, greeting templates | Interactive form cards `{{xlc:ask:name}}`, greeting macro `{{xlc:greeting}}`, privacy data masking `{{xlc:mask}}`, clean plain-text copy |
| **🤖 AI Prompt Engineering** | Structured CoT prompts, role descriptions, code review rules | Surround selection mode (`⌥⇧W` wraps selected text into prompts), snippet nesting `{{xlc:snippet:...}}`, preset configs |
| **💻 Development & Engineering** | Boilerplate SQL, Docker/K8s commands, regexes, configs | Code fence retention, JSON/Properties conversion, Base64/URL encoding, hash fingerprints, Tab/space indentation |
| **📑 Business, Billing & Invoicing** | Corporate tax IDs, bank accounts, quotation templates | Chinese currency uppercase conversion `{{xlc:currency}}`, multi-line numeric sum & average (`sumNumericLines`), TSV to Markdown table |
| **✍️ Writing & Knowledge Assets** | Academic citation templates, meeting notes, SOP checklists | Pangu spacing (`formatPanguSpacing`), task list batch toggling, line auto-numbering, executive summary extraction |

---

## 📦 Installation & Upgrade

1. **SiYuan Marketplace (Recommended)**: Open `Settings → Marketplace → Plugins` in SiYuan, search for **"Lv Common"** (`小驴常用`), and click Install & Enable.
2. **Manual Offline Install / Rollback**:
   - Extract `package.zip` (or rollback archive `package-v0.10.96.zip`) into `<workspace>/data/plugins/xiaolv-common/`;
   - Enable **Lv Common** in `Settings → Plugins`.

---

## 🚀 3-Step Quick Start

### 1. Configure Library Document
Upon first launch, an onboarding dialog will appear:
- **Create Dedicated Library Doc (Recommended)**: Automatically creates a `Common Library` document in an existing notebook;
- **Create Dedicated Notebook**: Isolates your common assets in a separate notebook;
- **Bind Existing Document**: Uses any existing document as the storage target.

### 2. Capture Content Assets
- **Shortcut**: Press `⌥⇧N` (or `Alt+Shift+N`) to open the creation form;
- **Selection Capture**: Select text in the editor and click the Lv Common icon in the floating toolbar;
- **Clipboard Assetization**: Switch to `📋 Clipboard` view in the search dialog, select a snippet, and press `Alt+S`;
- **Omni-Search Capture**: Search all notes in the workspace and press `Alt+S` to capture any block.

### 3. Instant Recall & Invocation
- **Open Launcher**: Click the top toolbar icon or use the hotkey;
- **Pinyin Search**: Type initial letters (e.g., `cwbx` for `财务报销`);
- **Action Matrix**:
  - `Enter`: Insert directly at current editor cursor;
  - `Ctrl + Enter` (Mac: `⌘ + Enter`): Copy plain text / rich HTML to clipboard;
  - `Shift + Enter`: Insert as a live synced embed block;
  - `Alt + Enter`: Insert as a SiYuan block reference (`((id 'anchor'))`);
  - `Alt + 1 ~ 9`: Quick insert corresponding row item;
  - `Alt + Shift + 1 ~ 9`: Quick copy corresponding row item;
  - `Space`: Open Quick Look centered preview modal.

---

## 🛠️ Core Capabilities & Functions Overview

### 1. Native Block Asset Single Source of Truth
- **Native Block Storage**: All snippets, templates, and text assets are stored in native SiYuan blocks with `custom-xlc-*` attributes. Zero proprietary sidecar database lock-in; blocks remain searchable, editable, and linkable even without the plugin.
- **Rich Content Types**: First-class support for Plain Text, Markdown, Code (with auto syntax highlighting), Web URLs, Images, Assets, Block References, and Complex Composite Structures.
- **Multi-Dimensional Tagging**: Predefined semantic color badges (`Red`, `Orange`, `Green`, `Blue`, `Purple`) alongside infinite hierarchical `/` slash tags for flexible cataloging.
- **Zero-SQL Redline**: Strictly enforces standard kernel document tree APIs, eliminating `/api/query/sql` to prevent kernel lockups and database corruption.

### 2. Interactive Parameterized Form & Dynamic Macros
- **On-Demand Variable Forms**: Embed `{{xlc:ask:client_name}}`, `{{xlc:ask:plan|Basic,Pro,VIP}}`, or textareas. Entering hotkey prompts a focused popup with instant preview.
- **Preset Configuration Memory**: Save frequently used variable combinations (e.g., standard quotation vs. discounted quotation) for 1-click filling without retyping.
- **Rich Dynamic Macro Engine**:
  - **Date & Time**: `{{xlc:date}}`, `{{xlc:date|+3d}}`, `{{xlc:date|tomorrow}}`, `{{xlc:timeago|timestamp}}`, `{{xlc:lunar:year}}`;
  - **Math & Security**: `{{xlc:calc|100*1.13}}` (recursive-descent parser), `{{xlc:password|16}}`, `{{xlc:uuid}}`, `{{xlc:nanoid}}`, `{{xlc:fingerprint}}`, `{{xlc:checksum}}`;
  - **Text & Transformation**: `{{xlc:currency}}` (Chinese uppercase), `{{xlc:thousands}}`, `{{xlc:radix}}`, `{{xlc:case:camel}}`, `{{xlc:obfuscate}}`, `{{xlc:plural}}`, `{{xlc:initials}}`, `{{xlc:truncate}}`, `{{xlc:btruncate}}`, `{{xlc:mask}}`, `{{xlc:smask}}`, `{{xlc:censor}}`, `{{xlc:pad}}`, `{{xlc:seq}}`, `{{xlc:repeat}}`, `{{xlc:center}}`, `{{xlc:slash}}`, `{{xlc:revwords}}`, `{{xlc:randomname}}`, `{{xlc:if}}`, `{{xlc:shuffle}}`;
  - **Structure & Context**: `{{xlc:snippet:title}}` nested expansion, `{{xlc:selection}}` selection surround placeholder, `{{xlc:template}}` key-value interpolation.

### 3. Sub-Second Pinyin Retrieval & Omni-Search Penetration
- **Full Pinyin & Initial Abbreviation Indexing**: Search `cwbx` to immediately match `财务报销`, with real-time matched character highlights.
- **Workspace-Wide Omni-Search**: Search all blocks across the entire workspace notebook library via `@` or `/` prefix; assetize high-value snippets into Common Library with `Alt+S`.
- **Frecency Intelligent Ranking**: Merges access frequency with time decay (recent 24h, 7d, 30d, 90d weights) to ensure most relevant items float to the top.
- **Recall Alias Direct Insertion**: Assign short aliases (e.g. `addr`) to items; type in editor and press `Tab` to insert instantly without opening search modal.

### 4. Universal Clipboard & Text Cleansing Engine
- **80+ Pure Utility Functions**: Clean and transform text in 1 click from search dialog action menu or creation form toolbar.
- **CJK Typography Formatting**: Pangu Chinese-English spacing, punctuation correction, NBSP and trailing whitespace stripping, CJK visual width measurement.
- **Markdown Document Processing**: Heading-list bidirectional conversion, table column alignment & key-value/CSV conversion, footnote re-indexing, code fence language tagging, blockquote flattening, inline formatting stripping, task list status inversion & progress tracking.
- **List & Data Processing**: Numeric range filtering, list shuffling, list indentation shifting, alphabetical grouping, delimiter sniffing & conversion, deduplication with count.

### 5. Multi-Mode Output Matrix & Quick Look
- **5-Way Insertion Matrix**:
  - `Enter`: Insert plain/Markdown text directly into editor cursor;
  - `Ctrl + Enter` (Mac: `⌘ + Enter`): Copy plain text or rich HTML to system clipboard;
  - `Shift + Enter`: Insert as a live synchronized embed block (`{{id}}`);
  - `Alt + Enter`: Insert as a standard bi-directional block reference (`((id 'anchor'))`);
  - `⌥ + ⇧ + W`: Wrap current selected editor text with snippet template (Surround Mode).
- **Sequential Paste Queue (Stacking)**: Multi-select items to form a queue, then sequentially paste items one by one with `⌥⇧Q`.
- **Quick Look Immersive Modal**: Press `Space` in launcher to open centered large-card preview with syntax highlighting.

### 6. Cross-Application Ecosystem & Protocol Bridges
- **Global External Launcher Direct Access**: Support external tools (Quicker, Raycast, Alfred, AutoHotkey) invoking `window.xiaolvCommon.insertCommonItem()` or protocol commands.
- **Lv Plugin Family Interoperability**: Seamlessly bridges with Lv SpeedSwitch, Lv Checkin, Lv Contacts, Lv Glean, and Lv Exam via the standardized `xiaolv-common/v1` protocol.

### 7. Local-First Privacy, AI Gate & Snapshot Vault
- **100% Local-First**: All snippets and settings live in your SiYuan workspace and local plugin storage — **zero telemetry, zero tracking, zero analytics SDKs**.
- **Unified AI Privacy Gate**: AI features are off by default. Wait cards explicitly label the real destination (`SiYuan Built-in AI`, `User Custom Domain`, or `Local Ollama`). Enabling SiYuan-only AI mode or revoking shared-key permission hard-blocks external AI requests.
- **Cross-Device Snapshot Vault**: `lvSnapshotVault` saves per-device isolated shards under `/data/storage/petal/xiaolv-suite/vault/devices/<deviceId>/` (`manifest.json` + `xiaolv-common.lvsnap.gz`), backing up your common library, templates, trigger rules, and preferences while **strictly excluding clipboard history, stripping any passwords/API keys/tokens, and never overwriting non-empty snapshots from an empty store**.

---

## ⚙️ Settings Reference

| Section | Setting | Key | Default | Description |
| :--- | :--- | :--- | :---: | :--- |
| **📦 Library** | Library Mode & Target | `libraryConfig` | Unconfigured | Choose Dedicated Doc (recommended), Independent Notebook, or Document Tree |
| **⚙️ Preferences** | Prompt for Variables | `insert.promptVariables` | `true` | Prompt a fill-in card when an item contains `{{xlc:ask:...}}` / `{{input:...}}` |
| **⚙️ Preferences** | Record Usage | `insert.recordUsage` | `true` | Track usage count & recency locally for Frecency ranking and ROI insights |
| **⚙️ Preferences** | Clipboard History & Limit | `clipboardHistoryEnabled` / `clipboardHistoryLimit` | `true` / `30` | Capture recent clipboard entries locally (configurable limit 10–100) |
| **🤖 AI Assistant** | Enable AI / Share Content | `ai.enabled` / `ai.shareContent` | `false` / `false` | Reuse SiYuan's configured AI model (zero plugin API keys) for tidy, draft, and `?` search |
| **🔍 Search** | Pinyin / Dynamic Placeholders | `search.pinyin` / `search.placeholders` | `true` / `true` | Enable Chinese Pinyin matching and `{{xlc:...}}` macro evaluation on insert/copy |
| **🔍 Search** | Doc Sections / Tag Projection | `search.docSectionEnabled` / `search.tagProjectionEnabled` | `true` / `true` | Auto-aggregate `##`/`###` sections in library docs and project `#常用语#` tagged blocks |
| **🏥 Health Doctor** | Run Health Check | On-demand | — | Diagnose snippet cycles, missing child snippets, broken placeholders, and dead links |
| **💾 Data & Sync** | Export / Import / Sync Diff | On-demand | — | JSON backup, Markdown pack (with privacy sanitizer), CSV/TSV wizard, Espanso import, and Diff merge |

---

## ❓ Frequently Asked Questions (FAQ)

- **Q1: Where is my data stored? Will uninstalling the plugin lose my snippets?**
  All items are stored as real SiYuan blocks inside your chosen library document/notebook with `custom-xlc-*` block attributes. Even if you uninstall the plugin, your notes and blocks remain intact.
- **Q2: Can I save multi-paragraph bodies, lists, and tables?**
  Yes. Since v0.10.80 a multi-paragraph body is stored inside **one superblock** in the library document, so creating, editing, importing, and the example packs are no longer limited to a single line; all 25 built-in examples install. The only rule: a body line may not start with `{{{` / `}}}` (superblock boundary markers); put them in a code fence if needed. Legacy multi-part items from early versions stay readable with read-only bodies.
- **Q3: How do `:shortcode` triggers work?**
  Assign a shortcode like `:wk` or `:bug` when creating/editing an item (or import from Espanso). Typing `:wk` in search boosts it to the top (+500) and lets you press `Tab` or `Enter` to insert immediately.

---

## 🔒 Security Baseline & Known Boundaries

- **Item container (superblock)**: Each item is one top-level block in the library document; multi-paragraph bodies live inside one superblock and item metadata stays on that block's `custom-xlc-*` attributes. End-to-end write, read-back, update, delete, and example pack round-trips are verified on SiYuan `v3.8.4+` / `v3.9+` kernels and real desktop frontends (full user guide at [Lv Common Official Docs](https://docs.68298100.xyz/22-常用/22.1-常用-介绍篇)).
- **Zero-SQL Redline**: Strictly zero calls to `/api/query/sql`; all operations rely on official structured APIs.
- **Mobile Environment**: Touch and image clipboard operations on Android operate under graceful fallbacks.

---

## 🆕 Historical Release Highlights

<details>
<summary><b>📜 View Historical Release Highlights (v0.10.84 and earlier · Full history in CHANGELOG.md)</b></summary>

- **v0.10.84 ~ v0.10.80**: Launchpad convergence debounce, Epoch 7 ecosystem hubs (`lvNotify` / `lvTicker` / `withDocLock` / `lvSurfaceStack` / `lvAi` / `lvActivity` / `lvBackup` / `lvOmnisearch`), Starter Packs Hub, Floating Mini Mode (`Alt+M`), clipboard-to-asset promotion, Protyle inline `/clip` slash triggers, and multi-paragraph superblock item containers.
- **v0.10.0 ~ v0.10.79**: Pure text cleansing toolbox (80+ utility functions), `:shortcode` triggers, Sync Diff & CSV/TSV wizards, and native block single-source-of-truth storage.

> 📌 For the complete version evolution history, please refer to [CHANGELOG.md](./CHANGELOG.md) or [Lv Common Official Docs](https://docs.68298100.xyz/22-常用/22.1-常用-介绍篇).
</details>

---

## ⌨️ Shortcut Reference

| Windows/Linux | macOS | Context | Description |
| :--- | :--- | :--- | :--- |
| `Alt + Shift + N` | `⌥ + ⇧ + N` | Global | Open new item creation form |
| `Alt + Shift + V` | `⌥ + ⇧ + V` | Global | Fast capture clipboard content into library |
| `Alt + Shift + W` | `⌥ + ⇧ + W` | Editor | Surround current selected text with template |
| `Alt + Shift + Q` | `⌥ + ⇧ + Q` | Global | Paste next item from continuous paste queue |
| `Enter` | `Enter` | Launcher | Insert selected item at editor cursor |
| `Ctrl + Enter` | `⌘ + Enter` | Launcher | Copy selected item as text/rich-text to clipboard |
| `Shift + Enter` | `Shift + Enter` | Launcher | Insert selected item as live synced embed block |
| `Alt + Enter` | `⌥ + Enter` | Launcher | Insert selected item as standard block reference |
| `Alt + 1 ~ 9` | `⌥ + 1 ~ 9` | Launcher | Lightning insert: insert corresponding numbered item |
| `Alt + Shift + 1 ~ 9` | `⌥ + ⇧ + 1 ~ 9` | Launcher | Lightning copy: copy corresponding numbered item |
| `Space` | `Space` | Launcher | Open/close centered Quick Look preview modal |
| `Tab` | `Tab` | Launcher | Quick recall alias match or toggle focus to preview |
| `Alt + S` | `⌥ + S` | Launcher | Capture clipboard snippet or note block into library |
| `Alt + M` | `⌥ + M` | Launcher | Toggle ultra-compact Floating Mini Mode / standard mode |
| `Alt + T` | `⌥ + T` | Launcher | Cycle search scopes (All / Common / Recent / Star / Clip / Omni) |
| `Alt + P` | `⌥ + P` | Launcher | Toggle pin window mode for continuous usage |
| `Alt + Shift + D` | `⌥ + ⇧ + D` | Global | Toggle open/close snippet Dock panel |

---

## 🐴 Lv Plugin Ecosystem

| Plugin | Core Purpose | Repository |
| :--- | :--- | :--- |
| **Lv Checkin** | Local-first habit tracking, countdowns, and yearly heatmaps | [xiaolv-suite/siyuan-checkin](https://github.com/xiaolv-suite/siyuan-checkin) |
| **Lv Home** | 1-to-1 `.sy` household archive, expiry alerts, and LifeLog sync | [xiaolv-suite/siyuan-home](https://github.com/xiaolv-suite/siyuan-home) |
| **Lv Contacts** | One-person-one-doc PRM, offline China map, and pre-meeting briefs | [xiaolv-suite/siyuan-contacts](https://github.com/xiaolv-suite/siyuan-contacts) |
| **Lv Glean** | Deep reading library, grounded library Q&A, and 4 academic citations | [xiaolv-suite/siyuan-glean](https://github.com/xiaolv-suite/siyuan-glean) |
| **Lv Cards** | Native FSRS flashcards, SiYuan 3.9 V2 compatibility, and authoring studio | [xiaolv-suite/siyuan-lv-cards](https://github.com/xiaolv-suite/siyuan-lv-cards) |
| **Lv Exam** | Timed mock exams, targeted wrongbook drills, and A4 dual-column printing | [xiaolv-suite/siyuan-exam](https://github.com/xiaolv-suite/siyuan-exam) |
| **Lv Common** | Native block snippets, dynamic variable forms, and safe clipboard history | [xiaolv-suite/xiaolv-common](https://github.com/xiaolv-suite/xiaolv-common) |
| **Lv SpeedSwitch** | Instant tab switcher, sequential snippet stack, snippet lab, and FAB | [xiaolv-suite/siyuan-speed-switch](https://github.com/xiaolv-suite/siyuan-speed-switch) |

---

## 💬 Community & Feedback

- **Community & Feedback QQ Group**: **871707735**
- **Issue Tracker**: [GitHub Issues](https://github.com/xiaolv-suite/xiaolv-common/issues)
- **License**: [MIT License](./LICENSE)
