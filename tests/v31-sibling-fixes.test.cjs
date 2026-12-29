"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const {buildSync} = require("esbuild");

const ROOT = path.resolve(__dirname, "..");
const bundle = require("./.build/entry.cjs");
const zhI18n = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "i18n", "zh-CN.json"), "utf8"));
const tZh = (key, ...args) => {
    let text = zhI18n[key] ?? key;
    for (const arg of args) text = text.replace("%s", arg);
    return text;
};

function makeDomNode(tag = "div") {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const cls = new Set();
    const el = {
        tagName: tag.toUpperCase(),
        children,
        style: {
            setProperty(k, v) { this[k] = v; },
            removeProperty(k) { delete this[k]; },
        },
        dataset: {},
        hidden: false,
        disabled: false,
        checked: false,
        isConnected: true,
        textContent: "",
        innerHTML: "",
        placeholder: "",
        title: "",
        value: "",
        className: "",
        classList: {
            add: (...c) => c.forEach((x) => cls.add(x)),
            remove: (...c) => c.forEach((x) => cls.delete(x)),
            toggle: (c, f) => {
                const on = f === undefined ? !cls.has(c) : Boolean(f);
                if (on) cls.add(c); else cls.delete(c);
                return on;
            },
            contains: (c) => cls.has(c) || String(el.className || "").split(/\s+/).includes(c),
        },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.get(k) ?? null; },
        removeAttribute(k) { attrs.delete(k); },
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(fn);
        },
        removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
        dispatchEvent(ev) {
            for (const fn of listeners.get(ev.type) || []) fn(ev);
            return true;
        },
        appendChild(child) {
            if (child && typeof child === "object") {
                child.parentNode = el;
                children.push(child);
            }
            return child;
        },
        append(...nodes) {
            for (const n of nodes) {
                if (typeof n === "string") el.textContent += n;
                else if (n) el.appendChild(n);
            }
        },
        insertBefore(child, ref) {
            const idx = children.indexOf(ref);
            if (idx >= 0) children.splice(idx, 0, child);
            else children.push(child);
            return child;
        },
        remove() {},
        focus() {},
        select() {},
        click() { el.dispatchEvent({type: "click", preventDefault() {}, stopPropagation() {}}); },
        querySelector(sel) { return el.querySelectorAll(sel)[0] ?? null; },
        querySelectorAll(sel) {
            const out = [];
            const walk = (node) => {
                for (const c of node.children || []) {
                    const clsHit = sel.startsWith(".") && c.classList?.contains(sel.slice(1));
                    const attrMatch = sel.match(/^\[data-xlc-control="([^"]+)"\]$/);
                    const ctrlHit = attrMatch && c.dataset?.xlcControl === attrMatch[1];
                    if (clsHit || ctrlHit) out.push(c);
                    walk(c);
                }
            };
            walk(el);
            return out;
        },
    };
    return el;
}

function loadSourceModule(relPath, siyuanOverrides = {}) {
    const sourcePath = path.join(ROOT, relPath);
    const built = buildSync({
        entryPoints: [sourcePath],
        bundle: true,
        write: false,
        format: "cjs",
        platform: "node",
        target: "node18",
        external: ["siyuan"],
    });
    const mod = new Module(sourcePath);
    mod.filename = sourcePath;
    mod.paths = Module._nodeModulePaths(path.dirname(sourcePath));
    const origRequire = mod.require.bind(mod);
    mod.require = (id) => (id === "siyuan" ? {Dialog: siyuanOverrides.Dialog, Menu: siyuanOverrides.Menu, confirm: siyuanOverrides.confirm || (() => {})} : origRequire(id));
    mod._compile(built.outputFiles[0].text, sourcePath);
    return mod.exports;
}

