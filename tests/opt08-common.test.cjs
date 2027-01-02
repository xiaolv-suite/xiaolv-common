// OPT-08 小驴常用稳定版回归（doc#161 v3 · Wave 1a）
// 1) 配置期加密本：选库标灰 / 文档命中不可选 / 一键建库跳过加密本 / applyConfig 提示
// 2) AI preflight 单装懒挂载路由；设置页通道徽标序列化为只读三态
// 3) Dock 拖拽统一走 buildBlockRef / buildEmbedBlock（锚文本转义、非法块降级）
// 4) 灾备/模板包错误透传真实原因；剪贴板日期与本地日期一致
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");

function loadModules() {
    const outfile = path.join(__dirname, ".build", "opt08-common.cjs");
    fs.mkdirSync(path.dirname(outfile), {recursive: true});
    esbuild.buildSync({
        stdin: {
            contents: [
                'import * as settingsDialog from "../src/ui/settings-dialog";',
                'import * as settingsHelper from "../src/service/settings-helper";',
                'import * as dataBackup from "../src/service/data-backup";',
                'import * as dockView from "../src/ui/dock-view";',
                'import * as ai from "../src/service/ai";',
                'import * as dateUtils from "../src/model/date-utils";',
                "export { settingsDialog, settingsHelper, dataBackup, dockView, ai, dateUtils };",
            ].join("\n"),
            resolveDir: __dirname,
            sourcefile: "opt08-common-entry.ts",
            loader: "ts",
        },
        outfile,
        bundle: true,
        format: "cjs",
        platform: "node",
        target: "node18",
        sourcemap: false,
        logLevel: "warning",
        alias: {siyuan: path.join(__dirname, "stub-siyuan.cjs")},
    });
    return require(outfile);
}

const mods = loadModules();
const t = (key, ...args) => {
    const dict = {
        encryptedNotebookOptionReason: "加密本，不可写入（%s）",
        encryptedNotebookConfigBlocked: "配置未保存：%s 是加密本。",
    };
    let value = dict[key] ?? key;
    for (const arg of args) value = value.replace("%s", arg);
    return value;
};

const ENC_NB = "20261206120000-encbk01";
const PLAIN_NB = "20261206120000-plnbk01";
const ENC_DOC = "20261206120001-encdoc1";
const PLAIN_DOC = "20261206120002-plndoc1";

function makeKernel({notebooks, blocks = {}, createResult = "20261206120009-newdoc"} = {}) {
    const calls = [];
    return {
        calls,
        async request(endpoint, payload = {}) {
            calls.push({endpoint, payload});
            if (endpoint === "lsNotebooks") return {notebooks};
            if (endpoint === "getBlockInfo") {
                const box = blocks[payload.id];
                return box ? {box} : {};
            }
            if (endpoint === "listDocsByPath") return {files: [{id: `${payload.notebook}-doc1`, name: "doc"}]};
            if (endpoint === "createDocWithMd") return createResult;
            return {};
        },
    };
}

function makePlugin(kernel, overrides = {}) {
    const notices = [];
    const plugin = {
        kernelClient: kernel,
        config: null,
        state: {ai: {enabled: false, shareContent: false, customTransforms: []}},
        notify: (kind, message) => notices.push({kind, message}),
        i18nFn: () => t,
        persistSidecar: () => true,
        notifyExternalDataChange: () => undefined,
        invalidatePreviewCache: () => undefined,
        applyPinyinAdapter: () => undefined,
        library: {
            listNotebooks: async () => ({ok: true, data: notebooksPlain()}),
            createLibraryDoc: async () => ({ok: true, data: {docId: PLAIN_DOC}}),
            ensureIndex: async () => ({truncated: false, entries: []}),
            getStoredItemKramdown: async () => ({ok: true, data: ""}),
            setConfig: () => undefined,
            reindex: async () => ({truncated: false, entries: []}),
        },
        ...overrides,
    };
    plugin.notices = notices;
    return plugin;
}

function notebooksPlain() {
    return [
        {id: ENC_NB, name: "加密演示本"},
        {id: PLAIN_NB, name: "普通本"},
    ];
}

