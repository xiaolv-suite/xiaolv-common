// WO-07b 定向回归（小驴常用）：
// 1) 词库 AI 不再旁路 lvAi.chat，统一走 requestCommonAiCompletion / 共享路由；
// 2) 3.9 加密本写入口 fail-closed（gate 纯函数 + 本仓薄适配 + library / 词库 / 快编）；
// 3) dialog.ts 复制格式菜单不再硬编码 z-index: 99999。
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");

function loadEncryptedModules() {
    const outfile = path.join(__dirname, ".build", "wo07b-encrypted-notebook.cjs");
    fs.mkdirSync(path.dirname(outfile), {recursive: true});
    esbuild.buildSync({
        stdin: {
            contents: [
                'import * as adapter from "../src/service/encrypted-notebook";',
                'import * as kit from "../src/libs/lv-encrypted-notebook";',
                'import * as backup from "../src/service/data-backup";',
                "export { adapter, kit, backup };",
            ].join("\n"),
            resolveDir: __dirname,
            sourcefile: "wo07b-encrypted-entry.ts",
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

const {adapter, kit, backup} = loadEncryptedModules();
const bundle = require("./.build/entry.cjs");

const ENC_NB = "20261206120000-encbk01";
const PLAIN_NB = "20261206120000-plnbk01";
const ENC_DOC = "20261206120001-encdoc1";
const PLAIN_DOC = "20261206120002-plndoc1";
const UNKNOWN_DOC = "20261206120003-unkdoc1";
const NOTEBOOKS = [
    {id: ENC_NB, name: "加密资料", encrypted: true},
    {id: PLAIN_NB, name: "普通资料"},
];
const BLOCKS = {[ENC_DOC]: ENC_NB, [PLAIN_DOC]: PLAIN_NB};

function makeKernel(options = {}) {
    const calls = [];
    const blocks = options.blocks ?? BLOCKS;
    return {
        calls,
        async request(endpoint, payload = {}) {
            calls.push({endpoint, payload});
            if (endpoint === "lsNotebooks") {
                if (options.failList) throw new Error("kernel lsNotebooks unavailable");
                return {notebooks: options.notebooks ?? NOTEBOOKS};
            }
            if (endpoint === "getBlockInfo") {
                const box = blocks[payload.id];
                if (!box) throw new Error("block not found");
                return {box};
            }
            if (endpoint === "getChildBlocks") return [];
            if (endpoint === "batchGetBlockAttrs") return {};
            if (endpoint === "appendBlock") return [{doOperations: [{action: "insert", id: PLAIN_DOC, parentID: payload.parentID}]}];
            if (endpoint === "createDocWithMd") return PLAIN_DOC;
            if (endpoint === "getBlockAttrs") return {};
            if (endpoint === "updateBlock") return null;
            if (endpoint === "setBlockAttrs") return null;
            if (endpoint === "deleteBlock") return null;
            throw new Error(`unexpected endpoint ${endpoint}`);
        },
    };
}

function endpoints(kernel) {
    return kernel.calls.map((call) => call.endpoint);
}

function installAiEnv(routerFactory) {
    const prevWin = global.window;
    const prevDoc = global.document;
    const prevLs = global.localStorage;
    const map = new Map();
    const ls = {
        getItem: (k) => map.get(k) ?? null,
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k),
    };
    const doc = {
        createElement: () => ({style: {}, appendChild: () => {}}),
        addEventListener: () => {},
        removeEventListener: () => {},
    };
    global.document = doc;
    global.localStorage = ls;
    global.window = {
        document: doc,
        localStorage: ls,
        setTimeout,
        clearTimeout,
        dispatchEvent: () => true,
        ...(routerFactory ? {getSharedAiRouter: routerFactory} : {}),
    };
    return {
        restore: () => {
            global.window = prevWin;
            global.document = prevDoc;
            global.localStorage = prevLs;
        },
    };
}

/* ---------- 加密本 gate / 薄适配 ---------- */

test("WO07B-ENC-01: 加密本判定覆盖 encrypted / unlocked / state 三种 3.9 标记", () => {
    assert.equal(kit.isEncryptedNotebook({id: "a", encrypted: true}), true);
    assert.equal(kit.isEncryptedNotebook({id: "a", unlocked: true}), true);
    for (const state of ["Locked", "Unlocked", "Unlocking", "Locking"]) {
        assert.equal(kit.isEncryptedNotebook({id: "a", state}), true, `state=${state} 必须视为加密本`);
    }
    assert.equal(kit.isEncryptedNotebook({id: "a", encrypted: false, state: "Opened"}), false);
    assert.equal(kit.isEncryptedNotebook(null), false);
});

test("WO07B-ENC-02: gate 命中加密本时返回命中 ID，普通本放行（正/负成对）", async () => {
    const gate = kit.createEncryptedNotebookGate({
        listNotebooks: async () => NOTEBOOKS,
        blockNotebooks: async (ids) => new Map(ids.map((id) => [id, BLOCKS[id]]).filter(([, box]) => Boolean(box))),
        ttlMs: 0,
    });
    const blocked = await gate.checkNotebooks([ENC_NB]);
    assert.equal(blocked.ok, false);
    assert.deepEqual(blocked.notebookIDs, [ENC_NB]);
    assert.deepEqual(blocked.names, ["加密资料"]);

    const plain = await gate.checkNotebooks([PLAIN_NB]);
    assert.equal(plain.ok, true);
    assert.deepEqual(plain.notebookIDs, []);

    const blocks = await gate.checkBlocks([ENC_DOC, PLAIN_DOC]);
    assert.equal(blocks.ok, false);
    assert.deepEqual(blocks.blockedBlockIDs, [ENC_DOC]);
});

test("WO07B-ENC-03: 本仓薄适配对加密本与未确认块 fail-closed，对普通本放行", async () => {
    const kernel = makeKernel();
    await assert.rejects(
        () => adapter.assertNotebookWritable(kernel, ENC_NB, "新建库文档"),
        (err) => err.name === "EncryptedNotebookError" && /加密笔记本/.test(err.message),
    );
    await assert.rejects(
        () => adapter.assertBlockWritable(kernel, ENC_DOC, "写入条目"),
        (err) => err.name === "EncryptedNotebookError" && /加密笔记本/.test(err.message),
    );
    // 2026.12.43 共享底座强化：工作区存在加密本时，尚未写入 blocks 索引/查不到归属的块 fail-closed 等待重试。
    await assert.rejects(
        () => adapter.assertBlockWritable(kernel, UNKNOWN_DOC, "写入条目"),
        (err) => err.name === "EncryptedNotebookError" && /加密笔记本|尚未完成索引|无法确认/.test(err.message),
    );
    await assert.doesNotReject(() => adapter.assertNotebookWritable(kernel, PLAIN_NB, "写入条目"));
});

test("WO07B-ENC-04: 读取笔记本清单失败时保持旧行为放行（fail-open，不缓存坏结果）", async () => {
    const kernel = makeKernel({failList: true});
    await assert.doesNotReject(() => adapter.assertBlockWritable(kernel, ENC_DOC, "写入条目"));
});

test("WO07B-ENC-05: LibraryService 写入加密本被拦且不再发写请求；普通本照常成功", async () => {
    const encryptedKernel = makeKernel();
    const encryptedLibrary = new bundle.library.LibraryService(encryptedKernel);
    assert.equal(await encryptedLibrary.appendToDoc("正文", ENC_DOC), false);
    assert.equal(endpoints(encryptedKernel).includes("appendBlock"), false, "加密本绝不能落到 appendBlock");

    const createReceipt = await encryptedLibrary.createLibraryDoc(ENC_NB, "新文档");
    assert.equal(createReceipt.ok, false);
    assert.match(createReceipt.message, /加密笔记本/);
    assert.equal(endpoints(encryptedKernel).includes("createDocWithMd"), false);

    const plainKernel = makeKernel();
    const plainLibrary = new bundle.library.LibraryService(plainKernel);
    assert.equal(await plainLibrary.appendToDoc("正文", PLAIN_DOC), true);
    assert.equal(endpoints(plainKernel).filter((endpoint) => endpoint === "appendBlock").length, 1);
});

test("WO07B-ENC-06: 全域快编更新加密本块返回失败且不触碰 updateBlock", async () => {
    const encryptedKernel = makeKernel();
    const blocked = await bundle.omniSearch.updateDocBlock(encryptedKernel, ENC_DOC, "新内容");
    assert.equal(blocked.success, false);
    assert.match(blocked.error, /加密笔记本/);
    assert.equal(endpoints(encryptedKernel).includes("updateBlock"), false);

    const plainKernel = makeKernel();
    const updated = await bundle.omniSearch.updateDocBlock(plainKernel, PLAIN_DOC, "新内容");
    assert.equal(updated.success, true);
    assert.equal(endpoints(plainKernel).includes("updateBlock"), true);
});

test("WO07B-ENC-07: 新建个人词库文档时生态本为加密本 → 明确失败且不创建文档", async () => {
    const kernel = makeKernel({notebooks: [{id: ENC_NB, name: "🐴 小驴生态", encrypted: true}]});
    let createDocCalls = 0;
    const library = {
        getDocPath: async () => "",
        listNotebooks: async () => ({ok: true, data: [{id: ENC_NB, name: "🐴 小驴生态"}]}),
        listNotebookDocs: async () => ({ok: true, data: []}),
        createLibraryDoc: async () => { createDocCalls += 1; return {ok: true, data: {docId: PLAIN_DOC}}; },
        createIndependentLibrary: async () => ({ok: false, message: "must not create"}),
        appendToDoc: async () => true,
    };
    const bridge = new bundle.lexiconBridge.LexiconBridge({
        kernel,
        library,
        getDocId: () => "",
        setDocId: () => {},
        persist: () => {},
    });
    const result = await bridge.createDefaultDoc();
    assert.equal(result.ok, false);
    assert.match(result.message, /加密笔记本/);
    assert.equal(createDocCalls, 0, "加密生态本不得创建个人词库文档");
});

test("WO07B-ENC-08: 词库写入器在加密本上拒绝追加且不发 appendBlock", async () => {
    const kernel = makeKernel();
    const writer = bundle.lexiconWriter.createLexiconWriter({kernel, boundDocId: ENC_DOC});
    const preview = await writer.previewAdd([
        {kind: "term", title: "复盘", shortcode: "fp", body: "结构化回顾", category: "词库/词条/方法"},
    ]);
    assert.equal(preview.ok, true, "预览阶段仍可只读生成计划");
    const result = await writer.append(preview.plan);
    assert.equal(result.ok, false);
    assert.match(result.conflicts[0].reason, /加密笔记本/);
    assert.equal(endpoints(kernel).includes("appendBlock"), false);
});

test("WO07B-ENC-09: 词库元信息改写同样在加密本上拒绝且不触碰 updateBlock", async () => {
    const kernel = makeKernel();
    const writer = bundle.lexiconWriter.createLexiconWriter({kernel, boundDocId: ENC_DOC});
    const preview = await writer.previewMeta([]);
    assert.ok(preview.plan, "空补丁也应生成可执行计划");
    const result = await writer.updateMeta(preview.plan);
    assert.equal(result.ok, false);
    assert.match(result.conflicts[0].reason, /加密笔记本/);
    assert.equal(endpoints(kernel).includes("updateBlock"), false);
});

test("WO07B-ENC-10: 常用资产专属文档创建前先过加密本准入", async () => {
    const kernel = makeKernel({notebooks: [{id: ENC_NB, name: "🐴 小驴生态", encrypted: true}]});
    const library = {
        listNotebooks: async () => ({ok: true, data: [{id: ENC_NB, name: "🐴 小驴生态"}]}),
        ensureIndex: async () => ({entries: [], items: new Map(), truncated: false, stopped: false, docsScanned: 0, errors: [], builtAt: 0}),
        notifyExternalDataChange: () => {},
    };
    const service = new backup.DataBackupService({library, kernelClient: kernel, config: null});
    const result = await service.createStarterPackDedicatedDoc({name: "测试包", category: "通用", itemCount: 0, markdown: ""});
    // OPT-08：失败原因必须透传（此前统一吞成 {ok:false,count:0}，用户只能看到「请稍后重试」）
    assert.equal(result.ok, false);
    assert.equal(result.count, 0);
    assert.match(result.message ?? "", /加密本不可写入/);
    assert.equal(endpoints(kernel).includes("createDocWithMd"), false, "加密本不得创建常用资产文档");
});

test("WO07B-ENC-11: data-backup 源码把加密本准入放在 createDocWithMd 之前", () => {
    const source = fs.readFileSync(path.resolve(__dirname, "../src/service/data-backup.ts"), "utf-8");
    const gate = source.indexOf("assertNotebookWritable(kernelClient, targetNotebookId");
    const write = source.indexOf('"createDocWithMd"');
    assert.ok(gate >= 0, "data-backup 必须调用统一加密本准入");
    assert.ok(write > gate, "createDocWithMd 必须先被加密本准入拦住");
});

/* ---------- 词库 AI 统一路由 ---------- */

test("WO07B-AI-01: 词库 AI 走共享路由（思源通道 / 不启用公网免费池）", async (t) => {
    const calls = [];
    const env = installAiEnv(() => ({
        chat: async (payload) => {
            calls.push(payload);
            return {
                ok: true,
                content: JSON.stringify([{
                    text: "复盘", kind: "term", shortcode: "fp", aliases: ["回顾"],
                    category: "方法", tags: ["术语"], confidence: 0.9, reason: "来自正文", body: "结构化回顾",
                }]),
            };
        },
        getConfig: () => ({}),
    }));
    bundle.lvNoticeKit.setLvEcosystemToggles({aiSiyuanOnly: true});
    t.after(() => {
        bundle.lvNoticeKit.setLvEcosystemToggles({aiSiyuanOnly: false});
        env.restore();
    });

    const service = bundle.lexiconBridge.createLexiconAiService({enabled: true, shareContent: true});
    const result = await service.suggest({scope: "note", text: "复盘方法：每周结构化回顾 13800138000"});
    assert.equal(result.candidates.length, 1);
    assert.equal(result.candidates[0].text, "复盘");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].source, "小驴常用");
    assert.equal(calls[0].allowPublicFree, false, "词库同样不擅自启用公网免费池");
    assert.equal(calls[0].taskType, "lexicon-candidates");
});

test("WO07B-AI-02: 路由只回离线草稿时词库 AI 拒绝成功（fail-closed）", async (t) => {
    const env = installAiEnv(() => ({
        chat: async () => ({ok: false, isFallback: true, content: "离线规则草稿", provider: "rule_fallback"}),
        getConfig: () => ({}),
    }));
    bundle.lvNoticeKit.setLvEcosystemToggles({aiSiyuanOnly: true});
    t.after(() => {
        bundle.lvNoticeKit.setLvEcosystemToggles({aiSiyuanOnly: false});
        env.restore();
    });

    const service = bundle.lexiconBridge.createLexiconAiService({enabled: true, shareContent: true});
    await assert.rejects(
        () => service.suggest({scope: "note", text: "复盘方法"}),
        (err) => err.name === "LexiconAiError" && err.reason === "transport",
    );
});

test("WO07B-AI-03: 单装无路由时可懒挂载共享路由；loader 失败返回 null 不阻塞", async (t) => {
    const env = installAiEnv(undefined);
    t.after(() => env.restore());

    const failed = await bundle.ai.ensureCommonSharedAiRouter(async () => {
        throw new Error("chunk missing");
    });
    assert.equal(failed, null, "动态 chunk 加载失败必须安全降级");

    const fakeRouter = {chat: async () => ({ok: true, content: "ok"}), describeRoute: () => ({})};
    let loads = 0;
    const mounted = await bundle.ai.ensureCommonSharedAiRouter(async () => {
        loads += 1;
        return {
            getSharedAiRouter: () => {
                global.window.getSharedAiRouter = () => fakeRouter;
                return fakeRouter;
            },
        };
    });
    assert.equal(loads, 1);
    assert.equal(mounted, fakeRouter);
    assert.equal(bundle.ai.getSharedAiRouterBridge(), fakeRouter);
});

test("WO07B-AI-04: 词库桥接源码不再直调 lvAi.chat，统一走 requestCommonAiCompletion", () => {
    const source = fs.readFileSync(path.resolve(__dirname, "../src/service/lexicon-bridge.ts"), "utf-8");
    assert.doesNotMatch(source, /lvAi\.chat\s*\(/, "词库 AI 不得再旁路直调 lvAi.chat");
    assert.match(source, /requestCommonAiCompletion/);
    assert.match(source, /assertCommonAiDestinationAllowed/);
});

/* ---------- z-index 收口 ---------- */

test("WO07B-ZIDX-01: 复制格式菜单跟随宿主 zIndex 栈，源码不再出现 99999", () => {
    const dialogSource = fs.readFileSync(path.resolve(__dirname, "../src/ui/dialog.ts"), "utf-8");
    assert.doesNotMatch(dialogSource, /99999/, "dialog.ts 不得再硬编码 99999");
    assert.match(
        dialogSource,
        /menu\.style\.zIndex\s*=\s*String\(resolveMiniPreviewZIndex\(\(window as any\)\.siyuan\?\.zIndex\)\)/,
        "showCopyFormatMenu 必须调用 resolveMiniPreviewZIndex(window.siyuan?.zIndex)",
    );
    assert.equal(bundle.miniMode.resolveMiniPreviewZIndex(1200), 1210);
    assert.equal(bundle.miniMode.resolveMiniPreviewZIndex(undefined), 1000);
});