test("V31-COMMON-01: SCSS 顶栏安全区、软键盘隐藏 .xlc-gm-phone-bottom-nav、以及 0 :has( 门禁", () => {
    const scss = fs.readFileSync(path.join(ROOT, "src", "styles", "index.scss"), "utf8");
    const topbarMatch = scss.match(/\.xlc-gm-phone-topbar\s*\{[\s\S]*?\}/);
    assert.ok(topbarMatch && topbarMatch[0].includes("env(safe-area-inset-top"), ".xlc-gm-phone-topbar 必须包含 env(safe-area-inset-top)");
    const kbBlock = scss.match(/&\[data-keyboard-open="true"\]\s*\{[\s\S]*?\n\s*\}/);
    assert.ok(kbBlock && kbBlock[0].includes(".xlc-gm-phone-bottom-nav"), "[data-keyboard-open='true'] 必须并入隐藏 .xlc-gm-phone-bottom-nav");
    const maxHBlock = scss.match(/@media \(max-height: 500px\)\s*\{[\s\S]*?\n\s*\}/);
    assert.ok(maxHBlock && maxHBlock[0].includes(".xlc-gm-phone-bottom-nav"), "@media (max-height: 500px) 必须并入隐藏 .xlc-gm-phone-bottom-nav");

    // 四表单不得再使用 window.innerHeight - visualViewport.height 失效判定
    for (const rel of ["src/ui/capture-dialog.ts", "src/ui/quick-edit.ts", "src/ui/variable-form.ts", "src/ui/csv-tsv-wizard.ts"]) {
        const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
        assert.equal(src.includes("window.innerHeight -"), false, `${rel} 禁止再用 window.innerHeight - vv.height`);
        assert.ok(src.includes("bindMobileKeyboardViewport"), `${rel} 必须接入 bindMobileKeyboardViewport`);
    }

    // 全 src 目录 0 :has( 门禁（剥离单行/块注释后检查真实代码与选择器）
    const stripComments = (txt) => txt.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const walkSrc = (dir) => {
        for (const ent of fs.readdirSync(dir, {withFileTypes: true})) {
            const p = path.join(dir, ent.name);
            if (ent.isDirectory()) walkSrc(p);
            else if (/\.(ts|tsx|scss|css)$/i.test(ent.name)) {
                const txt = stripComments(fs.readFileSync(p, "utf8"));
                assert.equal(txt.includes(":has("), false, `${p} 不得包含 :has(`);
            }
        }
    };
    walkSrc(path.join(ROOT, "src"));
});

test("V31-COMMON-02: bindMobileKeyboardViewport 在 Android adjustResize 下正确触发 lv-keyboard-open 与 --lv-vv-h，收起后复位", (t) => {
    const prevWin = global.window;
    const vvListeners = new Map();
    const winListeners = new Map();
    const vv = {
        height: 844,
        addEventListener(ev, fn) { vvListeners.set(ev, fn); },
        removeEventListener(ev) { vvListeners.delete(ev); },
    };
    global.window = {
        innerWidth: 390,
        innerHeight: 844,
        visualViewport: vv,
        addEventListener(ev, fn) { winListeners.set(ev, fn); },
        removeEventListener(ev) { winListeners.delete(ev); },
    };
    t.after(() => { global.window = prevWin; });

    const {bindMobileKeyboardViewport} = loadSourceModule("src/ui/dialog-dom.ts");
    const dlgEl = makeDomNode("div");
    const container = makeDomNode("div");
    const cleanup = bindMobileKeyboardViewport(dlgEl, {container});

    assert.equal(dlgEl.classList.contains("lv-keyboard-open"), false, "初始态未缩窄不应标记 lv-keyboard-open");
    assert.equal(dlgEl.style["--lv-vv-h"], "844px");

    // 模拟 Android adjustResize：window.innerHeight 与 vv.height 同步缩窄到 460
    global.window.innerHeight = 460;
    vv.height = 460;
    vvListeners.get("resize")();
    assert.equal(dlgEl.classList.contains("lv-keyboard-open"), true, "adjustResize 同步缩窄必须识别软键盘弹起");
    assert.equal(dlgEl.style["--lv-vv-h"], "460px");
    assert.equal(container.style["--lv-vv-h"], "460px");

    // 键盘收起：恢复 844
    global.window.innerHeight = 844;
    vv.height = 844;
    vvListeners.get("resize")();
    assert.equal(dlgEl.classList.contains("lv-keyboard-open"), false, "键盘收起后必须移除 lv-keyboard-open");
    cleanup();
});