test("OPT08-ENC-01 选库下拉：加密本 disabled + 中文原因，普通本保持可选", () => {
    const options = mods.settingsDialog.decorateNotebookOptions(
        notebooksPlain(),
        [{id: ENC_NB, name: "加密演示本"}],
        t,
    );
    assert.equal(options.length, 2);
    assert.equal(options[0].encrypted, true);
    assert.equal(options[0].disabled, true);
    assert.match(options[0].label, /加密演示本 · 加密本，不可写入/);
    assert.equal(options[1].encrypted, false);
    assert.equal(options[1].disabled, false);
    assert.equal(options[1].label, "普通本");
});

test("OPT08-ENC-02 文档选择：命中加密本 box 给出原因，普通本仍可选", () => {
    const encrypted = [{id: ENC_NB, name: "加密演示本"}];
    assert.match(mods.settingsDialog.encryptedDocPickReason(ENC_NB, encrypted, t), /加密本/);
    assert.equal(mods.settingsDialog.encryptedDocPickReason(PLAIN_NB, encrypted, t), "");
    assert.equal(mods.settingsDialog.encryptedDocPickReason(undefined, encrypted, t), "");
});

test("OPT08-ENC-03 listEncryptedNotebooks：3.9 只返回加密本，3.8 无标记返回空", async () => {
    const kernel39 = makeKernel({notebooks: [
        {id: ENC_NB, name: "加密演示本", encrypted: true, state: "Locked"},
        {id: PLAIN_NB, name: "普通本"},
        {id: "20261206120000-encbk02", name: "已解锁加密本", unlocked: true},
    ]});
    const helper = new mods.settingsHelper.SettingsHelper(makePlugin(kernel39));
    const encrypted = await helper.listEncryptedNotebooks();
    assert.deepEqual(encrypted.map((nb) => nb.id), [ENC_NB, "20261206120000-encbk02"]);

    const kernel38 = makeKernel({notebooks: [{id: PLAIN_NB, name: "普通本"}]});
    const helper38 = new mods.settingsHelper.SettingsHelper(makePlugin(kernel38));
    assert.deepEqual(await helper38.listEncryptedNotebooks(), []);
});

test("OPT08-ENC-04 applyConfig 命中加密本给出提示（不静默成功）", async () => {
    const kernel = makeKernel({notebooks: [{id: ENC_NB, name: "加密演示本", encrypted: true}, {id: PLAIN_NB, name: "普通本"}]});
    const plugin = makePlugin(kernel);
    const helper = new mods.settingsHelper.SettingsHelper(plugin);
    plugin.library.listNotebooks = async () => ({ok: true, data: [{id: ENC_NB, name: "加密演示本"}]});
    plugin.library.createLibraryDoc = async () => ({ok: true, data: {docId: ENC_DOC}});

    const blocked = await helper.warnIfConfigEncrypted({configVersion: 2, mode: "notebook", notebookIds: [ENC_NB], containerDocIds: []});
    assert.equal(blocked, true);
    assert.ok(plugin.notices.some((n) => n.kind === "error" && /加密本/.test(n.message)));

    const ok = await helper.warnIfConfigEncrypted({configVersion: 2, mode: "notebook", notebookIds: [PLAIN_NB], containerDocIds: []});
    assert.equal(ok, false);
});

test("OPT08-ENC-05 一键建库跳过加密本，只往普通本写", async () => {
    const kernel = makeKernel({
        notebooks: [
            {id: ENC_NB, name: "加密演示本", encrypted: true},
            {id: PLAIN_NB, name: "普通本"},
        ],
    });
    const plugin = makePlugin(kernel);
    const service = new mods.dataBackup.DataBackupService(plugin);
    // 用真实 library 形状：listNotebooks → 加密本在前
    plugin.library.listNotebooks = async () => ({ok: true, data: [
        {id: ENC_NB, name: "加密演示本"},
        {id: PLAIN_NB, name: "普通本"},
    ]});
    plugin.library.ensureIndex = async () => ({truncated: false, entries: []});
    const result = await service.createStarterPackDedicatedDoc({id: "pack-1", name: "示例包", itemCount: 3});
    assert.equal(result.ok, true);
    const createCall = kernel.calls.find((c) => c.endpoint === "createDocWithMd");
    assert.ok(createCall, "应当创建文档");
    assert.equal(createCall.payload.notebook, PLAIN_NB, "必须跳过加密本");
});

