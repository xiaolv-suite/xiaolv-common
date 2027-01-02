"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const {commandHotkeys, importRisk, menuHandlers, variableMemory, variablePrivacy, transfer} = require("./.build/entry.cjs");

const root = path.join(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");

test("T-P1-04: captureBlock hotkey 从 ⌥⇧S 迁移到 ⌥⇧⌘S，旧自配键仅作兼容口径", () => {
    assert.equal(commandHotkeys.DEFAULT_COMMAND_HOTKEYS.captureBlock, "⌥⇧⌘S");
    assert.equal(new Set(Object.values(commandHotkeys.DEFAULT_COMMAND_HOTKEYS)).size, 3);
    assert.notEqual(commandHotkeys.DEFAULT_COMMAND_HOTKEYS.captureBlock, "⌥⇧S", "默认键不得再撞 Slashtype");
});

test("T-P1-04: menu-handlers 3 轮热重载/重复 setup/半途抛错均零 eventBus 监听残留", () => {
    const listeners = new Map();
    const makePlugin = (throwOnStartSelection = false) => ({
        config: null,
        library: {getIndex: () => ({entries: []})},
        host: {
            currentDocId: () => null,
            isMobile: () => false,
            startSelectionTracking: () => {
                if (throwOnStartSelection) throw new Error("boom");
                return () => {};
            },
        },
        eventBus: {
            on: (event, handler) => {
                if (!listeners.has(event)) listeners.set(event, new Set());
                listeners.get(event).add(handler);
            },
            off: (event, handler) => { listeners.get(event)?.delete(handler); },
        },
        notify: () => {},
        i18nFn: () => (k) => k,
        captureCoordinator: {captureBlocksById: async () => {}, captureBlockRef: () => {}},
        addDock: () => {},
    });
    const expected = ["open-menu-link", "open-menu-image", "open-menu-doctree", "click-blockicon", "click-editortitleicon", "switch-protyle", "loaded-protyle-static", "ws-main"];
    const plugin = makePlugin(false);
    // 3 轮挂载/卸载
    for (let round = 0; round < 3; round += 1) {
        const cleanup = menuHandlers.setupSecondaryMenuHandlers(plugin);
        for (const evt of expected) assert.equal(listeners.get(evt)?.size, 1, `round ${round} ${evt} 只应有 1 个监听`);
        cleanup();
        for (const evt of expected) assert.equal(listeners.get(evt)?.size ?? 0, 0, `round ${round} cleanup 后 ${evt} 必须清零`);
    }
    // 半途异常（已注册全部 8 个监听后，startSelectionTracking 抛错）：wrapper 必须回收
    const broken = makePlugin(true);
    assert.throws(() => menuHandlers.setupSecondaryMenuHandlers(broken), /boom/);
    for (const evt of expected) assert.equal(listeners.get(evt)?.size ?? 0, 0, `异常半途后 ${evt} 必须回收，不能泄漏`);
});

test("T-P1-04: 导入风险审查识别动态变量/剪贴板/宏/片段/脚本标记（永不执行）", () => {
    const report = importRisk.analyzeImportRisk([
        {title: "纯文本", kramdown: "普通内容"},
        {title: "变量", kramdown: "你好 {{xlc:ask:客户姓名}}"},
        {title: "宏", kramdown: "今天 {{xlc:date}} 来自 {{xlc:clipboard}}"},
        {title: "片段", kramdown: "{{xlc:snippet:reply}}"},
        {title: "脚本", kramdown: "<script>alert(1)</script>"},
    ]);
    assert.equal(report.items.length, 5);
    assert.equal(report.items[1].flags.variable, true);
    assert.equal(report.items[2].flags.macro, true);
    assert.equal(report.items[2].flags.clipboard, true);
    assert.equal(report.items[3].flags.snippet, true);
    assert.equal(report.items[4].flags.script, true);
    assert.equal(report.counts.variable, 1);
    assert.equal(report.counts.snippet, 1);
    assert.equal(report.counts.script, 1);
    assert.equal(report.hasRisk, true);
    assert.equal(importRisk.analyzeImportRisk([{title: "干净", kramdown: "hello"}]).hasRisk, false);
});

test("T-P1-04: 变量记忆跳过敏感字段/值，保留普通字段并持久化口径不变", () => {
    let mem = variableMemory.normalizeVariableMemory(null);
    const now = 1700000000000;
    // 模型层保持 KIT-02 无损；隐私过滤在搜索模态的预填/记忆入口执行
    const cleaned = variableMemory.normalizeVariableMemory({enabled: true, values: {"登录密码": {value: "old", lastAt: 1}, "客户姓名": {value: "李四", lastAt: 2}}});
    assert.equal(cleaned.values["登录密码"].value, "old", "既有侧车快照字段无损保留（vault KIT-02）");
    assert.equal(variablePrivacy.isSensitiveVariableLabel("API Token"), true);
    assert.equal(variablePrivacy.isSensitiveVariableLabel("登录密码"), true);
    assert.equal(variablePrivacy.isSensitiveVariableLabel("联系电话"), false, "普通电话字段仍允许记忆");
    assert.equal(variablePrivacy.isSensitiveVariableValue("sk-secretkey12345678"), true);
    assert.equal(variablePrivacy.isSensitiveVariableValue("张三"), false);
    const searchModalSrc = read("src", "service", "search-modal.ts");
    assert.match(searchModalSrc, /isSensitiveVariableLabel\(String\(label\)\)/, "预填入口过滤敏感标签");
    assert.match(searchModalSrc, /isSensitiveVariableLabel\(key\)/, "记忆写入入口过滤敏感字段");
});

test("T-P1-04: 底栏 Top3 / 无格式直插 / 导入撤销 / 风险高亮 / 变量回填徽章接线守门", () => {
    const dialog = read("src", "ui", "dialog.ts");
    const starter = read("src", "ui", "starter-packs-dialog.ts");
    const varForm = read("src", "ui", "variable-form.ts");
    const importer = read("src", "service", "importer.ts");
    assert.match(dialog, /footerHintPlainInsert/, "底栏接入无格式直插提示");
    const hintsStart = dialog.indexOf("const hintsPairs");
    const hintsBlock = dialog.slice(hintsStart, hintsStart + 700);
    assert.ok(hintsBlock.indexOf("Enter") < hintsBlock.indexOf("选择"), "Enter 插入必须位于底栏最前 3 项");
    assert.ok(hintsBlock.indexOf("Enter") >= 0 && hintsBlock.indexOf("Alt+Shift+I") >= 0, "Top 3 含插入/复制/无格式直插");
    assert.match(dialog, /e\.code === "KeyI"/, "Alt/Option+Shift+I 快捷键接入");
    assert.match(dialog, /kramdownToPlainText\(raw \|\| ""\)/, "无格式直插先剥离 Markdown");
    assert.match(dialog, /empty\.compact-risk/, "便携分享码导入前展示风险审查");
    assert.match(dialog, /undoImportBatch!/, "分享码导入后支持一键撤销");
    assert.match(dialog, /lvNotify\.undo\(/, "分享码导入撤销通过 lvNotify.undo 回执");
    assert.match(starter, /analyzeImportRisk\(parseMarkdownPack\(pack\.markdown\)\.items\)/, "套件卡展示风险审查");
    assert.match(starter, /starter-hub\.risk-item\./, "套件预览逐项风险徽章");
    assert.match(starter, /starter-hub\.undo\./, "套件安装后一键撤销按钮");
    assert.match(starter, /deps\.undoImportBatch!/, "套件撤销调用 undoImportBatch");
    assert.match(varForm, /xlc-varform-memory-badge/, "变量记忆回填有独立高亮徽章");
    assert.match(varForm, /t\("varFormMemoryBadgeHint"\)/, "回填徽章有明确说明（双语键）");
    assert.match(importer, /receipt\.createdIds/, "导入回执记录新建条目 ID 供撤销");
    const docs = read("docs", "positioning.md");
    assert.match(docs, /T-P1-04/, "positioning.md 同步 T-P1-04 口径");
    assert.match(docs, /G27/, "positioning.md 同步 G27 关系说明");
    assert.match(read("README.md"), /Alt \+ Shift \+ Ctrl \+ S/);
    assert.match(read("README.en-US.md"), /Alt \+ Shift \+ Ctrl \+ S/);
});