test("V31-COMMON-03: share-card.ts 移动端优先剥离 (Ctrl+V)（即使 zh-CN i18n 键非空），桌面端保留；向导 Step 1 仅单一 primary", (t) => {
    const prevWin = global.window;
    const prevDoc = global.document;
    const doc = {
        body: makeDomNode("body"),
        createElement: (tag) => makeDomNode(tag),
        createElementNS: (_ns, tag) => makeDomNode(tag),
        activeElement: null,
    };
    global.document = doc;
    t.after(() => {
        global.window = prevWin;
        global.document = prevDoc;
    });

    class FakeDialog {
        constructor(opts) {
            this.opts = opts;
            this.element = makeDomNode("div");
            const container = makeDomNode("div");
            container.className = "b3-dialog__container";
            const header = makeDomNode("div");
            header.className = "b3-dialog__header";
            const title = makeDomNode("div");
            title.className = "b3-dialog__title";
            header.appendChild(title);
            const body = makeDomNode("div");
            body.className = "b3-dialog__body";
            container.append(header, body);
            this.element.appendChild(container);
        }
        destroy() { this.opts?.destroyCallback?.(); }
    }

    // 1. 移动端 share-card
    global.window = {innerWidth: 390, innerHeight: 844, addEventListener() {}, removeEventListener() {}};
    const shareMod = loadSourceModule("src/ui/share-card.ts", {Dialog: FakeDialog});
    const mDlg = shareMod.openShareCardDialog(
        {t: tZh, copyText: async () => true},
        {id: "x1", title: "问候", itemType: "text", summary: "您好"},
        "xlc-share-test",
    );
    const mTip = mDlg.element.querySelector(".xlc-share-card-tip");
    assert.ok(mTip && !mTip.textContent.includes("Ctrl+V"), "移动端 shareCardTip 绝不能出现 Ctrl+V");
    mDlg.destroy();

    // 2. 桌面端 share-card（负向验证：桌面仍保留 Ctrl+V）
    global.window = {innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {}};
    const dDlg = shareMod.openShareCardDialog(
        {t: tZh, copyText: async () => true},
        {id: "x1", title: "问候", itemType: "text", summary: "您好"},
        "xlc-share-test",
    );
    const dTip = dDlg.element.querySelector(".xlc-share-card-tip");
    assert.ok(dTip && dTip.textContent.includes("Ctrl+V"), "桌面端 shareCardTip 应保留 Ctrl+V 提示");
    dDlg.destroy();

    // 3. 向导 Step 1 单主按钮检查
    const settingsSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "settings-dialog.ts"), "utf8");
    const wizardSlice = settingsSrc.slice(settingsSrc.indexOf("const oneClickBtn"), settingsSrc.indexOf("function buildAiSection"));
    const step1PrimaryMatches = wizardSlice.match(/(oneClickBtn|createBtn|nextBtn)\.className\s*=\s*"[^"]*xlc-btn-primary[^"]*"/g) || [];
    assert.equal(step1PrimaryMatches.length, 1, "向导 Step 1 只允许 oneClickBtn 使用 xlc-btn-primary");
    assert.ok(step1PrimaryMatches[0].startsWith("oneClickBtn"), "Step 1 唯一主按钮必须是 oneClickBtn");
});

test("V31-COMMON-04: dialog.ts / capture-dialog.ts 移动端剥离桌面快捷键后缀", () => {
    const dialogSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "dialog.ts"), "utf8");
    assert.ok(dialogSrc.includes('isMobile ? "" : " (Alt+B)"'));
    assert.ok(dialogSrc.includes('isMobile ? "" : " (Alt+E)"'));
    assert.ok(dialogSrc.includes('isMobile ? "复制块引用语法" : "复制块引用语法 (Alt+R)"'));
    assert.ok(dialogSrc.includes('isMobile ? "复制纯文本" : "复制纯文本 (Alt+Shift+R)"'));
    assert.ok(dialogSrc.includes('isMobile ? "一键沉淀为常用语" : "一键沉淀为常用语 (Alt+S)"'));
    assert.ok(dialogSrc.includes('isMobile ? addQueueLabel : appendCommandHotkeyHint(addQueueLabel, "pasteQueueNext")'));
    assert.equal(dialogSrc.includes("加入连续取用队列 (⌥⇧Q)"), false, "队列菜单不得写死已移除的默认快捷键");
    assert.ok(dialogSrc.includes('this.deps.isMobile() ? "退出多选" : "退出多选 (Esc)"'));
    const capSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "capture-dialog.ts"), "utf8");
    assert.ok(capSrc.includes("isMobileModal") && capSrc.includes("误关弹窗将自动保留防丢"));
});