test("OPT08-ENC-06 只有加密本时一键建库失败并透传原因", async () => {
    const kernel = makeKernel({notebooks: [{id: ENC_NB, name: "加密演示本", encrypted: true}]});
    const plugin = makePlugin(kernel);
    plugin.library.listNotebooks = async () => ({ok: true, data: [{id: ENC_NB, name: "加密演示本"}]});
    const service = new mods.dataBackup.DataBackupService(plugin);
    const result = await service.createStarterPackDedicatedDoc({id: "pack-1", name: "示例包", itemCount: 1});
    assert.equal(result.ok, false);
    assert.match(result.message || "", /加密本不可写入/);
    assert.equal(kernel.calls.some((c) => c.endpoint === "createDocWithMd"), false);
});

test("OPT08-AI-01 preflight：单装无路由时先懒挂载再探测本地 Ollama", async () => {
    const transport = {request: async () => []};
    const assistant = new mods.ai.AiAssistant(transport, {enabled: true, shareContent: false});
    let mounted = 0;
    const result = await assistant.preflight(async () => {
        mounted += 1;
        return {chat: async () => ({ok: true, content: "x"}), probeTier3: async () => ({ok: true})};
    });
    assert.equal(mounted, 1, "preflight 必须调用一次懒挂载");
    assert.deepEqual(result, {ok: true});
});

test("OPT08-AI-02 preflight：路由已挂载时不重复挂载", async () => {
    const transport = {request: async () => []};
    const assistant = new mods.ai.AiAssistant(transport, {enabled: true, shareContent: false});
    globalThis.window = globalThis.window || {};
    globalThis.window.__LV_AI_ROUTER__ = {chat: async () => ({ok: true, content: "x"}), probeTier3: async () => ({ok: true})};
    try {
        let mounted = 0;
        const result = await assistant.preflight(async () => {
            mounted += 1;
            return null;
        });
        assert.deepEqual(result, {ok: true});
        assert.equal(mounted, 0);
    } finally {
        delete globalThis.window.__LV_AI_ROUTER__;
    }
});

test("OPT08-AI-04 独立 Ollama preflight：真实路由懒挂载 + 11434 探测通过", async () => {
    const http = require("node:http");
    const server = http.createServer((req, res) => {
        if ((req.url || "").startsWith("/api/tags")) {
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify({models: [{name: "qwen2.5:7b", size: 1}]}));
            return;
        }
        res.statusCode = 404;
        res.end("{}");
    });
    await new Promise((resolve) => server.listen(11434, "127.0.0.1", resolve));
    const prevWindow = globalThis.window;
    globalThis.window = globalThis;
    globalThis.siyuan = {config: {}};
    try {
        delete globalThis.window.__LV_AI_ROUTER__;
        delete globalThis.window.getSharedAiRouter;
        const assistant = new mods.ai.AiAssistant({request: async () => []}, {enabled: true, shareContent: false});
        const result = await assistant.preflight();
        assert.deepEqual(result, {ok: true}, "单装 + 本机 Ollama 可用时 preflight 必须绿");
        assert.equal(typeof globalThis.window.__LV_AI_ROUTER__?.chat, "function", "preflight 应触发 lv-ai-router 懒挂载");
    } finally {
        await new Promise((resolve) => server.close(resolve));
        globalThis.window = prevWindow;
        delete globalThis.siyuan;
        if (globalThis.window) {
            delete globalThis.window.__LV_AI_ROUTER__;
            delete globalThis.window.getSharedAiRouter;
            delete globalThis.window.__LV_AI_ROUTER_PROTOCOL_CONFLICT__;
        }
    }
});

test("OPT08-AI-03 设置页通道徽标：无路由=仅共享 Key，有路由=生态共享路由", () => {
    globalThis.window = globalThis.window || {};
    delete globalThis.window.__LV_AI_ROUTER__;
    delete globalThis.window.getSharedAiRouter;
    const noRouter = mods.ai.describeCommonAiChannelBadge();
    assert.equal(noRouter.key, "shared-key");
    assert.match(noRouter.detail, /首.*挂载|自动尝试挂载/);

    globalThis.window.__LV_AI_ROUTER__ = {chat: () => ({ok: true, content: ""})};
    try {
        const withRouter = mods.ai.describeCommonAiChannelBadge();
        assert.equal(withRouter.key, "shared-router");
        assert.match(withRouter.detail, /思源内置 AI/);
    } finally {
        delete globalThis.window.__LV_AI_ROUTER__;
    }
});

