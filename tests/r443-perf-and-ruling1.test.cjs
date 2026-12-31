"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const {spawnSync} = require("node:child_process");
const {buildSync} = require("esbuild");
const sass = require("sass");

const {dialog} = require("./.build/entry.cjs");
const {CommonSearchDialog} = dialog;

function loadCommandsWithStub() {
    const sourcePath = path.resolve(__dirname, "../src/service/commands.ts");
    const built = buildSync({
        entryPoints: [sourcePath],
        bundle: true,
        platform: "node",
        format: "cjs",
        write: false,
        external: ["siyuan"],
        alias: {"@": path.resolve(__dirname, "../src")},
        loader: {".scss": "empty"},
    });
    const shim = new Module(sourcePath);
    shim.filename = sourcePath;
    shim.paths = Module._nodeModulePaths(path.dirname(sourcePath));
    const originalRequire = shim.require.bind(shim);
    shim.require = (id) => (id === "siyuan" ? require("./stub-siyuan.cjs") : originalRequire(id));
    shim._compile(built.outputFiles[0].text, sourcePath);
    return shim.exports;
}

const {HostBridge} = loadCommandsWithStub();
const ROOT = path.resolve(__dirname, "..");

test("R443-1: SCSS 内存编译与源码零 :has() 样式风暴选择器（无 dist 干净 CI 可跑）", () => {
    const entryScss = path.join(ROOT, "src", "styles", "index.scss");
    const compiled = sass.compile(entryScss, {silenceDeprecations: ["import"]});
    const compiledMatches = compiled.css.match(/:has\(/g) ?? [];
    assert.equal(compiledMatches.length, 0, `SCSS 内存编译产物不得包含任何 :has( 选择器，实际发现 ${compiledMatches.length} 条`);

    const distCssPath = path.join(ROOT, "dist", "index.css");
    if (fs.existsSync(distCssPath)) {
        const distCss = fs.readFileSync(distCssPath, "utf8");
        const distMatches = distCss.match(/:has\(/g) ?? [];
        assert.equal(distMatches.length, 0, `dist/index.css 不得包含任何 :has( 选择器，实际发现 ${distMatches.length} 条`);
    }

    const scssDir = path.join(ROOT, "src", "styles");
    for (const file of fs.readdirSync(scssDir)) {
        if (!file.endsWith(".scss")) continue;
        const raw = fs.readFileSync(path.join(scssDir, file), "utf8")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/\/\/[^\n]*/g, "");
        const scssMatches = raw.match(/:has\(/g) ?? [];
        assert.equal(scssMatches.length, 0, `src/styles/${file} 不得包含任何有效 :has( 选择器，实际发现 ${scssMatches.length} 条`);
    }
});

test("R443-1b: check-package 硬门禁负向验证（注入 :has() 必失败，零 :has() 通过）", (t) => {
    const checker = path.join(ROOT, "scripts", "check-package.cjs");
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "xlc-pkg-has-gate-"));
    t.after(() => fs.rmSync(tmpDir, {recursive: true, force: true}));

    // 构造最小合法 root-relative zip（复用 package-check 最小结构）
    const requiredEntries = [
        "index.js", "index.css", "plugin.json", "README.md", "LICENSE", "icon.png", "preview.png",
        "i18n/zh-CN.json", "i18n/en.json", "asset/pinyin-dict.json",
    ];
    const localParts = [];
    const centralParts = [];
    let localOffset = 0;
    for (const entry of requiredEntries) {
        const name = Buffer.from(entry, "utf8");
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(name.length, 26);
        localParts.push(local, name);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(name.length, 28);
        central.writeUInt32LE(localOffset, 42);
        centralParts.push(central, name);
        localOffset += local.length + name.length;
    }
    const centralDir = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(requiredEntries.length, 8);
    eocd.writeUInt16LE(requiredEntries.length, 10);
    eocd.writeUInt32LE(centralDir.length, 12);
    eocd.writeUInt32LE(localOffset, 16);
    const zipPath = path.join(tmpDir, "package.zip");
    fs.writeFileSync(zipPath, Buffer.concat([...localParts, centralDir, eocd]));

    const badCss = path.join(tmpDir, "bad.css");
    fs.writeFileSync(badCss, ".b3-dialog:has(.xlc-dialog){opacity:1}", "utf8");
    const badRes = spawnSync(process.execPath, [checker, zipPath], {
        encoding: "utf8",
        env: {...process.env, XLC_CHECK_CSS_PATH: badCss},
    });
    assert.equal(badRes.status, 1, "包含 :has() 的样式产物必须触发 check-package 失败");
    assert.match(badRes.stderr, /:has\(/);

    const goodCss = path.join(tmpDir, "good.css");
    fs.writeFileSync(goodCss, ".b3-dialog.xlc-sovereign-dialog{opacity:1}", "utf8");
    const goodRes = spawnSync(process.execPath, [checker, zipPath], {
        encoding: "utf8",
        env: {...process.env, XLC_CHECK_CSS_PATH: goodCss},
    });
    assert.equal(goodRes.status, 0, goodRes.stderr);
    assert.match(goodRes.stdout, /CSS 零 :has\(\)/);
});

test("R443-2: 拖拽列宽 pointermove 仅 rAF 更新样式且不写 localStorage，pointerup 才统一落盘 1 次", () => {
    const origLocalStorage = global.localStorage;
    const origRaf = global.requestAnimationFrame;
    const origCancelRaf = global.cancelAnimationFrame;

    try {
        const setItemCalls = [];
        global.localStorage = {
            getItem: () => null,
            setItem: (k, v) => setItemCalls.push({k, v}),
            removeItem: () => {},
        };

        let nextRafId = 1;
        const rafQueue = new Map();
        global.requestAnimationFrame = (fn) => {
            const id = nextRafId++;
            rafQueue.set(id, fn);
            return id;
        };
        global.cancelAnimationFrame = (id) => {
            rafQueue.delete(id);
        };
        const flushRaf = () => {
            const pending = Array.from(rafQueue.entries());
            rafQueue.clear();
            for (const [, fn] of pending) fn();
        };

        const makeClassList = () => {
            const s = new Set();
            return {
                _set: s,
                add: (...cls) => cls.forEach((c) => s.add(c)),
                remove: (...cls) => cls.forEach((c) => s.delete(c)),
                toggle: (c, f) => (f === undefined ? (s.has(c) ? (s.delete(c), false) : (s.add(c), true)) : (f ? (s.add(c), true) : (s.delete(c), false))),
                contains: (c) => s.has(c),
            };
        };

        const makeEl = (extra = {}) => {
            const attrs = new Map();
            const listeners = new Map();
            const styleProps = new Map();
            return {
                ...extra,
                attrs,
                listeners,
                styleProps,
                classList: makeClassList(),
                style: {
                    setProperty: (k, v) => styleProps.set(k, v),
                },
                setAttribute: (k, v) => attrs.set(k, v),
                getAttribute: (k) => attrs.get(k) ?? null,
                addEventListener: (ev, fn) => {
                    if (!listeners.has(ev)) listeners.set(ev, new Set());
                    listeners.get(ev).add(fn);
                },
                removeEventListener: (ev, fn) => {
                    listeners.get(ev)?.delete(fn);
                },
                emit(ev, payload = {}) {
                    for (const fn of Array.from(this.listeners.get(ev) ?? [])) {
                        fn({preventDefault() {}, stopPropagation() {}, ...payload});
                    }
                },
            };
        };

        const clipPanel = makeEl();
        const catTree = makeEl();
        const listEl = makeEl();
        const clipResizer = makeEl({
            dataset: {resizer: "clip"},
            setPointerCapture: () => {},
            releasePointerCapture: () => {},
        });
        const catResizer = makeEl({
            dataset: {resizer: "cat"},
            setPointerCapture: () => {},
            releasePointerCapture: () => {},
        });
        const listResizer = makeEl({
            dataset: {resizer: "list"},
            setPointerCapture: () => {},
            releasePointerCapture: () => {},
        });

        const bodyWrap = makeEl({
            querySelector(sel) {
                if (sel === `.xlc-col-resizer[data-resizer="clip"]`) return clipResizer;
                if (sel === `.xlc-col-resizer[data-resizer="cat"]`) return catResizer;
                if (sel === `.xlc-col-resizer[data-resizer="list"]`) return listResizer;
                if (sel === ".xlc-clip-panel") return clipPanel;
                if (sel === ".xlc-cat-tree") return catTree;
                return null;
            },
            querySelectorAll(sel) {
                if (sel === ".xlc-col-resizer") return [clipResizer, catResizer, listResizer];
                return [];
            },
        });

        const persistedCallbacks = [];
        const dlg = new CommonSearchDialog({
            t: (k) => k,
            notify: () => {},
            search: async () => ({entries: [], truncated: false, total: 0}),
            openSource: async () => ({ok: true, message: ""}),
            runAction: async () => ({ok: true, message: ""}),
            copyText: async () => true,
            getFavorites: () => [],
            getRecents: () => [],
            getHistory: () => [],
            clearHistory: () => {},
            recordSearch: () => {},
            editItem: async () => {},
            deleteItem: async () => {},
            toggleFavorite: () => false,
            isFavorite: () => false,
            close: () => {},
            isMobile: () => false,
            columnWidths: {clip: 260, cat: 180, list: 340},
            onColumnWidthsChange: (w) => persistedCallbacks.push(w),
        });
        dlg.listEl = listEl;
        dlg.setupColumnResizers(bodyWrap);

        // 初始装配不写 localStorage
        assert.equal(setItemCalls.length, 0, "初始化注入列宽不应写 localStorage");
        assert.equal(persistedCallbacks.length, 0, "初始化注入列宽不应触发回调写盘");

        // 开始拖拽 clip 分割线
        clipResizer.emit("pointerdown", {button: 0, clientX: 260, pointerId: 7});
        assert.equal(clipResizer.classList.contains("xlc-col-resizer--dragging"), true);

        // 连续多像素 pointermove：只允许更新视觉变量（且通过 rAF 节流），绝对禁止写 localStorage
        clipResizer.emit("pointermove", {clientX: 280});
        clipResizer.emit("pointermove", {clientX: 300});
        clipResizer.emit("pointermove", {clientX: 315});
        assert.equal(setItemCalls.length, 0, "pointermove 期间严禁调用 localStorage.setItem");
        assert.equal(persistedCallbacks.length, 0, "pointermove 期间严禁触发 onColumnWidthsChange");
        assert.equal(rafQueue.size, 1, "连续 pointermove 应合并为单次 rAF");

        flushRaf();
        assert.equal(bodyWrap.styleProps.get("--xlc-clip-w"), "315px", "rAF 后 CSS 变量应实时更新至最新像素");
        assert.equal(clipResizer.getAttribute("aria-valuenow"), "315");
        assert.equal(setItemCalls.length, 0, "rAF 刷新视觉后仍不得写 localStorage");

        // pointerup 结束拖拽：统一落盘 1 次
        clipResizer.emit("pointerup", {pointerId: 7});
        assert.equal(clipResizer.classList.contains("xlc-col-resizer--dragging"), false);
        assert.equal(setItemCalls.length, 1, "pointerup 结束拖拽后必须写盘 1 次");
        assert.equal(setItemCalls[0].k, "xlc_column_widths_v1");
        assert.deepEqual(JSON.parse(setItemCalls[0].v), {clip: 315, cat: 180, list: 340});
        assert.equal(persistedCallbacks.length, 1, "pointerup 后应触发 1 次 onColumnWidthsChange");
        assert.deepEqual(persistedCallbacks[0], {clip: 315, cat: 180, list: 340});
    } finally {
        global.localStorage = origLocalStorage;
        global.requestAnimationFrame = origRaf;
        global.cancelAnimationFrame = origCancelRaf;
    }
});

test("R443-3: selectionchange + keyup 150ms 合流防抖且弹窗未打开时短路跳过 cloneRange", async () => {
    const origWindow = global.window;
    const origDoc = global.document;
    try {
        const DOC_ID = "20261125000088-docperf";
        let cloneCount = 0;
        let getSelectionCount = 0;

        const paraText = {nodeType: 3, isConnected: true};
        const makeNode = (opts) => ({
            ...opts,
            isConnected: true,
            closest(sel) {
                if (this._matches?.(sel)) return this;
                return this.parentElement ? this.parentElement.closest(sel) : null;
            },
            contains(node) {
                if (node === this) return true;
                return (this._children || []).some((c) => (typeof c.contains === "function" ? c.contains(node) : c === node));
            },
        });
        const protyleEl = makeNode({_matches: (s) => s.includes(".protyle") && !s.includes(".fn__none")});
        const wysiwygEl = makeNode({parentElement: protyleEl, _matches: (s) => s.includes(".protyle-wysiwyg")});
        const blockEl = makeNode({parentElement: wysiwygEl, _matches: (s) => s.includes("[data-node-id]")});
        const editEl = makeNode({parentElement: blockEl, _children: [paraText], _matches: (s) => s.includes('[contenteditable="true"]')});
        blockEl._children = [editEl];
        wysiwygEl._children = [blockEl];
        protyleEl._children = [wysiwygEl];
        paraText.parentElement = editEl;

        const makeRange = (node) => ({
            startContainer: node,
            commonAncestorContainer: node,
            cloneRange() {
                cloneCount += 1;
                return makeRange(node);
            },
        });
        const activeRange = makeRange(paraText);

        const listeners = new Map();
        global.document = {
            addEventListener(ev, fn) { listeners.set(ev, fn); },
            removeEventListener(ev) { listeners.delete(ev); },
            querySelector: () => null,
        };
        global.window = {
            getSelection: () => {
                getSelectionCount += 1;
                return {
                    rangeCount: 1,
                    getRangeAt: () => activeRange,
                };
            },
        };

        const owner = {searchDialog: null, quickAccessPopoverDismiss: null, dockView: null};
        const host = new HostBridge({}, owner);
        host.recordActiveEditor({
            protyle: {
                block: {rootID: DOC_ID},
                disabled: false,
                element: protyleEl,
                wysiwyg: {element: wysiwygEl},
                toolbar: {range: null},
            },
        });
        const stop = host.startSelectionTracking();
        const initialSeq = host.getSelectionSeq();

        // 1. 空窗短路：常用弹窗/浮窗未打开时，频繁触发 selectionchange 与 keyup 完全跳过 DOM 匹配与 cloneRange
        for (let i = 0; i < 20; i++) {
            listeners.get("selectionchange")?.();
            listeners.get("keyup")?.();
        }
        await new Promise((r) => setTimeout(r, 200));
        assert.equal(cloneCount, 0, "弹窗未打开时打字期间不得执行 cloneRange");
        assert.equal(getSelectionCount, 0, "弹窗未打开时打字期间不得重复读取 window.getSelection");
        assert.equal(host.getSelectionSeq(), initialSeq);

        // 2. 弹窗打开状态：selectionchange + keyup 合流至 150ms 防抖（同期多事件仅执行 1 次）
        owner.searchDialog = {open: true};
        listeners.get("selectionchange")?.();
        listeners.get("keyup")?.();
        listeners.get("selectionchange")?.();
        listeners.get("keyup")?.();
        assert.equal(cloneCount, 0, "150ms 防抖窗口内不得同步执行 cloneRange");

        await new Promise((r) => setTimeout(r, 210));
        assert.equal(cloneCount, 1, "150ms 防抖收敛后仅执行 1 次 cloneRange");
        assert.ok(host.getSelectionSeq() > initialSeq, "防抖收敛后应更新 selectionSeq");

        // 3. 弹窗关闭时直接触发插入捕获，按需实时解析选区（零退化）
        owner.searchDialog = null;
        const snap = host.captureInsertTarget();
        assert.equal(snap.docId, DOC_ID);
        assert.ok(snap.handle, "按需 captureInsertTarget 仍可精确捕获目标范围");

        stop();
    } finally {
        global.window = origWindow;
        global.document = origDoc;
    }
});

test("R443-4: Ruling 1 移除设置页重复的「外观与动效」分区、导航锚点与 mountLvUiPrefsSection 引用", () => {
    const settingsTs = fs.readFileSync(path.join(ROOT, "src", "ui", "settings-dialog.ts"), "utf8");
    assert.doesNotMatch(settingsTs, /mountLvUiPrefsSection/, "设置页不得再导入或调用 mountLvUiPrefsSection");
    assert.doesNotMatch(settingsTs, /xlc-settings-appearance/, "设置页不得再包含 xlc-settings-appearance 导航锚点或分区");
    assert.doesNotMatch(settingsTs, /外观与动效/, "设置页不得再渲染重复的「外观与动效」分区");
});
