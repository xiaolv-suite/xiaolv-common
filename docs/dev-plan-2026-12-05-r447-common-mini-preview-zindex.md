# R447 · 常用迷你预览浮层宿主层级对齐（2026-12-05 · T-0859 / 20261205-01）

## 一、任务背景

全生态 2026.12.7 审计（P2 · UI 层级）发现：`src/styles/index.scss` 的 `.xlc-mini-preview-popover` 固定 `z-index: 99999`。迷你模式悬停预览浮层挂在 `document.body`，会压住宿主后续打开的确认框/原生 Dialog，破坏「确认框必须位于最上层」的交互契约。

任务边界：仅修 Common 的迷你预览浮层层级与卸载路径，不改其他仓、不 build/live/sync/Git；测试与 `pnpm run check` 留给串行复验统一执行。

## 二、T-0859 / 20261205-01 实施记录

| 任务 ID | 对应标识 | 所属模块 | 状态 | 实施与验证证据 |
|---|---|---|---|---|
| **T-0859** | **20261205-01** | **迷你预览浮层宿主 zIndex 对齐与 Esc/外部/销毁卸载** | **已实施，待串行复验** | 1. **纯函数（`src/model/mini-mode.ts`）**：新增 `resolveMiniPreviewZIndex(hostZIndex)`——宿主未就绪回落 `1000`；宿主有效时 `host + 10`；负数/字符串/NaN 回落 1000，禁止写死 99999。<br>2. **层级写入（`src/ui/dialog.ts`）**：创建 `.xlc-mini-preview-popover` 时读取 `window.siyuan?.zIndex` 并写入 `popover.style.zIndex`；CSS 删除静态 `z-index: 99999`（`src/styles/index.scss`）。<br>3. **卸载路径（`src/ui/dialog.ts`）**：<br>   - Esc：迷你预览已开/待开时优先 `preventDefault + stopPropagation + hideMiniPreviewPopover()` 并 return，不误关搜索弹窗；<br>   - 点击外部：`pointerdown` capture 监听，点击气泡外（含弹窗其他区域）立即卸载；`hideMiniPreviewPopoverDOM()` 成对移除监听；<br>   - 主窗关闭/销毁：`destroy()` 原有 `hideMiniPreviewPopover()` 兜底，同时释放 outside listener 与 `miniPreviewCache`。<br>4. **测试（`tests/r440-mini-mode-rebuild.test.cjs`）**：新增 `20261205-01 / P2 UI 层级`，覆盖纯函数边界值、CSS 无 `z-index:`/`99999`、源码读取宿主 zIndex、outside add/remove、Esc 先卸载预览、destroy 兜底。<br>5. **验证状态**：按本轮约定未执行 `pnpm run check` / `node tests/run-tests.cjs`，待 lead 串行复验；未 build/live/commit/push。 |

## 三、修改文件清单

1. `src/model/mini-mode.ts`：新增 `resolveMiniPreviewZIndex` 纯函数。
2. `src/ui/dialog.ts`：迷你预览创建时写动态层级；Esc 优先卸载；outside pointerdown 卸载；hide/destroy 成对清理监听。
3. `src/styles/index.scss`：移除 `.xlc-mini-preview-popover` 的静态 `z-index: 99999`。
4. `tests/r440-mini-mode-rebuild.test.cjs`：新增 T-0859 / 20261205-01 契约测试。
5. `docs/adr/0168-mini-preview-host-zindex-stack.md`：记录 host zIndex 取舍（新建 ADR，检查 0165/0166 后确认无重复主题）。
6. `docs/dev-plan-2026-12-05-r447-common-mini-preview-zindex.md`：本实施记录。

## 四、验收口径（待串行）

- 迷你搜索弹窗 hover 条目 → 气泡出现，层级应高于宿主当前 Dialog，但不高于其后打开的原生确认框。
- 气泡打开时按 Esc：只关气泡，搜索弹窗保持；再按 Esc 才关闭搜索弹窗。
- 点击弹窗其他区域或气泡外：气泡立即消失，无残留 `.xlc-mini-preview-popover`。
- 关闭主窗：无残留气泡 DOM 与 `pointerdown` 监听。
- 宿主机 `window.siyuan.zIndex` 缺失/为 0：气泡回落到 1000，仍可正常显示。
- 串行复验命令：`node tests/run-tests.cjs`、`pnpm run check`。

## 五、边界与后续

- 本轮只处理 mini-preview；同文件 `src/ui/dialog.ts:6687` 的复制格式菜单仍有硬编码 `99999`，不属于本任务，后续可另开小单统一改用同一 host zIndex helper。
- B-001/B-005/B-006 等历史边界未触碰；未做 Electron 真机、GitHub 或发版动作。
