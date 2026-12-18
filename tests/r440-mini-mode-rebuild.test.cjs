"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {miniMode, dialog} = require("./.build/entry.cjs");
const {CommonSearchDialog} = dialog;
const {
    formatMiniHeroSnippet,
    getMiniCategoryChipsList,
    buildMiniCategoryChips,
    calculateMiniPopoverPosition,
    formatCollapsedPillMarquee,
    resolveMiniDigitShortcut,
    resolveMiniPreviewZIndex,
    reserveMiniPreviewHostZIndex,
} = miniMode;

const dialogTs = fs.readFileSync(path.resolve(__dirname, "../src/ui/dialog.ts"), "utf-8");
const indexScss = fs.readFileSync(path.resolve(__dirname, "../src/styles/index.scss"), "utf-8");

test("20261121-01 / 切片 1: 最新剪贴板首卡文本折行摘要纯函数契约 (formatMiniHeroSnippet)", () => {
    // 1. 空输入与非法值安全兜底
    assert.equal(formatMiniHeroSnippet(), "");
    assert.equal(formatMiniHeroSnippet(""), "");
    assert.equal(formatMiniHeroSnippet("   "), "");

    // 2. 规范换行符为 LF 并保留常规折行
    const multiLine = "第一行文本\r\n第二行文本\r\n第三行文本";
    assert.equal(formatMiniHeroSnippet(multiLine), "第一行文本\n第二行文本\n第三行文本");

    // 3. 超限安全截断并附带省略号
    const longText = "a".repeat(200);
    const snippet = formatMiniHeroSnippet(longText, 50);
    assert.equal(snippet.length, 51); // 50 字符 + "…"
    assert.ok(snippet.endsWith("…"));
});

test("20261121-01 / 切片 2: 场景胶囊横滑分组列表纯函数契约 (getMiniCategoryChipsList & buildMiniCategoryChips)", () => {
    // 1. 用户无分类时自动使用高频预设场景
    const defaultChips = getMiniCategoryChipsList([]);
    assert.deepEqual(defaultChips, ["财务对公", "物流地址", "客服回复"]);

    // 2. 用户有多级分类时提取顶层分类，过滤"常用"与空项，并与预设去重合并
    const userCats = ["开发/运维", "财务对公/发票", "常用", "生活/医疗", ""];
    const mergedChips = getMiniCategoryChipsList(userCats);
    assert.ok(mergedChips.includes("开发"));
    assert.ok(mergedChips.includes("财务对公"));
    assert.ok(mergedChips.includes("生活"));
    assert.ok(mergedChips.includes("物流地址"));
    assert.ok(mergedChips.includes("客服回复"));
    assert.equal(mergedChips.includes("常用"), false);

    // 3. 完整胶囊结构契约（包含 all、clipboard、favorites 三大系统胶囊）
    const fullChips = buildMiniCategoryChips(userCats);
    assert.equal(fullChips[0].key, "all");
    assert.equal(fullChips[0].label, "全部");
    assert.equal(fullChips[1].key, "clipboard");
    assert.equal(fullChips[1].label, "📋 剪贴板历史");
    assert.equal(fullChips[2].key, "favorites");
    assert.equal(fullChips[2].label, "⭐ 星标");
    assert.ok(fullChips.some((c) => c.key === "cat-财务对公" && c.type === "category"));
});

test("20261121-01 / 切片 3: 迷你条目气泡悬浮预览 (Popover) 视口自适应定位契约 (calculateMiniPopoverPosition)", () => {
    const viewport = {width: 1440, height: 900};
    const popoverSize = {width: 310, height: 280};

    // 1. 浮窗靠右（left: 1000, right: 1380），左侧空间充裕（1000 > 326）→ 停靠在浮窗左侧
    const posLeft = calculateMiniPopoverPosition(
        {left: 1000, right: 1380},
        {top: 200},
        viewport,
        popoverSize
    );
    assert.equal(posLeft.left, 1000 - 310 - 8); // 682
    assert.equal(posLeft.top, 200);

    // 2. 浮窗靠左（left: 20, right: 400），右侧空间充裕（1440 - 400 = 1040 > 326）→ 停靠在浮窗右侧
    const posRight = calculateMiniPopoverPosition(
        {left: 20, right: 400},
        {top: 300},
        viewport,
        popoverSize
    );
    assert.equal(posRight.left, 400 + 8); // 408
    assert.equal(posRight.top, 300);

    // 3. 纵向贴底保护：当目标行接近视口底部时，top 自适应上移防止溢出
    const posBottom = calculateMiniPopoverPosition(
        {left: 1000, right: 1380},
        {top: 850},
        viewport,
        popoverSize
    );
    assert.equal(posBottom.top, 900 - 280 - 10); // 610
});

