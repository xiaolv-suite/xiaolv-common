# 小驴常用 i18n 中文字面量扫描与基线门禁（topic#158 WP4）

> 目标：把 i18n 治理从「词典 zh/en parity」推进到「用户可见层中文字面量存量只降不增」。
> 脚本：`scripts/check-i18n-literals.cjs`；基线：`tests/fixtures/i18n-literals-baseline.json`；测试：`tests/i18n-literals.test.cjs`；npm 脚本：`pnpm run check:i18n-literals`。

## 扫描范围

- 扫描根：`src/ui`、`src/service`、`src/index.ts` 下的 `.ts` / `.tsx` 源文件（`src/index.ts` 为插件入口菜单/通知等用户可见文案）。
- 不扫描：`src/libs/**`（外部同步的共享生态 kit，不属本插件私有 UI）、`src/model/**`、`src/kernel/**`、`tests/**`、`fixtures/**`、`node_modules/**`、任何 `*.test.ts` / `*.spec.ts`。
- 仅统计**含汉字**（`\u3400-\u4dbf`、`\u4e00-\u9fff`）的字符串字面量（`'...'`、`"..."`）与模板字面量（`` `...` `` 静态片段；模板 `${...}` 表达式内的独立字符串节点分别判断）。纯符号、数字、ASCII、emoji 字面量自然不计。
- 词法扫描为脚本内自实现的轻量 TS/JS 状态机（零外部依赖），跳过注释、正则字面量与嵌套结构，不按行用正则猜字符串。

## 白名单 / 豁免规则（已写入脚本与基线 `exemptRules`）

以下情形不计入基线，也不触发门禁：

1. **注释**：`//` 行注释、`/* ... */` 块注释、JSDoc 内容全部跳过。
2. **日志 / console**：`console.log/warn/error/info/debug/...(...)` 调用实参内的所有字符串/模板字面量跳过（含嵌套表达式，如 `console.log(foo("中文"))`；兼容 `console?.log(...)` 与 `console["log"](...)`）。
3. **URL**：完整 URL 字面量（以 `http://`、`https://`、`ws://`、`wss://`、`ftp://`、`file://`、`mailto:` 开头）跳过；混在用户文案中的 URL 不在此列。
4. **纯符号 / 非中文**：不含汉字的字面量（符号、数字、ASCII、emoji、纯标点）不计。
5. **正则字面量**：`/.../flags` 跳过，不作为字符串统计。
6. **测试与共享/非可见层**：测试路径、fixture、`src/libs` 共享 kit、`src/model`、`src/kernel` 不在扫描范围。
7. 当前未设置任何按文件/按行的「人工白名单」例外；若未来确需例外，须在脚本 `EXEMPT_RULES` / 基线 `exemptRules` 与本文写明原因并评审。

## 基线与门禁规则（只降不增）

- 基线文件：`tests/fixtures/i18n-literals-baseline.json`（`schemaVersion: 1`），记录 `scanRoots`、`exemptRules`、`total` 总数与 `files` 逐文件计数（仅列 >0 文件，路径为相对仓库根的 POSIX 路径，键排序稳定）。
- 门禁对比：
  - 当前任一文件计数 **>** 基线中该文件计数（基线中不存在的新文件 >0 视为基线 0）→ 失败并报告 `文件: 当前 > 基线（+增量）`；
  - 当前总数 **>** 基线 `total` → 失败；
  - 当前计数 **≤** 基线 → 通过；下降时输出提示可用 `--write-baseline` 下调基线并审阅 diff。禁止上调基线来绕过门禁（只降不增）。
- 接入点：
  - 测试：`tests/i18n-literals.test.cjs` 随 `pnpm test`（`tests/run-tests.cjs` 自动发现 `*.test.cjs`）执行，校验仓库当前不超基线，并单测词法口径与「新增/增长失败、下降通过」规则；
  - 独立命令：`pnpm run check:i18n-literals` / `node scripts/check-i18n-literals.cjs`；
  - 本分支未改动现有 `check:ui` 等门禁脚本，仅在 `package.json` 增加 `check:i18n-literals` 脚本入口。
