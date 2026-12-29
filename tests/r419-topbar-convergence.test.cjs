"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

// lv-kit 在模块加载时捕获 DOC；测试在用例内替换 global.document，因此先装一个动态转发壳，
// 让 DOC 始终指向当前用例的 mock document（否则所有顶栏/徽标断言都会因 DOC=null 静默跳过）。
const baseDoc = {
    get body() { return currentDoc()?.body; },
    get head() { return currentDoc()?.head; },
    get documentElement() { return currentDoc()?.documentElement; },
    getElementById(id) { return currentDoc()?.getElementById?.(id) ?? null; },
    querySelector(sel) { return currentDoc()?.querySelector?.(sel) ?? null; },
    querySelectorAll(sel) { return currentDoc()?.querySelectorAll?.(sel) ?? []; },
    createElement(tag) {
        const doc = currentDoc();
        if (doc?.createElement) return doc.createElement(tag);
        return {style: {}, setAttribute() {}, appendChild() {}, querySelector() { return null; }, addEventListener() {}};
    },
    addEventListener() {},
    removeEventListener() {},
};
function currentDoc() {
    const doc = globalThis.document;
    return doc && doc !== baseDoc ? doc : null;
}
globalThis.document = baseDoc;
globalThis.window = {setTimeout, clearTimeout, dispatchEvent: () => true};

const {
    lvLaunchpad,
    syncTopBarConvergence,
    resetTopBarConvergenceHysteresis,
    resetLaunchpadRegistryForTesting,
} = require("../src/libs/lv-notice-kit.ts");