test("20261121-01 / 切片 5: 折叠贴边胶囊跑马灯动态摘要纯函数契约 (formatCollapsedPillMarquee)", () => {
    // 1. 空内容或无剪贴板时无跑马灯
    assert.deepEqual(formatCollapsedPillMarquee(""), {text: "", hasContent: false});
    assert.deepEqual(formatCollapsedPillMarquee(undefined), {text: "", hasContent: false});

    // 2. 有内容时清洗多余换行与空格，生成紧凑单行跑马灯
    const clip = "   顺丰快递单号：SF1092837465\n收件人：张三   ";
    const marquee = formatCollapsedPillMarquee(clip);
    assert.equal(marquee.hasContent, true);
    assert.ok(marquee.text.startsWith("最新: 顺丰快递单号：SF1092837465 收件人：张三"));

    // 3. 超长剪贴板自动优雅截断
    const longClip = "订购合同发票专用抬头：北京小驴科技有限公司，纳税人识别号：91110108MA00000000，开户银行：招商银行北京分行";
    const marqueeLong = formatCollapsedPillMarquee(longClip);
    assert.equal(marqueeLong.hasContent, true);
    assert.ok(marqueeLong.text.endsWith("…"));
});

test("20261121-01 / 源码契约: DOM 装配与控件标识对齐", () => {
    // 1. 最新剪贴板卡片控件
    assert.ok(dialogTs.includes('miniHeroCard.dataset.xlcControl = "search.mini.hero-card";'), "必须声明首卡控件标识");
    assert.ok(dialogTs.includes('insertBtn.dataset.xlcControl = "search.mini.hero-insert";'), "必须包含首卡插入按钮");
    assert.ok(dialogTs.includes('copyBtn.dataset.xlcControl = "search.mini.hero-copy";'), "必须包含首卡复制按钮");
    assert.ok(dialogTs.includes('promoteBtn.dataset.xlcControl = "search.mini.hero-promote";'), "必须包含首卡存常用按钮");

    // 2. 场景胶囊横滑栏
    assert.ok(dialogTs.includes('miniChips.dataset.xlcControl = "search.mini.category-chips";'), "必须声明场景胶囊横滑栏标识");
    assert.ok(dialogTs.includes("search.mini.chip."), "胶囊必须带结构化控件标识");

    // 3. 悬停气泡预览 Popover（补齐 xlc-gm-surface 令牌作用域类以适配浅/深双主题）
    assert.ok(dialogTs.includes('popover.className = "xlc-mini-preview-popover xlc-gm-surface";'), "必须包含气泡预览类名与 xlc-gm-surface 令牌类");
    assert.ok(dialogTs.includes('popover.dataset.xlcControl = "search.mini.popover";'), "必须包含气泡预览标识");

    // 4. 折叠贴边胶囊跑马灯
    assert.ok(dialogTs.includes('pillMarquee.className = "xlc-pill-marquee";'), "胶囊必须包含跑马灯容器");
    assert.ok(dialogTs.includes('pillText.className = "xlc-pill-text";'), "胶囊必须包含跑马灯文本");

    // 5. 样式层必须在迷你模式下隐藏臃肿分类树与分割条
    assert.ok(indexScss.includes(".xlc-cat-tree"), "index.scss 必须包含 .xlc-cat-tree");
    assert.ok(indexScss.includes(".xlc-col-resizer"), "index.scss 必须包含 .xlc-col-resizer");
    assert.ok(indexScss.includes(".xlc-mini-hero-card"), "index.scss 必须声明 .xlc-mini-hero-card");
    assert.ok(indexScss.includes(".xlc-mini-category-chips"), "index.scss 必须声明 .xlc-mini-category-chips");
    assert.ok(indexScss.includes(".xlc-mini-preview-popover"), "index.scss 必须声明 .xlc-mini-preview-popover");
});

