"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const bundle = require("./.build/entry.cjs");
const {item, search, expansion, variables, inlineExpansion, dockAndSlash} = bundle;
const root = path.resolve(__dirname, "..");

test("X-04a: ; 前缀简码规范化、唯一命中与两前缀区分", () => {
    assert.equal(item.cleanShortcode(";meet"), ";meet");
    assert.equal(item.cleanShortcode("；meet"), ";meet");
    assert.equal(item.cleanShortcode("  ;BUG  "), ";bug");
    assert.equal(item.cleanShortcode("wk"), ":wk");
    assert.equal(item.cleanShortcode(":wk"), ":wk");
    // 重复前缀收紧：保留最后一个前缀（全角；归一为 ;）
    assert.equal(item.cleanShortcode("::wk"), ":wk");
    assert.equal(item.cleanShortcode(";;meet"), ";meet");
    assert.equal(item.cleanShortcode(":;meet"), ";meet");
    assert.equal(item.cleanShortcode("；；meet"), ";meet");
    assert.equal(item.cleanShortcode(":；meet"), ";meet");

    const meet = {
        id: "xlc-meet000001",
        blockId: "20261227160000-meet001",
        libraryDocId: "20261227160000-libdoc1",
        itemType: "markdown",
        title: "会议纪要开头",
        alias: "",
        shortcode: ";meet",
        tags: [],
        category: "",
        summary: "",
        createdAt: 1,
        updatedAt: 1,
    };
    const colonMeet = {...meet, id: "xlc-meet000002", shortcode: ":meet", title: "冒号纪要"};

    assert.equal(search.calculateShortcodeBoost(meet, ";meet", [";meet"]), search.SHORTCODE_EXACT_MATCH_BOOST);
    assert.equal(search.calculateShortcodeBoost(meet, "meet", ["meet"]), search.SHORTCODE_EXACT_MATCH_BOOST);
    assert.equal(search.calculateShortcodeBoost(meet, ";me", [";me"]), search.SHORTCODE_PREFIX_MATCH_BOOST);
    assert.equal(search.calculateShortcodeBoost(meet, "；meet", ["meet"]), search.SHORTCODE_EXACT_MATCH_BOOST);
    assert.equal(search.calculateShortcodeBoost(colonMeet, ";meet", ["meet"]), 0);
    assert.equal(search.calculateShortcodeBoost(colonMeet, "；meet", ["meet"]), 0);
    assert.equal(search.calculateShortcodeBoost(meet, ":meet", [":meet"]), 0);

    assert.equal(search.findExactShortcodeMatch([meet], ";meet")?.id, "xlc-meet000001");
    assert.equal(search.findExactShortcodeMatch([meet], "；meet")?.id, "xlc-meet000001");
    assert.equal(search.findExactShortcodeMatch([meet], "meet")?.id, "xlc-meet000001");
    assert.equal(search.findExactShortcodeMatch([meet, colonMeet], ";meet")?.id, "xlc-meet000001");
    assert.equal(search.findExactShortcodeMatch([meet, colonMeet], "；meet")?.id, "xlc-meet000001");
    assert.equal(search.findExactShortcodeMatch([meet, colonMeet], ":meet")?.id, "xlc-meet000002");
    assert.equal(search.findExactShortcodeMatch([meet, colonMeet], "meet"), null);

    // 端到端匹配/排序隔离：;meet 与 ；meet 不得命中或打平 :meet，反向同理；裸词 meet 仍双命中
    const semiExact = search.matchEntry(meet, ";meet");
    assert.ok(semiExact);
    assert.equal(semiExact.matchedBy, "shortcode");
    assert.equal(semiExact.score, 510); // 简码含词 10 + 精确简码加权 500
    const semiFullwidth = search.matchEntry(meet, "；meet");
    assert.ok(semiFullwidth);
    assert.equal(semiFullwidth.matchedBy, "shortcode");
    assert.equal(semiFullwidth.score, 510);
    assert.equal(search.matchEntry(colonMeet, ";meet"), null);
    assert.equal(search.matchEntry(colonMeet, "；meet"), null);
    assert.equal(search.matchEntry(colonMeet, ";me"), null);
    assert.equal(search.matchEntry(meet, ":meet"), null);
    assert.equal(search.matchEntry(meet, ";me")?.score, 260); // 10 + 前缀简码加权 250
    assert.equal(search.matchEntry(colonMeet, ":meet")?.score, 519); // 19 + 500
    assert.equal(search.matchEntry(colonMeet, ":me")?.score, 265); // 15 + 250
    assert.equal(search.matchEntry(meet, "meet")?.score, 510);
    assert.equal(search.matchEntry(colonMeet, "meet")?.score, 510);

    const ctx = {favorites: new Set(), recents: new Map(), now: Date.now()};
    const both = [meet, colonMeet];
    const semiOnly = search.searchEntries(both, {text: ";meet"}, ctx);
    assert.deepEqual(semiOnly.map((r) => [r.entry.id, r.score]), [["xlc-meet000001", 510]]);
    const semiFullOnly = search.searchEntries(both, {text: "；meet"}, ctx);
    assert.deepEqual(semiFullOnly.map((r) => [r.entry.id, r.score]), [["xlc-meet000001", 510]]);
    const colonOnly = search.searchEntries(both, {text: ":meet"}, ctx);
    assert.deepEqual(colonOnly.map((r) => [r.entry.id, r.score]), [["xlc-meet000002", 519]]);
    const semiPrefixOnly = search.searchEntries(both, {text: ";me"}, ctx);
    assert.deepEqual(semiPrefixOnly.map((r) => [r.entry.id, r.score]), [["xlc-meet000001", 260]]);
    const colonPrefixOnly = search.searchEntries(both, {text: ":me"}, ctx);
    assert.deepEqual(colonPrefixOnly.map((r) => [r.entry.id, r.score]), [["xlc-meet000002", 265]]);
    const bareBoth = search.searchEntries(both, {text: "meet"}, ctx);
    assert.deepEqual(bareBoth.map((r) => r.entry.id).sort(), ["xlc-meet000001", "xlc-meet000002"]);
    assert.ok(bareBoth.every((r) => r.score === 510));

    const matched = expansion.matchInlineShortcodeAtCaret("安排 ;meet", [
        {trigger: ";meet", item: {id: meet.id, title: meet.title, varCount: 2}},
    ]);
    assert.ok(matched);
    assert.equal(matched.trigger, ";meet");
    assert.equal(matched.matchLength, 5);
    // 全角分号由中文输入法敲出时同样触发（归一为 ; 后按 trigger 匹配）
    const fullwidthMatched = expansion.matchInlineShortcodeAtCaret("安排 ；meet", [
        {trigger: ";meet", item: {id: meet.id, title: meet.title, varCount: 2}},
    ]);
    assert.ok(fullwidthMatched);
    assert.equal(fullwidthMatched.trigger, ";meet");
    assert.equal(fullwidthMatched.matchLength, 5);
    assert.equal(expansion.matchInlineShortcodeAtCaret("安排 ；meet", [
        {trigger: ":meet", item: {id: colonMeet.id, title: colonMeet.title, varCount: 2}},
    ]), null);
    assert.equal(expansion.matchInlineShortcodeAtCaret("代码 `;meet", [{trigger: ";meet", item: {id: meet.id, title: meet.title}}]), null);
});