test("Protocol v1.7.5: 桌面端与全端顶栏统一收敛 (TopBar Convergence Engine) 专项测试", async (t) => {
    resetLaunchpadRegistryForTesting();
    await t.test("1. 单插件场景保留原生按钮，>=2 个插件时自动激活小驴罗盘并收敛独立图标", () => {
        resetLaunchpadRegistryForTesting();
        // 模拟 DOM 环境
        const toolbar = {
            id: "toolbar",
            children: [],
            appendChild(el) { this.children.push(el); },
        };

        const compassBtn = {
            id: "lvLaunchpadDesktopEntry",
            style: { display: "none" },
            querySelector: () => null,
            setAttribute: () => {},
        };

        // KIT-01：严格 8 插件 ID 白名单要求真实顶栏元素 id 形如 plugin_<id>[_n|:suffix]
        const mockTopBarEl1 = { id: "plugin_xiaolv-common_0", style: { display: "" }, isConnected: true };
        const mockTopBarEl2 = { id: "plugin_siyuan-checkin_0", style: { display: "" }, isConnected: true };

        const prevDoc = globalThis.document;
        const prevWin = globalThis.window;

        globalThis.document = {
            head: { appendChild: () => {} },
            body: { appendChild: () => {} },
            getElementById(id) {
                if (id === "toolbar") return toolbar;
                if (id === "lvLaunchpadDesktopEntry") return compassBtn;
                if (id === "mobileTopBar") return null; // 桌面端环境
                return null;
            },
            createElement: () => ({ setAttribute: () => {}, querySelector: () => null, style: {}, addEventListener: () => {} }),
        };

        globalThis.window = { __LV_LAUNCHPAD_REGISTRY__: new Map(),
            __LV_LAUNCHPAD__: undefined,
            dispatchEvent: () => true,
            setTimeout: () => 1,
            clearTimeout: () => {},
        };

        try {
            // 阶段 1：仅注册 1 个插件（常用），罗盘中枢即常驻显示，保障单插件用户直接唤起 LifeLog 等生态能力
            const unregister1 = lvLaunchpad.register({
                id: "xiaolv-common",
                name: "常用",
                fullName: "小驴常用",
                svgIcon: "icon",
                topBarElement: mockTopBarEl1,
                onClick: () => {},
            });

            syncTopBarConvergence();
            // W2 Stage A1 N=1 轻壳：保留原生顶栏按钮、不抢收；有原生按钮时不额外显示独立罗盘按钮
            assert.equal(compassBtn.style.display, "none");
            assert.equal(mockTopBarEl1.style.display, "");

            // 阶段 2：注册第 2 个插件（打卡）
            const unregister2 = lvLaunchpad.register({
                id: "siyuan-checkin",
                name: "打卡",
                fullName: "小驴打卡",
                svgIcon: "icon",
                topBarElement: mockTopBarEl2,
                onClick: () => {},
            });

            syncTopBarConvergence();
            // 2 个插件，罗盘按钮继续显示，未置顶项收敛
            assert.equal(compassBtn.style.display, "inline-flex");
            assert.equal(mockTopBarEl1.style.display, "none", "常用独立按钮应被收敛隐藏");
            assert.equal(mockTopBarEl2.style.display, "none", "打卡独立按钮应被收敛隐藏");

            // 阶段 3：用户将小驴打卡设为 pinned（置顶常驻）
            lvLaunchpad.setPluginState("siyuan-checkin", "pinned");
            syncTopBarConvergence();
            // 打卡独立按钮恢复显示在顶栏，而常用依然保持收敛
            assert.equal(mockTopBarEl2.style.display, "", "置顶的打卡按钮应恢复显示");
            assert.equal(mockTopBarEl1.style.display, "none", "未置顶的常用按钮继续隐藏");

            // 阶段 4：注销打卡插件，回到单插件状态，罗盘依然常驻
            unregister2();
            resetTopBarConvergenceHysteresis();
            syncTopBarConvergence();
            assert.equal(compassBtn.style.display, "inline-flex", "回到单插件状态罗盘依然常驻");

            // 阶段 5：全部插件注销（0 个插件），罗盘中枢隐藏
            unregister1();
            resetTopBarConvergenceHysteresis();
            syncTopBarConvergence();
            assert.equal(compassBtn.style.display, "none", "所有插件注销后罗盘中枢隐藏");
        } finally {
            globalThis.document = prevDoc;
            globalThis.window = prevWin;
        }
    });

    await t.test("2. 桌面端吸附式 Bento Popover 弹射坞开启、关闭与状态查询契约", () => {
        const {
            openDesktopLaunchpadPopover,
            closeDesktopLaunchpadPopover,
            isDesktopPopoverOpen,
            toggleDesktopLaunchpadPopover,
        } = require("../src/libs/lv-notice-kit.ts");

        let bodyChildren = [];
        let createdElement = null;

        const prevDoc = globalThis.document;
        const prevWin = globalThis.window;

        const makeEl = (tag) => {
            const node = {
                tagName: tag,
                id: "",
                style: {},
                children: [],
                classList: { add() {}, remove() {} },
                setAttribute() {},
                getAttribute() { return ""; },
                addEventListener() {},
                appendChild(c) { this.children.push(c); return c; },
                append(...cs) { this.children.push(...cs); },
                querySelector() { return null; },
                querySelectorAll() { return []; },
                remove() { createdElement = null; },
            };
            return node;
        };

        globalThis.document = {
            head: { appendChild() {} },
            getElementById(id) {
                if (id === "lv-desktop-launchpad-popover") return createdElement;
                if (id === "lvLaunchpadDesktopEntry") return { getBoundingClientRect: () => ({ top: 0, bottom: 32, right: 100 }) };
                return null;
            },
            createElement(tag) {
                createdElement = makeEl(tag);
                return createdElement;
            },
            body: {
                appendChild(el) { bodyChildren.push(el); },
            },
        };

        globalThis.window = { __LV_LAUNCHPAD_REGISTRY__: new Map(),
            __LV_KIT_CHUNKS__: { "lv-kit-compass": require("../public/lv-kit-compass.js") },
            innerWidth: 1920,
            addEventListener() {},
            removeEventListener() {},
            setTimeout: () => 1,
            clearTimeout: () => {},
        };

        try {
            assert.equal(isDesktopPopoverOpen(), false);

            // 注册一个测试插件以供 popover 渲染
            const unregister = lvLaunchpad.register({
                id: "test-plugin",
                name: "测试",
                fullName: "测试插件",
                svgIcon: "icon",
                onClick: () => {},
            });

            openDesktopLaunchpadPopover();
            assert.equal(isDesktopPopoverOpen(), true, "打开后状态应为 true");
            assert.equal(createdElement.id, "lv-desktop-launchpad-popover");

            closeDesktopLaunchpadPopover();
            // close 触发带 150ms 动画
            unregister();
        } finally {
            globalThis.document = prevDoc;
            globalThis.window = prevWin;
        }
    });

    await t.test("3. 抗主题重构与 DOM 自愈探针：无绑定或断连按钮时自动按 aria-label / title 探测并收敛", () => {
        // 模拟断连（isConnected = false）或者重新渲染生成的 topbar 按钮
        const newRebuiltBtn1 = {
            id: "plugin_siyuan-exam_0",
            getAttribute(attr) {
                if (attr === "aria-label") return "小驴考试 · 错题复习";
                return "";
            },
            style: { display: "" },
            isConnected: true,
        };
        const newRebuiltBtn2 = {
            id: "plugin_siyuan-contacts_0",
            getAttribute(attr) {
                if (attr === "aria-label") return "小驴人脉";
                return "";
            },
            style: { display: "" },
            isConnected: true,
        };

        const compassBtn = {
            id: "lvLaunchpadDesktopEntry",
            style: { display: "none" },
            querySelector: () => null,
            setAttribute: () => {},
        };

        const toolbar = {
            id: "toolbar",
            querySelectorAll(sel) {
                return [newRebuiltBtn1, newRebuiltBtn2];
            },
        };

        const prevDoc = globalThis.document;
        const prevWin = globalThis.window;

        globalThis.document = {
            getElementById(id) {
                if (id === "toolbar") return toolbar;
                if (id === "lvLaunchpadDesktopEntry") return compassBtn;
                if (id === "mobileTopBar") return null;
                return null;
            },
            createElement: () => ({ setAttribute: () => {}, querySelector: () => null, style: {}, addEventListener: () => {} }),
        };
        globalThis.window = { __LV_LAUNCHPAD_REGISTRY__: new Map(),
            __LV_LAUNCHPAD__: undefined,
            dispatchEvent: () => true,
            setTimeout: () => 1,
            clearTimeout: () => {},
        };

        let unregister1 = () => {};
        let unregister2 = () => {};
        try {
            // 注册插件时未预先注入 topBarElement（模拟异步创建或主题切换重构）
            unregister1 = lvLaunchpad.register({
                id: "siyuan-exam",
                name: "考试",
                fullName: "小驴考试",
                svgIcon: "iconLvExam",
                topBarElement: null,
                onClick: () => {},
            });
            unregister2 = lvLaunchpad.register({
                id: "siyuan-contacts",
                name: "人脉",
                fullName: "小驴人脉",
                svgIcon: "iconLvContacts",
                topBarElement: null,
                onClick: () => {},
            });

            syncTopBarConvergence();

            // 验证自愈机制：两个在 toolbar 中由主题重构生成的按钮被成功嗅探并自动收敛隐藏！
            assert.equal(newRebuiltBtn1.style.display, "none", "考试重构按钮应被自动嗅探并隐藏");
            assert.equal(newRebuiltBtn2.style.display, "none", "人脉重构按钮应被自动嗅探并隐藏");
            assert.equal(compassBtn.style.display, "inline-flex", "罗盘中枢应自动激活");
        } finally {
            try { unregister1(); } catch {}
            try { unregister2(); } catch {}
            globalThis.document = prevDoc;
            globalThis.window = prevWin;
        }
    });

    await t.test("4. Bento 弹射坞全键盘流交互：方向键导航、Enter 启动、P 键置顶切换、数字键直达", () => {
        resetLaunchpadRegistryForTesting();
        const {
            openDesktopLaunchpadPopover,
            closeDesktopLaunchpadPopover,
        } = require("../src/libs/lv-notice-kit.ts");

        let keydownHandler = null;
        let launchedPlugin = null;

        const mockTile0 = {
            classList: {
                classes: new Set(),
                add(c) { this.classes.add(c); },
                remove(c) { this.classes.delete(c); },
            },
            scrollIntoView: () => {},
        };
        const mockTile1 = {
            classList: {
                classes: new Set(),
                add(c) { this.classes.add(c); },
                remove(c) { this.classes.delete(c); },
            },
            scrollIntoView: () => {},
        };

        let createdPopover = null;

        const prevDoc = globalThis.document;
        const prevWin = globalThis.window;

        globalThis.document = {
            head: { appendChild() {} },
            getElementById(id) {
                if (id === "lv-desktop-launchpad-popover") return createdPopover;
                if (id === "lvLaunchpadDesktopEntry") return { getBoundingClientRect: () => ({ top: 0, bottom: 32, right: 100 }) };
                return null;
            },
            createElement(tag) {
                createdPopover = {
                    tagName: tag,
                    id: "",
                    style: {},
                    children: [],
                    classList: { add() {}, remove() {} },
                    setAttribute() {},
                    getAttribute() { return ""; },
                    addEventListener() {},
                    appendChild(c) { this.children.push(c); return c; },
                    append(...cs) { this.children.push(...cs); },
                    querySelector() { return null; },
                    querySelectorAll(sel) {
                        if (sel === ".lv-pop-tile") return [mockTile0, mockTile1];
                        return [];
                    },
                    remove() { createdPopover = null; },
                };
                return createdPopover;
            },
            body: {
                appendChild() {},
            },
        };

        globalThis.window = { __LV_LAUNCHPAD_REGISTRY__: new Map(),
            __LV_KIT_CHUNKS__: { "lv-kit-compass": require("../public/lv-kit-compass.js") },
            innerWidth: 1920,
            innerHeight: 1080,
            addEventListener(ev, fn) {
                if (ev === "keydown") keydownHandler = fn;
            },
            removeEventListener() {},
            setTimeout: () => 1,
            clearTimeout: () => {},
        };

        let unreg1 = () => {};
        let unreg2 = () => {};
        try {
            unreg1 = lvLaunchpad.register({
                id: "p1",
                name: "插件1",
                fullName: "小驴插件1",
                svgIcon: "icon",
                onClick: () => { launchedPlugin = "p1"; },
            });
            unreg2 = lvLaunchpad.register({
                id: "p2",
                name: "插件2",
                fullName: "小驴插件2",
                svgIcon: "icon",
                onClick: () => { launchedPlugin = "p2"; },
            });

            openDesktopLaunchpadPopover();
            assert.ok(keydownHandler, "应注册全局 keydown 监听器");

            // 1) 初始焦点在第 0 项
            assert.ok(mockTile0.classList.classes.has("lv-pop-tile-focused"), "初始应高亮第 0 项");

            // 2) 模拟按 ArrowRight 导航至第 1 项
            keydownHandler({ key: "ArrowRight", preventDefault: () => {}, stopPropagation: () => {} });
            assert.ok(mockTile1.classList.classes.has("lv-pop-tile-focused"), "按右方向键后应高亮第 1 项");

            // 3) 模拟按 P 键就地切换置顶状态
            keydownHandler({ key: "p", preventDefault: () => {}, stopPropagation: () => {} });
            const statesAfterP = lvLaunchpad.getItems().find(it => it.id === "p2");
            assert.equal(statesAfterP.state, "pinned", "按 P 键应将当前聚焦项置顶");

            // 4) 模拟按 Enter 执行当前项
            keydownHandler({ key: "Enter", preventDefault: () => {}, stopPropagation: () => {} });
            assert.equal(launchedPlugin, "p2", "按 Enter 应启动当前聚焦的插件2");

            closeDesktopLaunchpadPopover();
        } finally {
            try { unreg1(); } catch {}
            try { unreg2(); } catch {}
            globalThis.document = prevDoc;
            globalThis.window = prevWin;
        }
    });

    await t.test("5. 生态动态徽标与实时健康度探针：updateItem 与紧急告警圆点联动", () => {
        let entryDotStyle = { display: "none", background: "" };
        const mockEntryDot = { style: entryDotStyle };

        const compassBtn = {
            id: "lvLaunchpadDesktopEntry",
            style: { display: "inline-flex" },
            querySelector(sel) {
                if (sel === ".lv-entry-dot") return mockEntryDot;
                return null;
            },
            setAttribute: () => {},
        };

        const prevDoc = globalThis.document;
        const prevWin = globalThis.window;

        globalThis.document = {
            getElementById(id) {
                if (id === "lvLaunchpadDesktopEntry") return compassBtn;
                return null;
            },
        };
        globalThis.window = { __LV_LAUNCHPAD_REGISTRY__: new Map(),
            __LV_LAUNCHPAD__: undefined,
            dispatchEvent: () => true,
            setTimeout: () => 1,
            clearTimeout: () => {},
        };

        try {
            const unreg = lvLaunchpad.register({
                id: "siyuan-home",
                name: "管家",
                fullName: "小驴管家",
                svgIcon: "icon",
                onClick: () => {},
            });

            // 初始无 badge，圆点隐藏
            assert.equal(entryDotStyle.display, "none");

            // 1) 动态更新为普通信息徽标 (primary)
            lvLaunchpad.updateItem("siyuan-home", { badge: "3 待办", badgeType: "primary" });
            assert.equal(entryDotStyle.display, "block", "有 badge 时应点亮入口圆点");
            assert.equal(entryDotStyle.background, "var(--b3-theme-primary, #3576c7)");

            // 2) 动态更新为逾期紧急警示徽标 (error)
            lvLaunchpad.updateItem("siyuan-home", { badge: "1 项逾期", badgeType: "error" });
            assert.equal(entryDotStyle.display, "block");
            assert.equal(entryDotStyle.background, "var(--b3-theme-error, #ef4444)", "紧急状态下圆点应变红警示");

            // 3) 清空徽标
            lvLaunchpad.updateItem("siyuan-home", { badge: undefined });
            assert.equal(entryDotStyle.display, "none", "徽标清空后圆点恢复隐藏");

            unreg();
        } finally {
            globalThis.document = prevDoc;
            globalThis.window = prevWin;
        }
    });

    await t.test("6. 误伤隔离验证：思源系统原生按钮与第三方非小驴插件按钮 100% 免疫", () => {
        // 原生系统按钮与第三方插件按钮
        const nativeSyncBtn = { id: "barSync", style: { display: "" }, isConnected: true, getAttribute: () => "" };
        const nativeSearchBtn = { id: "barSearch", style: { display: "" }, isConnected: true, getAttribute: () => "" };
        const thirdPartyTomatoBtn = {
            id: "docktomato-btn",
            style: { display: "" },
            isConnected: true,
            getAttribute: (a) => (a === "aria-label" ? "番茄钟计时器" : ""),
        };
        const thirdPartySimilarPrefixBtn = {
            id: "plugin_siyuan-homebrew_0",
            style: { display: "" },
            isConnected: true,
            getAttribute: (a) => (a === "aria-label" ? "第三方 home 插件" : ""),
        };

        const compassBtn = {
            id: "lvLaunchpadDesktopEntry",
            style: { display: "none" },
            querySelector: () => null,
            setAttribute: () => {},
        };

        const toolbar = {
            id: "toolbar",
            querySelectorAll() {
                return [nativeSyncBtn, nativeSearchBtn, thirdPartyTomatoBtn, thirdPartySimilarPrefixBtn];
            },
        };

        const prevDoc = globalThis.document;
        const prevWin = globalThis.window;

        globalThis.document = {
            getElementById(id) {
                if (id === "toolbar") return toolbar;
                if (id === "lvLaunchpadDesktopEntry") return compassBtn;
                return null;
            },
        };
        globalThis.window = { __LV_LAUNCHPAD_REGISTRY__: new Map(),
            __LV_LAUNCHPAD__: undefined,
            dispatchEvent: () => true,
            setTimeout: () => 1,
            clearTimeout: () => {},
        };

        let unreg1 = () => {};
        let unreg2 = () => {};
        try {
            unreg1 = lvLaunchpad.register({ id: "siyuan-glean", name: "甲", fullName: "小驴甲", svgIcon: "icon-lv-a", onClick: () => {} });
            unreg2 = lvLaunchpad.register({ id: "siyuan-speed-switch", name: "乙", fullName: "小驴乙", svgIcon: "icon-lv-b", onClick: () => {} });

            syncTopBarConvergence();

            // 原生按钮与第三方按钮必须保持原本的 display，绝不可被隐藏或误伤！
            assert.equal(nativeSyncBtn.style.display, "", "原生同步按钮绝不可被隐藏");
            assert.equal(nativeSearchBtn.style.display, "", "原生搜索按钮绝不可被隐藏");
            assert.equal(thirdPartyTomatoBtn.style.display, "", "第三方插件番茄钟绝不可被隐藏");
            assert.equal(thirdPartySimilarPrefixBtn.style.display, "", "第三方相似前缀 plugin_siyuan-* 绝不可被误伤");
        } finally {
            try { unreg1(); } catch {}
            try { unreg2(); } catch {}
            globalThis.document = prevDoc;
            globalThis.window = prevWin;
        }
    });

    await t.test("7. 老用户平滑过渡：一键全部平铺（恢复老版顶栏）与一键收敛罗盘双向切换", () => {
        let unreg1 = () => {};
        let unreg2 = () => {};
        try {
            unreg1 = lvLaunchpad.register({ id: "legacy-chk", name: "打卡", fullName: "小驴打卡", svgIcon: "icon", onClick: () => {} });
            unreg2 = lvLaunchpad.register({ id: "legacy-crd", name: "闪卡", fullName: "小驴闪卡", svgIcon: "icon", onClick: () => {} });

            // 初始状态：处于收敛状态 (docked)
            let items = lvLaunchpad.getItems().filter(it => it.id.startsWith("legacy-"));
            assert.ok(items.every(it => it.state === "docked"));

            // 模拟老用户点击「平铺顶栏」：全部置顶
            items.forEach(it => lvLaunchpad.setPluginState(it.id, "pinned"));
            items = lvLaunchpad.getItems().filter(it => it.id.startsWith("legacy-"));
            assert.ok(items.every(it => it.state === "pinned"), "所有插件应被置顶显示在顶栏");

            // 模拟老用户点击「收敛全部」：全部收回罗盘
            items.forEach(it => lvLaunchpad.setPluginState(it.id, "docked"));
            items = lvLaunchpad.getItems().filter(it => it.id.startsWith("legacy-"));
            assert.ok(items.every(it => it.state === "docked"), "所有插件应被收敛回收");
        } finally {
            try { unreg1(); } catch {}
            try { unreg2(); } catch {}
        }
    });

    await t.test("8. 顶栏挂载锚点安全性：思源 3.8.x 优先锚定 #barMore，旧版回退 windowControls，绝不置于关闭按钮右侧", () => {
        // 场景 A：思源 3.8.x —— #barMore（「更多」溢出锚点）存在，罗盘必须锚定它
        {
            let insertedBefore = null;
            let appendChildCalled = false;
            const barMore = { id: "barMore", parentElement: null };
            const windowControls = { id: "windowControls", parentElement: null };
            const toolbar = {
                id: "toolbar",
                querySelector(sel) {
                    if (sel.includes("barMore")) return barMore;
                    if (sel.includes("windowControls")) return windowControls;
                    return null;
                },
                insertBefore(newNode, refNode) {
                    insertedBefore = refNode;
                },
                appendChild() {
                    appendChildCalled = true;
                },
            };
            barMore.parentElement = toolbar;
            windowControls.parentElement = toolbar;

            const prevDoc = globalThis.document;
            const capturedAttrs = {};
            globalThis.document = {
                getElementById(id) {
                    if (id === "toolbar") return toolbar;
                    return null;
                },
                createElement: () => ({
                    setAttribute: (k, v) => { capturedAttrs[k] = v; },
                    querySelector: () => null,
                    style: {},
                    addEventListener: () => {},
                }),
            };

            try {
                const cleanup = lvLaunchpad.ensureDesktopEntry();
                assert.equal(insertedBefore, barMore, "罗盘图标必须锚定在思源 3.8.x 的 #barMore 之前（条目重排锚点）");
                assert.equal(appendChildCalled, false, "严禁将罗盘 appendChild 至窗口控制区后面");
                assert.equal(capturedAttrs["data-topbar-entry"], undefined, "消除横跳：罗盘严禁声明 data-topbar-entry 避免被思源重排抛在左侧");
                assert.equal(capturedAttrs["data-location"], "right", "罗盘 data-location 必须与官方 addTopBar position:\"right\" 对齐");
                cleanup();
            } finally {
                globalThis.document = prevDoc;
            }
        }

        // 场景 B：旧版思源 —— 无 #barMore，回退锚定 windowControls，同样绝不 appendChild
        {
            let insertedBefore = null;
            let appendChildCalled = false;
            const windowControls = { id: "windowControls", parentElement: null };
            const toolbar = {
                id: "toolbar",
                querySelector(sel) {
                    if (sel.includes("windowControls")) return windowControls;
                    return null;
                },
                insertBefore(newNode, refNode) {
                    insertedBefore = refNode;
                },
                appendChild() {
                    appendChildCalled = true;
                },
            };
            windowControls.parentElement = toolbar;

            const prevDoc = globalThis.document;
            globalThis.document = {
                getElementById(id) {
                    if (id === "toolbar") return toolbar;
                    return null;
                },
                createElement: () => ({ setAttribute: () => {}, querySelector: () => null, style: {}, addEventListener: () => {} }),
            };

            try {
                const cleanup = lvLaunchpad.ensureDesktopEntry();
                assert.equal(insertedBefore, windowControls, "无 #barMore 时罗盘必须插在 windowControls 之前");
                assert.equal(appendChildCalled, false, "严禁将罗盘 appendChild 至窗口控制区后面");
                cleanup();
            } finally {
                globalThis.document = prevDoc;
            }
        }
    });
});