test("V31-COMMON-05: kernel client & StorageManager 接入 isLvSyncLockError 指数退避重试，且普通业务错不重试", async () => {
    // 1. 写端点遇同步锁 code=-1 必须重试并最终成功
    let lockCalls = 0;
    const kernelLock = bundle.client.createKernelClient({
        syncPost: async () => {
            lockCalls += 1;
            if (lockCalls < 3) return {code: -1, msg: "正在应用同步改动，请稍后重试"};
            return {code: 0, data: [{doOperations: [{id: "20240101120000-abcdefg"}]}]};
        },
    });
    const res = await kernelLock.request("appendBlock", {parentID: "20240101120000-abcdefg", data: "hi", dataType: "markdown"});
    assert.ok(Array.isArray(res));
    assert.equal(lockCalls, 3, "写端点命中同步锁应执行指数退避重试直至成功");

    // 2. 负向验证：写端点普通业务错误 code=-1（非同步锁）绝不重试
    let bizCalls = 0;
    const kernelBiz = bundle.client.createKernelClient({
        syncPost: async () => {
            bizCalls += 1;
            return {code: -1, msg: "invalid block id"};
        },
    });
    await assert.rejects(
        () => kernelBiz.request("appendBlock", {parentID: "bad", data: "hi", dataType: "markdown"}),
        (err) => err instanceof bundle.client.KernelError && err.message === "invalid block id",
    );
    assert.equal(bizCalls, 1, "普通非同步锁业务报错绝不重试");

    // 3. StorageManager loadConfig / loadState 命中同步锁自动退避重试
    let cfgCalls = 0;
    let stateCalls = 0;
    const mgr = new bundle.storageManager.StorageManager({
        maxRetries: 2,
        retryDelayMs: 10,
        backend: {
            async loadData(key) {
                if (key.includes("config")) {
                    cfgCalls++;
                    if (cfgCalls === 1) throw new Error("正在应用同步改动");
                    return {configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: ["d1"], createdDocIds: [], configuredAt: 1};
                }
                stateCalls++;
                if (stateCalls === 1) throw new Error("正在同步：database is locked");
                return {schemaVersion: 2, pinnedIds: [], recentIds: []};
            },
            async saveData() { return {code: 0}; },
        },
    });
    const cfgRes = await mgr.loadConfig();
    const stateRes = await mgr.loadState();
    assert.equal(cfgRes.ok, true);
    assert.equal(cfgCalls, 2);
    assert.equal(stateRes.ok, true);
    assert.equal(stateCalls, 2);
});

test("V31-COMMON-06: formatKernelErrorForUser 剥离 /api/... 与原始 kernel error 为友好中文", () => {
    const {formatKernelErrorForUser} = bundle.errors;
    assert.equal(
        formatKernelErrorForUser(new Error("kernel error on /api/block/updateBlock: code=-1 msg=正在应用同步改动")),
        "思源正在同步数据，请稍后重试",
    );
    const sanitized = formatKernelErrorForUser(new Error("kernel error on /api/filetree/createDocWithMd (code=-1)"));
    assert.equal(sanitized.includes("/api/"), false);
    assert.equal(sanitized.includes("kernel error"), false);
    assert.equal(sanitized, "操作未完成，请稍后重试");
    // 含可读中文业务报错时保留清洗后的中文
    assert.equal(
        formatKernelErrorForUser(new Error("[/api/block/updateBlock] code=-1 msg=目标文档不存在")),
        "目标文档不存在",
    );
});

test("V31-COMMON-07: 桌面主视图 dialog / settings-dialog / dock-view 报错出口均接入 formatKernelErrorForUser", () => {
    for (const rel of ["src/ui/dialog.ts", "src/ui/settings-dialog.ts", "src/ui/dock-view.ts"]) {
        const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
        assert.ok(src.includes("formatKernelErrorForUser("), `${rel} 必须接入 formatKernelErrorForUser`);
    }
    const dockSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "dock-view.ts"), "utf8");
    assert.equal(dockSrc.includes("toErrorMessage("), false, "dock-view.ts 不应再裸用 toErrorMessage");
});