test("OPT08-DOCK-01 拖拽载荷统一走 buildBlockRef：单引号/反斜杠转义", () => {
    const entry = {title: "it's a \\ test", blockId: PLAIN_DOC};
    const ref = mods.dockView.buildDockDragPayload(entry, {altKey: true});
    assert.equal(ref.kind, "ref");
    assert.equal(ref.markdown, "((20261206120002-plndoc1 'it\\'s a \\\\ test'))");
    const embed = mods.dockView.buildDockDragPayload(entry, {shiftKey: true});
    assert.equal(embed.kind, "embed");
    assert.equal(embed.markdown, "{{select * from blocks where id='20261206120002-plndoc1'}}");
});

test("OPT08-DOCK-02 非法块 ID 不再写出坏语法，降级为放弃拖拽", () => {
    const ref = mods.dockView.buildDockDragPayload({title: "x", blockId: "not-a-block"}, {altKey: true});
    assert.equal(ref.kind, "none");
    assert.equal(ref.markdown, "");
    const plain = mods.dockView.buildDockDragPayload({title: "x", blockId: PLAIN_DOC}, {}, "");
    assert.equal(plain.kind, "none");
    assert.match(plain.notice, /完整正文/);
    const body = mods.dockView.buildDockDragPayload({title: "x", blockId: PLAIN_DOC}, {}, "正文");
    assert.equal(body.kind, "body");
    assert.equal(body.markdown, "正文");
});

test("OPT08-DATE-01 凌晨 0–8 点按本地日期计算，不依赖宿主时区", () => {
    // 本地 2026-12-13 00:30：无论宿主 TZ 为何，formatLocalDate 都必须读本地字段。
    const earlyMorning = new Date(2026, 11, 13, 0, 30, 0);
    const pad = (n) => String(n).padStart(2, "0");
    const expected = `${earlyMorning.getFullYear()}-${pad(earlyMorning.getMonth() + 1)}-${pad(earlyMorning.getDate())}`;
    assert.equal(mods.dateUtils.formatLocalDate(earlyMorning), expected);

    // 关键回归（与宿主 TZ 无关）：注入「本地 12-13 00:30 / UTC 仍是 12-12」的日期对象。
    // 若实现退回 toISOString().slice(0,10)，这里在任何时区都会得到 2026-12-12。
    class FixedLocalMorning extends Date {
        getFullYear() { return 2026; }
        getMonth() { return 11; }
        getDate() { return 13; }
        toISOString() { return "2026-12-12T16:30:00.000Z"; }
    }
    assert.equal(mods.dateUtils.formatLocalDate(new FixedLocalMorning()), "2026-12-13");
});

test("OPT08-SOURCE-01 dialog.ts 不再直接使用 UTC 日期做日报", () => {
    const dialogSource = fs.readFileSync(path.join(__dirname, "..", "src", "ui", "dialog.ts"), "utf8");
    assert.equal(/toISOString\(\)\.slice\(0, 10\)/.test(dialogSource), false);
    assert.match(dialogSource, /formatLocalDate\(\)/);
});

test("OPT08-SOURCE-02 命令快捷键不与 ⌥⇧B 冲突，README 同步", () => {
    const commandsSource = fs.readFileSync(path.join(__dirname, "..", "src", "service", "commands-setup.ts"), "utf8");
    assert.equal(/hotkey:\s*"⌥⇧B"/.test(commandsSource), false);
    assert.equal(/hotkey:\s*"⌥⇧S"/.test(commandsSource), false, "默认热键不得继续占用 ⌥⇧S");
    assert.match(commandsSource, /hotkey:\s*DEFAULT_COMMAND_HOTKEYS\.captureBlock/);
    const hotkeyModel = fs.readFileSync(path.join(__dirname, "..", "src", "model", "command-hotkeys.ts"), "utf8");
    assert.match(hotkeyModel, /captureBlock:\s*"⌥⇧⌘S"/, "captureBlock 默认热键迁移为 ⌥⇧⌘S 避让 Slashtype");
    const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8");
    assert.match(readme, /保存当前块为条目.*Alt \+ Shift \+ Ctrl \+ S/);
});