test("KIT-01 返工回归：restore 保真/外部基线刷新/未接管保护/重复 restore/多 owner cleanup", () => {
    const {
        lvLaunchpad,
        syncTopBarConvergence,
        restoreTopBarConvergence,
        resetLaunchpadRegistryForTesting,
        refreshTopBarConvergenceBaseline,
        setLvEcosystemToggles,
    } = require("../src/libs/lv-notice-kit.ts");
    const elements = new Map();
    const makeEl = (id, display = "") => {
        const attrs = new Map();
        const el = {
            id,
            style: { display, removeProperty(prop) { if (prop === "display") this.display = ""; } },
            isConnected: true,
            getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
            setAttribute(name, val) { attrs.set(name, String(val)); },
            removeAttribute(name) { attrs.delete(name); },
            hasAttribute(name) { return attrs.has(name); },
            querySelector() { return null; },
            appendChild() {},
            addEventListener() {},
            remove() { this.isConnected = false; elements.delete(id); },
        };
        elements.set(id, el);
        return el;
    };
    const toolbar = makeEl("toolbar");
    toolbar.querySelector = () => null;
    toolbar.insertBefore = () => {};
    const doc = {
        head: { appendChild(el) { if (el && el.id) elements.set(el.id, el); } },
        body: { appendChild() {} },
        documentElement: {},
        getElementById(id) { return elements.get(id) || null; },
        querySelector() { return null; },
        querySelectorAll(sel) {
            if (String(sel).includes("data-lv-convergence-managed")) {
                return Array.from(elements.values()).filter((el) => el.getAttribute("data-lv-convergence-managed") === "true");
            }
            return [];
        },
        createElement(tag) {
            const attrs = new Map();
            return {
                tagName: String(tag).toUpperCase(),
                id: "",
                style: {},
                textContent: "",
                innerHTML: "",
                getAttribute(n) { return attrs.has(n) ? attrs.get(n) : null; },
                setAttribute(n, v) { attrs.set(n, String(v)); },
                removeAttribute(n) { attrs.delete(n); },
                hasAttribute(n) { return attrs.has(n); },
                appendChild() {},
                querySelector() { return null; },
                addEventListener() {},
                classList: { contains() { return false; } },
                remove() { if (this.id) elements.delete(this.id); },
            };
        },
        addEventListener() {},
        removeEventListener() {},
    };
    const store = new Map();
    const ls = {
        getItem(k) { return store.has(k) ? store.get(k) : null; },
        setItem(k, v) { store.set(String(k), String(v)); },
        removeItem(k) { store.delete(k); },
    };
    const win = {
        localStorage: ls,
        setTimeout: (fn) => globalThis.setTimeout(fn, 0),
        clearTimeout: (t) => globalThis.clearTimeout(t),
        setInterval: () => 1,
        clearInterval() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() { return true; },
        location: { pathname: "/" },
    };
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    globalThis.document = doc;
    globalThis.window = win;
    resetLaunchpadRegistryForTesting();
    setLvEcosystemToggles({ launchpad: true });
    const elCards = makeEl("plugin_siyuan-lv-cards:topbar-lv-cards", "flex");
    const elHome = makeEl("plugin_siyuan-home_0");
    elHome.setAttribute("data-lv-pinned", "true");
    const elUnmanaged = makeEl("plugin_siyuan-homebrew_0", "inline-flex");
    elUnmanaged.setAttribute("data-lv-pinned", "true");
    const unregCards = lvLaunchpad.register({ id: "siyuan-lv-cards", name: "闪卡", fullName: "小驴闪卡", svgIcon: "icon", topBarElement: elCards, onClick() {} });
    const unregHome = lvLaunchpad.register({ id: "siyuan-home", name: "管家", fullName: "小驴管家", svgIcon: "icon", topBarElement: elHome, onClick() {} });
    let uCardsM = () => {};
    let uHomeM = () => {};
    let cleanA = () => {};
    let cleanB = () => {};
    try {
        syncTopBarConvergence();
        assert.equal(elCards.style.display, "none");
        assert.equal(elHome.style.display, "none");
        assert.equal(elHome.getAttribute("data-lv-conv-prev-pinned"), "true", "首次接管即记录原 pinned");
        assert.equal(elUnmanaged.style.display, "inline-flex");
        restoreTopBarConvergence();
        assert.equal(elCards.style.display, "flex", "restore 回放原 inline display");
        assert.equal(elHome.style.display, "", "restore 回放原空 display");
        assert.equal(elHome.getAttribute("data-lv-pinned"), "true", "原 pinned=true 被保真恢复");
        assert.equal(elUnmanaged.getAttribute("data-lv-pinned"), "true", "未接管元素 pinned 不被清");
        assert.equal(elUnmanaged.style.display, "inline-flex", "未接管元素 display 不被改");
        // 重复 restore 幂等，不覆盖 restore 后本地重设
        elHome.setAttribute("data-lv-pinned", "false");
        elHome.style.display = "block";
        restoreTopBarConvergence();
        assert.equal(elHome.getAttribute("data-lv-pinned"), "false");
        assert.equal(elHome.style.display, "block");

        // 闪卡方向1：初始 docked(隐藏) → 收敛期开启直连复习 → 关罗盘仍可见
        setLvEcosystemToggles({ launchpad: true });
        syncTopBarConvergence();
        elCards.removeAttribute("data-lv-pinned");
        lvLaunchpad.setPluginState("siyuan-lv-cards", "pinned");
        elCards.setAttribute("data-lv-pinned", "true");
        elCards.style.display = "";
        refreshTopBarConvergenceBaseline(elCards);
        setLvEcosystemToggles({ launchpad: false });
        assert.equal(elCards.style.display, "", "开启直连复习后关罗盘仍可见");
        assert.equal(elCards.getAttribute("data-lv-pinned"), "true");

        // 闪卡方向2：重新开罗盘(已 ON) → 收敛期关闭直连复习 → 关罗盘保持隐藏
        setLvEcosystemToggles({ launchpad: true });
        syncTopBarConvergence();
        lvLaunchpad.setPluginState("siyuan-lv-cards", "docked");
        elCards.removeAttribute("data-lv-pinned");
        elCards.style.display = "none";
        refreshTopBarConvergenceBaseline(elCards);
        setLvEcosystemToggles({ launchpad: false });
        assert.equal(elCards.style.display, "none", "关闭直连复习后关罗盘保持隐藏");
        assert.equal(elCards.hasAttribute("data-lv-pinned"), false);

        // 多 owner cleanup：首个 owner 退出不 restore，最后 owner 退出才 restore
        unregCards(); unregHome();
        setLvEcosystemToggles({ launchpad: true });
        uCardsM = lvLaunchpad.register({ id: "siyuan-lv-cards", name: "闪卡", fullName: "小驴闪卡", svgIcon: "icon", topBarElement: elCards, onClick() {} });
        uHomeM = lvLaunchpad.register({ id: "siyuan-home", name: "管家", fullName: "小驴管家", svgIcon: "icon", topBarElement: elHome, onClick() {} });
        elCards.style.display = "flex";
        lvLaunchpad.setPluginState("siyuan-lv-cards", "docked");
        syncTopBarConvergence();
        cleanA = lvLaunchpad.ensureDesktopEntry();
        cleanB = lvLaunchpad.ensureDesktopEntry();
        assert.equal(elCards.style.display, "none");
        cleanA();
        syncTopBarConvergence();
        assert.equal(elCards.style.display, "none", "仍有 owner 时保持接管");
        assert.equal(elCards.getAttribute("data-lv-convergence-managed"), "true");
        cleanB();
        assert.equal(elCards.style.display, "flex", "最后 owner 退出 restore 原 display");
        assert.equal(elCards.hasAttribute("data-lv-convergence-managed"), false);
    } finally {
        try { cleanA(); } catch {}
        try { cleanB(); } catch {}
        try { unregCards(); } catch {}
        try { unregHome(); } catch {}
        try { uCardsM(); } catch {}
        try { uHomeM(); } catch {}
        try { restoreTopBarConvergence(); } catch {}
        setLvEcosystemToggles({ launchpad: true });
        resetLaunchpadRegistryForTesting();
        globalThis.document = prevDoc;
        globalThis.window = prevWin;
    }
});