test("X-04b: 行内 ;meet 触发变量表单：预览/取消不写入/确认带 fills 插入", async () => {
    let promptOpts = null;
    const runs = [];
    const released = [];
    const mockPlugin = {
        library: {
            getItem: async () => ({
                ok: true,
                data: {id: "xlc-meet000001", blockId: "20261227160000-meet001", libraryDocId: "20261227160000-libdoc1", itemType: "markdown", title: "会议纪要开头"},
            }),
            getItemKramdown: async () => ({ok: true, data: "会议：{{xlc:ask:联系人}}，地点：{{input:地点=会议室}}"}),
            expandSnippetRefs: async (s) => s,
        },
        executor: {
            run: async (_item, mode, opts) => {
                runs.push({mode, opts});
                return {ok: true, message: "ok", mode, downgraded: false, pendingVerification: []};
            },
        },
        host: {
            captureInsertTarget: () => ({editor: {}, handle: "editor-1"}),
            releaseInsertTarget: (target) => released.push(target.handle),
        },
        state: {insert: {promptVariables: true}, variableMemory: {enabled: true, values: {}}},
        i18nFn: () => (k) => k,
        notify: () => {},
        recordUsage: () => {},
        service: {touchRecent: () => {}},
        persistSoon: () => {},
        receiptText: (m) => m,
        notifyExternalDataChange: () => {},
    };
    const svc = new dockAndSlash.DockAndSlashService(mockPlugin);
    svc.promptVariableFill = async (opts) => {
        promptOpts = opts;
    };

    let deferred = false;
    let committed = false;
    let restored = false;
    const controls = {
        deferTokenRemoval: () => { deferred = true; },
        commitTokenRemoval: () => { committed = true; return true; },
        restoreToken: () => { restored = true; },
    };

    const ok = await svc.quickInsertById("xlc-meet000001", controls);
    assert.equal(ok, true);
    assert.equal(deferred, true);
    assert.equal(committed, false, "打开变量表单时不得提前删除行内简码");
    assert.ok(promptOpts);
    assert.equal(promptOpts.title, "会议纪要开头");
    assert.deepEqual(promptOpts.fields.map((f) => [f.name, f.kind, f.defaultValue || ""]), [
        ["联系人", "text", ""],
        ["地点", "text", "会议室"],
    ]);
    const preview = variables.expandAsks(promptOpts.templateText, {联系人: "张三", 地点: "会议室"});
    assert.equal(preview, "会议：张三，地点：会议室");
    assert.equal(variables.countAskFields(promptOpts.templateText), 2);

    // 取消：不删简码、不执行插入、释放目标
    promptOpts.onCancel();
    assert.equal(committed, false);
    assert.equal(runs.length, 0);
    assert.deepEqual(released, ["editor-1"]);

    // 确认：先移除简码再带 fills 插入
    promptOpts = null;
    committed = false;
    restored = false;
    released.length = 0;
    await svc.quickInsertById("xlc-meet000001", controls);
    assert.ok(promptOpts);
    await promptOpts.onConfirm({联系人: "李四", 地点: "302 会议室"});
    assert.equal(committed, true);
    assert.equal(restored, false);
    assert.equal(runs.length, 1);
    assert.equal(runs[0].mode, "insert");
    assert.deepEqual(runs[0].opts.fills, {联系人: "李四", 地点: "302 会议室"});
    assert.deepEqual(released, ["editor-1"]);
    // 变量记忆记忆本次填写（本机偏好，不写用户原文）
    assert.equal(mockPlugin.state.variableMemory.values["联系人"].value, "李四");

    // 复制路径：带 fills 复制，不写编辑区
    promptOpts = null;
    runs.length = 0;
    await svc.quickInsertById("xlc-meet000001", controls);
    await promptOpts.onCopy({联系人: "王五", 地点: "大厅"});
    assert.equal(runs.length, 1);
    assert.equal(runs[0].mode, "copy");
    assert.deepEqual(runs[0].opts.fills, {联系人: "王五", 地点: "大厅"});
});

test("M2: 悬浮窗回执与词库写回错误走 i18n，zh/en 键集与占位符一致", () => {
    const zh = require(path.join(root, "src/i18n/zh-CN.json"));
    const en = require(path.join(root, "src/i18n/en.json"));
    assert.equal(typeof zh.floatCopied, "string");
    assert.equal(typeof zh.floatCopyFailed, "string");
    assert.equal(typeof en.floatCopied, "string");
    assert.equal(typeof en.floatCopyFailed, "string");
    assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
    const floatSrc = require("node:fs").readFileSync(path.join(root, "src/ui/desktop-float-window.ts"), "utf8");
    assert.ok(floatSrc.includes('tr("floatCopied")'));
    assert.ok(floatSrc.includes('tr("floatCopyFailed")'));
    assert.equal(/notifyToast\("(?:已复制|复制失败)/.test(floatSrc), false);
    const lexSrc = require("node:fs").readFileSync(path.join(root, "src/ui/lexicon-view.ts"), "utf8");
    assert.ok(lexSrc.includes('this.tr("lexiconConfirmFailed",'));
    assert.equal(/this\.notify\(result\.message \|\| "写入未完成"/.test(lexSrc), false);
});
