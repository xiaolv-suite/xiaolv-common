# ADR 0170：全域搜索范围语法闭环与词库模态动态层级（阶段 1 X-01/X-02/X-06）

- **状态**：已采纳（2026-12-19，本地实现与单测；真实宿主待复验）
- **任务**：阶段 1 逐仓 S 级缺陷 · 小驴常用 X-01 / X-02 / X-06
- **来源**：`D:/思源插件/docs/2026-12-18-全生态2026.12.22复盘与下一版本优化方案-v1.md` B-P2-04（X-01）、B-P2-05 词库模态 4000（X-02）、X-06

## 背景

1. `parseOmniQueryScope` 已解析 `in:/path:/book:/type:/tag:/cat:/-排除`，但「全库笔记」文档分支只取 `parsed.keyword` 调 `searchDocs`；`tag:/cat:` 无消费方，非法 `type:` 值被静默吞掉；只有范围语法没有关键词时还会把原始 `in:xxx` 当关键词发给内核。
2. 词库四个模态（新建/导入/AI 候选/导出）直接挂 `document.body` 且 CSS 写死 `z-index: 4000`，压过 lv-kit 确认框 1350，也未注册 `lvSurfaceStack`。
3. 一步收藏回执只有「查看」「撤销」两个动作，缺少直达编辑入口。

## 决策

### X-01 范围语法
- `in:/path:` 对文档结果按 hPath **目录边界**过滤（`/工作` 不命中 `/工作台`），块结果同时由内核 `paths` 与返回后守卫过滤。
- `book:/box:` 先经 `lsNotebooks` 把名称或 ID 解析为笔记本 ID（名称大小写不敏感），再约束 `searchDocs` 的 `box` 与 `fullTextSearchBlock` 的 `notebook`；统一检索只解析一次。
- `type:` 支持 code/heading/quote/math/table/list/paragraph/doc 及既有中文/单字母别名；文档分支仅在含 `d` 时返回，块分支对返回命中按 `hit.type` 二次守卫。
- `-排除词` 对块（正文+hPath）与文档（hPath+name）都做剔除。
- `tag:`/`#标签`/`cat:` 及非法/空值 token（如 `type:image`、`in:`）从关键词剥离；原阶段 1 将 `tag:/cat:` 记入 `unsupportedTokens`，2026-12-28（12.52）已补齐全库过滤：`tag:`/`#标签` 按 SiYuan 块 `tag` 字段（inline `#标签#`）层级匹配后过滤，`cat:` 按 hPath 目录/末级分类匹配；无标签数据的文档/命中安全返回空；`type:image`、空值 `tag:`/`cat:` 等仍记入 `unsupportedTokens`，由搜索框状态区用 `buildOmniScopeNotice` 提示；只有范围语法没有关键词时不发内核请求并提示补关键词。
- `searchAllNotesUnified` 共享一次解析与笔记本解析，块/文档过滤语义完全一致。

### X-02 词库模态层级
- 新增 `src/ui/lexicon-modal-layer.ts`：`resolveLexiconModalZIndex(hostZIndex)` 取 `min(1349, max(1300, host+1))`，无宿主回落 1300，上限 1349 低于 lv-kit 确认框 1350；打开时写回 `window.siyuan.zIndex` 让后续原生对话框排在其上。
- 四个词库模态统一经 `applyLexiconModalLayer` 写入内联 `z-index` 并注册 `lvSurfaceStack`（`type: "dialog", layer: "modal"`），Esc 走栈仲裁；移除各自重复的 document keydown 监听，保留原有 focus trap 与关闭/恢复焦点行为。
- `_lexicon.scss` 移除 `z-index: 4000`，仅保留 `var(--lv-z-modal, 1300)` 作为无 JS 兜底。

### X-06 一步收藏回执
- `capture-deps.ts` 抽出 `buildQuickCaptureReceiptActions`：动作顺序「查看（主）/ 编辑 / 撤销」。编辑经 `library.getItem(itemId)` 读取真实条目后调用 `openEditDialog`；读取或打开失败时明确报错，不打开空编辑框。撤销语义不变。

## 影响与验证

- 范围过滤、未支持 token 提示、无关键词短路、类型/笔记本/排除词组合均有单测（`tests/x01-omni-scope.test.cjs`）；UI 状态区提示接线在 `dialog.ts`。
- 动态层级纯函数 + 静态守卫 + Chrome 390×844 真实离屏浏览器 Esc/焦点/栈释放验证（`tests/x02-lexicon-layer.test.cjs`）；静态守卫已做注入 4000 负向验证。
- 回执三动作与失败分支单测（`tests/x06-quick-capture-edit.test.cjs`）；i18n 双语键补齐。
- 真实思源宿主（桌面/移动、浅/深、与系统确认框叠层）尚未现场走查，按纪律标注「尚未验证」。
