# ADR 0168：迷你预览浮层跟随宿主 zIndex 栈

- **状态**：已采纳（2026-12-05，待串行验证）
- **任务**：T-0859 / 20261205-01
- **来源**：全生态 2026.12.7 审计 P2 · UI 层级（常用 `src/styles/index.scss:5835` 固定 `z-index: 99999`）

## 背景

迷你搜索弹窗的条目悬停预览 `.xlc-mini-preview-popover` 挂载在 `document.body`，用于展示长文/代码预览。原实现用固定 `z-index: 99999` 保证浮层可见，结果是：

1. 浮层会压住宿主随后打开的原生确认框/Dialog（思源 `Dialog` 通过递增 `window.siyuan.zIndex` 排队）；
2. 层级语义脱离宿主栈，任何新弹层只要低于 99999 都会被错误遮挡；
3. 浮层在 Esc、点击外部、主窗关闭时没有统一的即时卸载路径，残留 DOM 会继续占据最高层。

既有 ADR 0165（superblock/容器通路与浮层收敛）与 0166（Dialog token 作用域）都不涉及宿主 zIndex 决策，本 ADR 不重复既有结论。

## 决策

1. **移除 CSS 静态层级**：`.xlc-mini-preview-popover` 不再声明 `z-index`，避免样式层覆盖运行时。
2. **打开时按宿主栈取值**：`resolveMiniPreviewZIndex(window.siyuan?.zIndex)`：
   - 宿主未就绪、0、负数、非数字 → 回落 `1000`；
   - 宿主有效 → `host + 10`；
   - 不使用 99999、不使用最大整数。
   迷你预览是 hover 辅助浮层，只需求「高于当前宿主 Dialog」；后打开的原生确认框会获得更大的 `siyuan.zIndex`，自然排在其上。
3. **不注册 `lvSurfaceStack`**：该栈是 focus-trap/Esc 仲裁原语；迷你预览是鼠标悬停浮层，不接管焦点，不注册为 modal/sheet，避免把 hover 预览变成键盘模态面。
4. **统一卸载**：Esc 优先卸载气泡并 `return`（不关搜索弹窗）；`pointerdown` capture 点击气泡外立即卸载；`destroy()`/`hideMiniPreviewPopoverDOM()` 兜底并移除 outside 监听，避免监听器泄漏。
5. **保留宿主后续弹层优先**：不承诺预览永远置顶；用户主动打开确认框/新 Dialog 时，预览让位。

## 备选方案

- **CSS 变量 `--xlc-layer-popover: 10`**：只解决插件内部层级，无法高于宿主动态 `siyuan.zIndex`，且固定值会再次脱轨。
- **设置 2147483647**：与 99999 同类问题，永久压住宿主确认框。
- **挂到 Dialog 容器内部**：可借宿主机层叠上下文，但气泡需贴视口定位、会受容器 `overflow`/`transform` 裁剪，且跨弹窗复用成本高。
- **注册 `lvSurfaceStack`**：为 hover 浮层引入完整 focus trap/Esc 仲裁，过度设计并会改变键盘焦点链路。

## 影响

- 正向：确认框/弹窗层级顺序恢复；气泡不再跨宿主遮挡；Esc/外部点击/销毁三条路径均可卸载。
- 约束：宿主 zIndex 缺失时回落 1000；若宿主版本不维护 `siyuan.zIndex`，气泡仍能显示，但「永远置顶」不再保证（这是本 ADR 有意放弃的行为）。
- 后续：同文件复制格式菜单仍有独立硬编码 `99999`（不属本任务），可在后续小单中复用同一 helper。
- 验证：`tests/r440-mini-mode-rebuild.test.cjs#20261205-01` 覆盖纯函数/源码契约；真实浏览器与宿主确认框叠层走查待串行复验/构建窗口补充。