test("20261121-01 / P1 修复: 数字快捷键仲裁与搜索输入零冲突契约 (resolveMiniDigitShortcut)", () => {
    // 场景 1：搜索框获得焦点时（空查询），敲击数字 1~9 绝不拦截（handled: false）
    const inputEmpty = resolveMiniDigitShortcut({
        isMiniMode: true,
        isInputFocused: true,
        key: "1",
        code: "Digit1",
    });
    assert.equal(inputEmpty.handled, false, "搜索框聚焦空值时敲数字 1 必须允许输入，严禁拦截");

    // 场景 2：搜索框获得焦点时（非空查询如搜 '100'），敲击数字 2 绝不拦截（handled: false）
    const inputNonEmpty = resolveMiniDigitShortcut({
        isMiniMode: true,
        isInputFocused: true,
        key: "2",
        code: "Digit2",
    });
    assert.equal(inputNonEmpty.handled, false, "搜索框聚焦非空时敲数字 2 必须允许输入，严禁拦截");

    // 场景 3：搜索框获得焦点时，通过 Alt+1~9 显式修饰键实现直达插入（handled: true, action: 'insert'）
    const inputAlt1 = resolveMiniDigitShortcut({
        isMiniMode: true,
        isInputFocused: true,
        key: "1",
        code: "Digit1",
        altKey: true,
    });
    assert.equal(inputAlt1.handled, true);
    assert.equal(inputAlt1.action, "insert");
    assert.equal(inputAlt1.digitIndex, 0);

    // 场景 4：搜索框获得焦点时，通过 Alt+Shift+1~9 显式修饰键实现直达复制（handled: true, action: 'copy'）
    const inputAltShift3 = resolveMiniDigitShortcut({
        isMiniMode: true,
        isInputFocused: true,
        key: "3",
        code: "Digit3",
        altKey: true,
        shiftKey: true,
    });
    assert.equal(inputAltShift3.handled, true);
    assert.equal(inputAltShift3.action, "copy");
    assert.equal(inputAltShift3.digitIndex, 2);

    // 场景 5：搜索框失焦 / 焦点在列表（isInputFocused === false）时，单敲数字 1 直达插入（handled: true, action: 'insert'）
    const listDigit1 = resolveMiniDigitShortcut({
        isMiniMode: true,
        isInputFocused: false,
        key: "1",
        code: "Digit1",
    });
    assert.equal(listDigit1.handled, true);
    assert.equal(listDigit1.action, "insert");
    assert.equal(listDigit1.digitIndex, 0);

    // 场景 6：搜索框失焦 / 焦点在列表（isInputFocused === false）时，Shift+数字 5 直达复制（handled: true, action: 'copy'）
    const listShift5 = resolveMiniDigitShortcut({
        isMiniMode: true,
        isInputFocused: false,
        key: "5",
        code: "Digit5",
        shiftKey: true,
    });
    assert.equal(listShift5.handled, true);
    assert.equal(listShift5.action, "copy");
    assert.equal(listShift5.digitIndex, 4);

    // 场景 7：非迷你模式下（isMiniMode: false），单数字键绝不拦截
    const nonMini = resolveMiniDigitShortcut({
        isMiniMode: false,
        isInputFocused: false,
        key: "1",
        code: "Digit1",
    });
    assert.equal(nonMini.handled, false);
});