- 命令：
  - `node scripts/check-i18n-literals.cjs`：门禁（超基线退出 1）
  - `node scripts/check-i18n-literals.cjs --json`：机器可读结果
  - `node scripts/check-i18n-literals.cjs --list`：列出当前命中 `文件:行 片段`
  - `node scripts/check-i18n-literals.cjs --write-baseline`：写/下调基线快照（仅在确认只降不增或首次建基线时使用）
  - `node scripts/check-i18n-literals.cjs --baseline <file> --root <dir>`：测试/调试覆盖

## 本轮已修批次（dialog.ts 用户可见文案）

1. **新增双语键（16 个 `gm.*` 键，zh-CN/en 键集合各 1020→1036 保持一致，未改任何已有键/英文键语义）**：
   - `gm.all`（全部常用 / All items）— 手机顶栏标题、桌面主标题、左侧 rail「全部」
   - `gm.addFavorite`（+ 收藏常用 / + Add favorite）— 手机顶栏与桌面头部新建按钮
   - `gm.favorite`（收藏常用 / Add favorite）— rail 快捷新建按钮
   - `gm.mainSubtitle`（高频项置顶一键直达，其余按分组清爽收纳 / Pin frequent items for one-click access; keep the rest tidy in groups）— 桌面主标题副文案
   - `gm.more`（更多 ▾ / More ▾）— 桌面头部更多菜单按钮
   - `gm.brandSubtitle`（高频内容库 / Frequently used library）— rail 品牌副标题
   - `gm.paletteTitle`（打开极速搜索面板 (Alt+M) / Open quick search palette (Alt+M)）— rail 面板按钮 title
   - `gm.paletteAria`（打开极速搜索面板 / Open quick search palette）— rail 面板按钮 aria-label
   - `gm.quickViews`（快速视图 / Quick views）— rail 分组标题
   - `gm.pinned`（置顶常用 / Pinned）— rail「置顶」按钮
   - `gm.recent`（最近使用 / Recently used）— rail「最近」按钮
   - `gm.clipboardHistory`（剪贴板历史 / Clipboard history）— rail「剪贴板」按钮
   - `gm.lexicon`（个人词库 / Personal lexicon）— rail「个人词库」按钮
   - `gm.groups`（内容分组 / Groups）— rail 内容分组标题
   - `gm.newGroup`（新建内容分组 / New group）— 新建分组按钮 title + aria-label
   - `gm.settings`（偏好与维护 / Preferences & maintenance）— rail 底部设置入口
2. **改动位置**：均在 `src/ui/dialog.ts`，共 20 处字面量（手机顶栏 2、桌面头部 4、石墨清雾 rail 14）改为 `this.deps.t("gm.*")`；未改英文键语义与已有 key，未改业务逻辑/布局/样式。
3. **未纳入本批**：其余约 3600 处存量硬编码中文仍保留在基线中（含 `dialog.ts` 其余大段话术分组/迷你模式/提示文案，以及 `prompt-pack` 内置预设内容等），后续按批迁移；本轮不试图一次清零，也不修改共享 kit/模型层。

## 本轮基线数字（2026-12-21）

- 基线构建时扫描（`scanRoots`: `src/ui`、`src/service`、`src/index.ts`，65 个文件有命中）：**修复前 3647** → **修复后基线 3627**（净降 **20**，均为上述 `dialog.ts` 20 处字面量；`src/ui/dialog.ts` 1103 → 1083）。
- 当前基线快照 `total = 3627`，逐文件计数见 `tests/fixtures/i18n-literals-baseline.json`；门禁实测 `i18n-literals ✓：当前 3627（基线 3627，差值 +0）`。
- 说明：既有 `scripts/i18n-audit.cjs` 的临时行级统计约 3631 条（含 console/URL/注释/多行模板口径差异），本门禁改用词法扫描后的实际存量约 3600 级；修复前后只降 20，不改变其余存量。