test("20261121-01 / P1 修复: dialog.ts 键盘事件处理分支源码断言", () => {
    // 源码中迷你数字直达必须显式要求 !isInputFocused
    assert.match(
        dialogTs,
        /this\.miniMode\s*&&\s*!isInputFocused\s*&&\s*!e\.ctrlKey\s*&&\s*!e\.metaKey\s*&&\s*!e\.altKey/,
        "迷你单数字键必须严格限定在 !isInputFocused（失焦/列表态），绝不拦截输入框敲字"
    );

    // 源码中输入框必须有 Alt+1~9 作为修饰键直达支持
    assert.match(
        dialogTs,
        /e\.altKey\s*&&\s*!e\.ctrlKey\s*&&\s*!e\.metaKey\s*&&\s*\(\/\^\[1-9\]\$\/\.test\(e\.key\)/,
        "必须保留 Alt+1~9 供搜索框聚焦时一击直达"
    );
});

test("20261121-01 / P1 动作验证: onKeydown 真实键盘事件分派与 spy 捕获断言", async () => {
    const originalDoc = global.document;
    const originalWindow = global.window;

    try {
        const actions = [];
        const mockInput = {
            value: "",
            select: () => {},
            focus: () => {},
            blur: () => {},
            dispatchEvent: () => {},
            closest: () => null,
            className: "xlc-search-input",
        };
        const mockList = {
            focus: () => {},
            blur: () => {},
            closest: () => null,
            className: "xlc-list",
            querySelectorAll: () => [],
            querySelector: () => null,
        };

        const mockDoc = {
            activeElement: mockInput,
            querySelector: () => null,
            querySelectorAll: () => [],
            createElement: (tag) => {
                const el = {
                    tagName: tag.toUpperCase(),
                    className: "",
                    style: {},
                    children: [],
                    dataset: {},
                    setAttribute: () => {},
                    getAttribute: () => null,
                    addEventListener: () => {},
                    removeEventListener: () => {},
                    appendChild: (c) => el.children.push(c),
                    replaceChildren: (...c) => { el.children = c; },
                    remove: () => {},
                    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
                    querySelector: () => null,
                    querySelectorAll: () => [],
                    closest: () => null,
                };
                return el;
            },
            body: {
                appendChild: () => {},
            },
        };
        global.document = mockDoc;
        global.window = {
            innerWidth: 1280,
            innerHeight: 800,
            addEventListener: () => {},
            removeEventListener: () => {},
        };

        const searchDialog = new CommonSearchDialog({
            t: (k) => k,
            getFilters: () => ({type: "", tag: "", category: ""}),
            setFilters: () => {},
            getSort: () => "manual",
            setSort: () => {},
            isMobile: () => false,
            promptVariables: () => false,
            runAction: async (id, mode) => {
                actions.push({id, mode});
                return {ok: true, message: "ok"};
            },
            copyText: async () => true,
        });

        // 设置为 mini 模式并注入 3 条测试条目与 mock dialog DOM 引用
        searchDialog["miniMode"] = true;
        searchDialog["pinWindow"] = true;
        searchDialog["dialog"] = {
            element: {
                querySelector: (sel) => {
                    if (sel === ".xlc-search-input") return mockInput;
                    if (sel === ".xlc-list") return mockList;
                    return null;
                },
                querySelectorAll: () => [],
            },
        };
        searchDialog["results"] = [
            {id: "item-001", title: "条目一", content: "正文一", itemType: "text"},
            {id: "item-002", title: "条目二", content: "正文二", itemType: "text"},
            {id: "item-003", title: "条目三", content: "正文三", itemType: "text"},
        ];

        // 1. 输入框聚焦态：敲单数字 '1'
        mockDoc.activeElement = mockInput;
        let ev1DefaultPrevented = false;
        await searchDialog["onKeydown"]({
            target: mockInput,
            key: "1",
            code: "Digit1",
            ctrlKey: false,
            metaKey: false,
            altKey: false,
            shiftKey: false,
            preventDefault: () => { ev1DefaultPrevented = true; },
        });
        assert.equal(ev1DefaultPrevented, false, "搜索框聚焦单按 1 严禁拦截");
        assert.equal(actions.length, 0, "搜索框聚焦单按 1 严禁触发任何快捷动作");

        // 2. 输入框聚焦态：按 Alt+1
        let evAlt1Prevented = false;
        await searchDialog["onKeydown"]({
            target: mockInput,
            key: "1",
            code: "Digit1",
            ctrlKey: false,
            metaKey: false,
            altKey: true,
            shiftKey: false,
            preventDefault: () => { evAlt1Prevented = true; },
        });
        assert.equal(evAlt1Prevented, true, "搜索框聚焦 Alt+1 必须拦截默认行为");
        assert.equal(actions.length, 1);
        assert.deepEqual(actions[0], {id: "item-001", mode: "insert"});

        // 3. 输入框聚焦态：按 Alt+Shift+2
        let evAltShift2Prevented = false;
        await searchDialog["onKeydown"]({
            target: mockInput,
            key: "2",
            code: "Digit2",
            ctrlKey: false,
            metaKey: false,
            altKey: true,
            shiftKey: true,
            preventDefault: () => { evAltShift2Prevented = true; },
        });
        assert.equal(evAltShift2Prevented, true);
        assert.equal(actions.length, 2);
        assert.deepEqual(actions[1], {id: "item-002", mode: "copy"});

        // 4. 列表聚焦态：单按 1
        mockDoc.activeElement = mockList;
        let evList1Prevented = false;
        await searchDialog["onKeydown"]({
            target: mockList,
            key: "1",
            code: "Digit1",
            ctrlKey: false,
            metaKey: false,
            altKey: false,
            shiftKey: false,
            preventDefault: () => { evList1Prevented = true; },
        });
        assert.equal(evList1Prevented, true, "列表聚焦态单按 1 必须触发直达插入");
        assert.equal(actions.length, 3);
        assert.deepEqual(actions[2], {id: "item-001", mode: "insert"});

        // 5. 列表聚焦态：按 Shift+2
        let evListShift2Prevented = false;
        await searchDialog["onKeydown"]({
            target: mockList,
            key: "2",
            code: "Digit2",
            ctrlKey: false,
            metaKey: false,
            altKey: false,
            shiftKey: true,
            preventDefault: () => { evListShift2Prevented = true; },
        });
        assert.equal(evListShift2Prevented, true, "列表聚焦态按 Shift+2 必须触发直达复制");
        assert.equal(actions.length, 4);
        assert.deepEqual(actions[3], {id: "item-002", mode: "copy"});
    } finally {
        global.document = originalDoc;
        global.window = originalWindow;
    }
});

test("20261121-01 / P1 触屏契约: coarse pointer 下免 hover 常驻且按钮触控靶点达标", () => {
    const scss = fs.readFileSync(path.resolve(__dirname, "../src/styles/index.scss"), "utf8");
    const miniBlock = scss.slice(scss.indexOf(".xlc-dialog.xlc-dialog--mini"));
    const coarseMatch = miniBlock.match(/@media\s*\(pointer:\s*coarse\)[^{]*\{([\s\S]*?)\n\s*\}\s*\n\s*\}/);
    assert.ok(coarseMatch, "必须包含迷你模式下的 pointer: coarse 触屏媒体查询块");
    const block = coarseMatch[1];
    assert.match(block, /\.xlc-row-action-wrap\s*\{[\s\S]*?opacity:\s*1\s*!important/, "触屏模式下操作栏必须常驻可见 (免 hover)");
    assert.match(block, /min-height:\s*44px\s*!important/, "触屏模式下按钮高度必须达到 44px+");
    assert.match(block, /min-width:\s*44px\s*!important/, "触屏模式下按钮宽度必须达到 44px+");
});

test("20261122-01 / P1 悬浮预览修复: Popover 气泡在分屏/窄视口自适应、去抖与内存缓存契约", () => {
    const dialogSource = fs.readFileSync(path.resolve(__dirname, "../src/ui/dialog.ts"), "utf-8");
    const scssSource = fs.readFileSync(path.resolve(__dirname, "../src/styles/index.scss"), "utf-8");

    // 1. 窄视口或分屏场景（例如 800x600，左右均不足 326px 时）仍需正常定位并 clamp 在视口内
    const narrowViewport = {width: 800, height: 600};
    const popoverSize = {width: 340, height: 320};
    const centeredMini = calculateMiniPopoverPosition(
        {left: 230, right: 610}, // 浮窗居中 (800 - 380) / 2 = 210
        {top: 200},
        narrowViewport,
        popoverSize
    );
    assert.ok(centeredMini.left >= 10, "左侧坐标不得越界视口左边距");
    assert.ok(centeredMini.left + popoverSize.width <= narrowViewport.width - 10, "右侧坐标不得溢出视口右边距");
    assert.ok(centeredMini.top >= 10, "顶部坐标必须在视口内");

    // 2. 源码契约：必须移除误杀 Windows 笔电触控屏的 navigator.maxTouchPoints > 0 判定
    assert.equal(
        dialogSource.includes("navigator.maxTouchPoints > 0"),
        false,
        "严禁使用 navigator.maxTouchPoints > 0 拦截 hover，避免 Windows 触屏笔电无法展示预览气泡"
    );

    // 3. 源码契约：严禁写死 cRect.left <= 326 && right <= 326 阻断预览
    assert.equal(
        dialogSource.includes("cRect.left <= 326"),
        false,
        "严禁写死 326px 硬编码阻断弹窗预览气泡"
    );

    // 4. 源码契约：必须声明 miniPreviewCache 并在 destroy() 时释放清理
    assert.ok(dialogSource.includes("miniPreviewCache: Map<string, string>"), "必须具备条目正文内存缓存结构");
    assert.ok(dialogSource.includes("this.miniPreviewCache.clear()"), "销毁时必须清空内存缓存");

    // 5. 源码契约：气泡必须支持移入鼠标阅读长文 (pointer-events: auto)
    const popoverScss = scssSource.slice(scssSource.indexOf(".xlc-mini-preview-popover"));
    assert.match(
        popoverScss,
        /pointer-events:\s*auto/,
        "气泡必须声明 pointer-events: auto 供长文滚动查阅"
    );
});

test("20261205-01 / P2 UI 层级: 迷你预览浮层跟随宿主 zIndex 栈，Esc/外部点击/销毁均卸载", () => {
    // 纯函数：宿主未就绪回落 1000；宿主层级递增后始终 +10 且不写死 99999
    assert.equal(resolveMiniPreviewZIndex(undefined), 1000);
    assert.equal(resolveMiniPreviewZIndex(null), 1000);
    assert.equal(resolveMiniPreviewZIndex(0), 1000);
    assert.equal(resolveMiniPreviewZIndex(-5), 1000);
    assert.equal(resolveMiniPreviewZIndex("1200"), 1000);
    assert.equal(resolveMiniPreviewZIndex(1200), 1210);
    assert.equal(resolveMiniPreviewZIndex(5000), 1349, "Q-01：动态层级上限 1349 低于确认框 1350");
    assert.equal(resolveMiniPreviewZIndex(99999), 1349);

    // 打开预览必须把预留层级写回宿主：下一个思源 Dialog 执行 ++zIndex 后必高于预览
    const host = { zIndex: 1200 };
    const previewZ = reserveMiniPreviewHostZIndex(host);
    assert.equal(previewZ, 1210);
    assert.equal(host.zIndex, previewZ, "预览层级必须写回 siyuan.zIndex");
    assert.ok(++host.zIndex > previewZ, "后开 Dialog 的 ++zIndex 必须高于预览");

    const fallbackHost = { zIndex: undefined };
    const fallbackZ = reserveMiniPreviewHostZIndex(fallbackHost);
    assert.equal(fallbackZ, 1000);
    assert.equal(fallbackHost.zIndex, 1000);
    assert.ok(++fallbackHost.zIndex > fallbackZ, "宿主未就绪时下一 Dialog 也须高于预览");

    const dialogSource = fs.readFileSync(path.resolve(__dirname, "../src/ui/dialog.ts"), "utf-8");
    const scssSource = fs.readFileSync(path.resolve(__dirname, "../src/styles/index.scss"), "utf-8");
    const miniCss = scssSource.slice(
        scssSource.indexOf(".xlc-mini-preview-popover"),
        scssSource.indexOf(".xlc-mini-popover-head"),
    );

    // 静态 99999 必须移除，层级在打开时按宿主栈写入
    assert.doesNotMatch(miniCss, /z-index\s*:/, "mini preview CSS 不得写死 z-index");
    assert.doesNotMatch(miniCss, /99999/, "mini preview CSS 不得保留 99999");
    assert.match(dialogSource, /reserveMiniPreviewHostZIndex\(\(window as any\)\.siyuan\)/);
    assert.match(dialogSource, /popover\.style\.zIndex\s*=\s*String\(reserveMiniPreviewHostZIndex/);

    // 点击外部卸载：注册 + 移除成对出现，避免监听器泄漏
    assert.match(dialogSource, /miniPreviewOutsideHandler\s*=\s*\(ev: PointerEvent\)/);
    assert.match(dialogSource, /document\.addEventListener\("pointerdown", this\.miniPreviewOutsideHandler, true\)/);
    assert.match(dialogSource, /document\.removeEventListener\("pointerdown", this\.miniPreviewOutsideHandler, true\)/);

    // Esc 只卸载预览，不误关搜索弹窗
    const escStart = dialogSource.indexOf("this.miniMode && e.key === \"Escape\"");
    assert.ok(escStart > 0, "必须存在迷你预览 Esc 优先卸载分支");
    const escHide = dialogSource.indexOf("this.hideMiniPreviewPopover();", escStart);
    const escReturn = dialogSource.indexOf("return;", escHide);
    const quickLookEsc = dialogSource.indexOf("this.quickLookOpen && e.key === \"Escape\"", escStart);
    assert.ok(escHide > escStart && escReturn > escHide, "Esc 分支必须先卸载预览并 return");
    assert.ok(escReturn < quickLookEsc, "迷你预览 Esc 必须先于极速预览/弹窗销毁处理");

    // 主窗关闭/销毁路径必须兜底卸载
    assert.match(dialogSource, /destroy\([\s\S]*?this\.hideMiniPreviewPopover\(\);[\s\S]*?this\.miniPreviewCache\.clear\(\)/);
});
