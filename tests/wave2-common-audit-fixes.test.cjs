"use strict";
// topic#116 wave2 · 小驴常用审计修复回归（M-05/M-06/M-18/M-20/M-32/M-34）
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const bundle = require("./.build/entry.cjs");

const ROOT = path.resolve(__dirname, "..");

function makeBackupPlugin(overrides = {}) {
    const state = overrides.state || bundle.storage.normalizeState(null);
    const calls = {saveConfig: [], saveStateNow: [], flush: 0};
    const plugin = {
        config: overrides.config === undefined
            ? {configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: ["20240101120001-hijklmn"], createdDocIds: [], configuredAt: 1}
            : overrides.config,
        state,
        library: {
            setConfig: () => {},
            invalidateIndex: () => {},
            ensureIndex: async () => ({truncated: false, stopped: false, errors: [], entries: [], items: new Map()}),
            getStoredItemKramdown: async () => ({ok: true, data: "正文"}),
            ...(overrides.library || {}),
        },
        storageManager: {
            saveConfig: async (cfg) => { calls.saveConfig.push(cfg); return overrides.saveConfigOk === false ? false : true; },
            saveStateNow: async (next) => { calls.saveStateNow.push(next); return overrides.saveStateOk === false ? false : true; },
            flush: async () => { calls.flush += 1; },
            ...(overrides.storageManager || {}),
        },
        persistSidecar: () => true,
        invalidatePreviewCache: () => {},
        notifyExternalDataChange: () => {},
        ai: {updateSettings: () => {}},
        registry: {restore: () => {}},
        applyPinyinAdapter: () => {},
        _calls: calls,
        ...(overrides.plugin || {}),
    };
    return plugin;
}

test("M-05: replacePluginStateInPlace 保留对象引用并删除远端已删可选键", () => {
    const target = bundle.storage.normalizeState({
        favorites: ["xlc-old"],
        lexiconDocId: "20240101120001-lexdoc1",
        variablePresets: {"xlc-old": {"默认": {"a": "1"}}},
        lexiconExportBaseline: {exportedAt: "x", fingerprints: {}},
    });
    const ref = target;
    const next = bundle.storage.normalizeState({favorites: ["xlc-new"]});
    assert.equal(typeof bundle.storage.replacePluginStateInPlace, "function", "应导出 replacePluginStateInPlace");
    bundle.storage.replacePluginStateInPlace(target, next);
    assert.equal(target, ref, "对象引用必须保持不变");
    assert.deepEqual(target.favorites, ["xlc-new"]);
    assert.equal("lexiconDocId" in target, false, "远端已删的可选键必须删除");
    assert.deepEqual(target.variablePresets, {}, "远端已清空的变量预设必须重置为空对象");
    assert.equal("lexiconExportBaseline" in target, false);
});

test("M-05: restoreData 写回同一 state 对象，恢复后服务层仍写入同一快照；未来版本拒绝降级", async () => {
    const {DataBackupService} = bundle.dataBackup;
    const state = bundle.storage.normalizeState(null);
    const plugin = makeBackupPlugin({state});
    const svc = new DataBackupService(plugin);
    const ok = await svc.restoreData({
        config: {configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: ["20240101120002-newdoc1"]},
        state: {schemaVersion: 2, favorites: ["xlc-restored"]},
    });
    assert.equal(ok, true);
    assert.equal(plugin.state, state, "restoreData 不得替换 plugin.state 对象引用");
    assert.deepEqual(state.favorites, ["xlc-restored"]);

    // 模拟 XiaolvCommonService 在 bootServices 捕获的旧引用：恢复后写入仍落在 plugin.state
    const serviceHeld = state;
    serviceHeld.favorites.push("xlc-after-restore");
    assert.ok(plugin.state.favorites.includes("xlc-after-restore"), "服务层持有引用恢复后必须仍有效");

    // 未来版本 state 必须拒绝且零副作用
    const before = JSON.stringify(plugin.state);
    const savesBefore = plugin._calls.saveStateNow.length;
    const rejected = await svc.restoreData({state: {schemaVersion: 999, favorites: ["xlc-future"]}});
    assert.equal(rejected, false, "未来版本 state 必须拒绝恢复");
    assert.equal(JSON.stringify(plugin.state), before, "拒绝时不得改写当前 state");
    assert.equal(plugin._calls.saveStateNow.length, savesBefore, "拒绝时不得写盘");
});

test("M-05: restoreData 落盘失败时回滚内存 config/state 并补写回原值", async () => {
    const {DataBackupService} = bundle.dataBackup;
    const prevConfig = {configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: ["20240101120001-olddoc1"], createdDocIds: [], configuredAt: 1};
    const state = bundle.storage.normalizeState({favorites: ["xlc-local"]});
    const plugin = makeBackupPlugin({state, config: prevConfig});
    let stateCalls = 0;
    plugin.storageManager.saveStateNow = async (next) => {
        stateCalls += 1;
        plugin._calls.saveStateNow.push(next);
        return stateCalls === 1 ? false : true; // 首次新 state 写盘失败，回滚写回成功
    };
    const svc = new DataBackupService(plugin);
    const ok = await svc.restoreData({
        config: {configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: ["20240101120002-newdoc1"], createdDocIds: [], configuredAt: 2},
        state: {schemaVersion: 2, favorites: ["xlc-restored"]},
    });
    assert.equal(ok, false, "部分写盘失败必须返回 false");
    assert.equal(plugin.config.mode, "doc");
    assert.equal(plugin.config.containerDocIds[0], "20240101120001-olddoc1", "config 内存必须回滚到恢复前");
    assert.deepEqual(plugin.state.favorites, ["xlc-local"], "state 内存必须回滚到恢复前");
    assert.ok(plugin._calls.saveConfig.some((cfg) => cfg && cfg.containerDocIds?.[0] === "20240101120001-olddoc1"), "config 磁盘必须尽力补写原值");
});

test("M-05 复核修复：当前 config 为 corrupt/futureVersion 只读保护时，有效备份可恢复并解锁；保存失败且无旧配置时保持保护", async () => {
    const {StorageManager} = bundle.storageManager;
    const {DataBackupService} = bundle.dataBackup;
    const validConfig = {
        configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: ["20240101120001-hijklmn"], createdDocIds: [], configuredAt: 1,
    };
    for (const protectedRaw of [
        {configVersion: 1, mode: "doc", containerDocIds: []}, // corrupt
        {configVersion: bundle.storage.CONFIG_VERSION + 5, mode: "doc", containerDocIds: ["20240101120001-hijklmn"]}, // futureVersion
    ]) {
        const saved = [];
        const mgr = new StorageManager({
            writable: true,
            backend: {
                loadData: async (key) => key.includes("config") ? protectedRaw : null,
                saveData: async (key, data) => { saved.push({key, data}); return {code: 0}; },
            },
        });
        const loaded = await mgr.loadConfig();
        assert.equal(mgr.isConfigWritable(), false, "前置：当前 config 必须处于只读保护");
        assert.equal(loaded.futureVersion === true || loaded.corrupt === true, true);
        const plugin = makeBackupPlugin({state: bundle.storage.normalizeState(null)});
        plugin.config = null;
        plugin.storageManager = mgr;
        const ok = await new DataBackupService(plugin).restoreData({config: validConfig});
        assert.equal(ok, true, "有效备份 config 必须能覆盖未来/损坏保护并成功恢复");
        assert.equal(mgr.isConfigWritable(), true, "恢复成功后配置解锁可写");
        assert.equal(plugin.config.containerDocIds[0], "20240101120001-hijklmn");
        assert.ok(saved.some((s) => s.key.includes("config") && s.data.containerDocIds?.[0] === "20240101120001-hijklmn"), "有效备份 config 必须落盘");
    }

    // 保存失败且恢复前没有旧配置（受保护状态为空）：失败后必须恢复只读保护，不能意外解锁
    const failMgr = new StorageManager({
        writable: true,
        backend: {
            loadData: async (key) => key.includes("config") ? {configVersion: 1, mode: "doc", containerDocIds: []} : null,
            saveData: async () => ({code: -1, msg: "write failed"}),
        },
    });
    await failMgr.loadConfig();
    assert.equal(failMgr.isConfigWritable(), false);
    const failPlugin = makeBackupPlugin({state: bundle.storage.normalizeState(null)});
    failPlugin.config = null;
    failPlugin.storageManager = failMgr;
    const failed = await new DataBackupService(failPlugin).restoreData({config: validConfig});
    assert.equal(failed, false);
    assert.equal(failMgr.isConfigWritable(), false, "恢复失败且无旧配置时必须保持只读保护");
    assert.equal(failPlugin.config, null, "失败后内存 config 回到空值");
});

test("M-06: dumpData 在索引截断/条目不可读时 fail-closed，不静默缺条", async () => {
    const {DataBackupService} = bundle.dataBackup;
    const truncatedPlugin = makeBackupPlugin({
        library: {ensureIndex: async () => ({truncated: true, stopped: false, errors: [], entries: [], items: new Map()})},
    });
    await assert.rejects(() => new DataBackupService(truncatedPlugin).dumpData(), /index-incomplete|incomplete/i, "索引截断必须拒绝导出");

    const errorPlugin = makeBackupPlugin({
        library: {ensureIndex: async () => ({truncated: false, stopped: false, errors: ["doc x failed"], entries: [], items: new Map()})},
    });
    await assert.rejects(() => new DataBackupService(errorPlugin).dumpData(), /index-incomplete|incomplete/i, "索引错误必须拒绝导出");

    const item = {
        id: "xlc-item00000001", blockId: "20240101120001-blk0001", libraryDocId: "20240101120001-hijklmn",
        itemType: "text", title: "条目", alias: "", tags: [], category: "", summary: "",
        source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"}, url: "", targetBlockId: "",
        createdAt: 1, updatedAt: 1,
    };
    const badItemPlugin = makeBackupPlugin({
        library: {
            ensureIndex: async () => ({truncated: false, stopped: false, errors: [], entries: [], items: new Map([[item.id, item]])}),
            getStoredItemKramdown: async () => ({ok: false, message: "read failed"}),
        },
    });
    await assert.rejects(() => new DataBackupService(badItemPlugin).dumpData(), /item-unreadable|incomplete/i, "条目读取失败必须拒绝导出");
});

test("M-06/M-18: dumpData 默认剔除敏感桶且不修改内存 state；restoreData 保留本机敏感桶", async () => {
    const {DataBackupService} = bundle.dataBackup;
    const localState = bundle.storage.normalizeState({
        favorites: ["xlc-fav000000001"],
        clipboardHistory: [{text: "本机剪贴板私密内容", copiedAt: 100}],
        profilePresets: {"姓名": "张三", "手机号": "13800138000"},
        variableMemory: {enabled: true, values: {"客户": {value: "李四", lastAt: 1}}},
        search: {lastQuery: "普通查询"},
    });
    const plugin = makeBackupPlugin({state: localState});
    const svc = new DataBackupService(plugin);
    const data = await svc.dumpData();
    const state = data.state;
    assert.ok(state && typeof state === "object");
    assert.equal("clipboardHistory" in state, false, "联合灾备不得包含剪贴板历史");
    assert.equal("profilePresets" in state, false, "联合灾备不得包含画像预设");
    assert.equal("variableMemory" in state, false, "联合灾备不得包含变量记忆");
    assert.ok(Array.isArray(data.privacy?.omittedSensitiveBuckets) && data.privacy.omittedSensitiveBuckets.includes("clipboardHistory"), "必须携带隐私剔除清单");
    assert.equal(localState.clipboardHistory.length, 1, "导出不得修改内存 state");

    const targetState = bundle.storage.normalizeState({
        favorites: ["xlc-old0000000001"],
        clipboardHistory: [{text: "保留我", copiedAt: 200}],
        profilePresets: {"姓名": "本机"},
        variableMemory: {enabled: true, values: {"本机": {value: "值", lastAt: 2}}},
    });
    const target = makeBackupPlugin({state: targetState});
    const ok = await new DataBackupService(target).restoreData(data);
    assert.equal(ok, true);
    assert.deepEqual(target.state.clipboardHistory, [{text: "保留我", copiedAt: 200}], "恢复不含剪贴板的备份时必须保留本机剪贴板历史");
    assert.equal(target.state.profilePresets["姓名"], "本机", "未随包的画像预设不得被清空");
    assert.equal(target.state.variableMemory.values["本机"].value, "值", "未随包的变量记忆不得被清空");
});

test("M-20: LexiconBridge.refresh 失败保留 last-good 缓存；首次失败才为空", async () => {
    const {LexiconBridge} = bundle.lexiconBridge;
    const DOC = "20261206120000-doclex1";
    let fail = false;
    const children = [
        {id: "20261206120000-hd00001", type: "h", subtype: "h2", markdown: "## 工作复盘"},
        {id: "20261206120001-blk0001", type: "p", markdown: "分类: 词库/词条/工作方法 · 简码: gzfp"},
    ];
    const kernel = {
        request: async (endpoint) => {
            if (endpoint === "getChildBlocks") {
                if (fail) throw new Error("kernel transient");
                return children;
            }
            if (endpoint === "batchGetBlockAttrs") return {"20261206120000-hd00001": {updated: "1"}, "20261206120001-blk0001": {updated: "1"}};
            return null;
        },
    };
    const bridge = new LexiconBridge({
        kernel,
        library: {getDocPath: async () => "/词库"},
        getDocId: () => DOC,
        setDocId: () => {},
        persist: () => {},
    });
    await bridge.refresh();
    const beforeEntries = bridge.getEntries().map((e) => e.title);
    assert.ok(beforeEntries.includes("工作复盘"), "首次读取应得到词条");
    assert.equal(bridge.isBound(), true);
    fail = true;
    await bridge.refresh();
    assert.deepEqual(bridge.getEntries().map((e) => e.title), beforeEntries, "瞬时失败必须保留上一份缓存");
    assert.equal(bridge.isBound(), true, "保留缓存时绑定状态不得丢失");
    assert.ok(bridge.getLastError().length > 0, "失败原因仍需记录到 lastError");

    const emptyBridge = new LexiconBridge({
        kernel: {request: async () => { throw new Error("boom"); }},
        library: {getDocPath: async () => "/词库"},
        getDocId: () => DOC,
        setDocId: () => {},
        persist: () => {},
    });
    await emptyBridge.refresh();
    assert.equal(emptyBridge.isBound(), false, "从未成功读取过时保持未绑定");
    assert.equal(emptyBridge.getEntries().length, 0);
});

test("M-20: readSnapshot 对 batchGetBlockAttrs 同样按 100 块分片", async () => {
    const {createLexiconWriter} = bundle.lexiconWriter;
    const DOC = "20261206120000-doclex1";
    const ids = [];
    for (let i = 1; i <= 205; i += 1) {
        ids.push(`20261206130000-c${String(i).padStart(4, "0")}00`);
    }
    const attrs = Object.fromEntries(ids.map((id) => [id, {updated: "1"}]));
    const attrBatchSizes = [];
    const kramdown = Object.fromEntries(ids.map((id, idx) => [id, idx % 2 === 0 ? `## 词条 ${idx}` : `分类: 词库/词条/批量`]));
    const kernel = {
        request: async (endpoint, payload = {}) => {
            if (endpoint === "getChildBlocks") {
                return ids.map((id, idx) => ({id, type: idx % 2 === 0 ? "h" : "p", subtype: idx % 2 === 0 ? "h2" : undefined}));
            }
            if (endpoint === "batchGetBlockAttrs") {
                attrBatchSizes.push(payload.ids.length);
                const out = {};
                for (const id of payload.ids) out[id] = {...attrs[id]};
                return out;
            }
            if (endpoint === "getBlockKramdowns") {
                const out = {};
                for (const id of payload.ids) out[id] = kramdown[id];
                return out;
            }
            return null;
        },
    };
    const writer = createLexiconWriter({kernel, boundDocId: DOC});
    const snapshot = await writer.readSnapshot();
    assert.ok(snapshot.sections.length > 0);
    assert.ok(attrBatchSizes.length >= 3, `410 块至少应分 5 批读取 attrs，实际批次 ${attrBatchSizes.length}`);
    assert.ok(attrBatchSizes.every((n) => n <= 100), "单次 batchGetBlockAttrs 不得超过 100 块");
});

test("M-32: loadConfig 区分未来版本/损坏并只读保护，显式解锁后才允许保存", async () => {
    const {StorageManager} = bundle.storageManager;
    let saved = 0;
    const notes = [];
    const run = async (loaded) => {
        const mgr = new StorageManager({
            backend: {loadData: async () => loaded, saveData: async () => { saved += 1; return {code: 0}; }},
            onNotify: (kind, msg) => notes.push({kind, msg}),
        });
        return mgr;
    };

    const future = await run({configVersion: bundle.storage.CONFIG_VERSION + 9, mode: "doc", containerDocIds: ["20240101120001-hijklmn"]});
    const futureRes = await future.loadConfig();
    assert.equal(futureRes.futureVersion, true, "未来版本必须标记 futureVersion");
    assert.equal(futureRes.config, null);
    assert.equal(future.isConfigWritable(), false, "未来版本 config 必须只读");
    assert.equal(await future.saveConfig({configVersion: 1, mode: "doc", containerDocIds: ["20240101120001-hijklmn"]}), false);
    assert.equal(saved, 0, "只读期间禁止写盘");
    assert.ok(notes.some((n) => n.kind === "error" && /只读|未来|配置/.test(n.msg)));

    const corrupt = await run({configVersion: 1, mode: "doc", containerDocIds: []});
    const corruptRes = await corrupt.loadConfig();
    assert.equal(corruptRes.corrupt, true, "非空但不可归一化配置必须标记 corrupt");
    assert.equal(corrupt.isConfigWritable(), false);
    assert.equal(await corrupt.saveConfig({configVersion: 1, mode: "doc", containerDocIds: ["20240101120001-hijklmn"]}), false);

    const missing = await run(null);
    const missingRes = await missing.loadConfig();
    assert.equal(missingRes.ok, true);
    assert.equal(missingRes.config, null);
    assert.equal(missingRes.corrupt, undefined);
    assert.equal(missingRes.futureVersion, undefined);
    assert.equal(missing.isConfigWritable(), true, "首次缺省配置仍允许正常保存");

    corrupt.resetConfigProtection();
    assert.equal(corrupt.isConfigWritable(), true, "显式“重新配置”解锁后允许覆盖");
    assert.equal(await corrupt.saveConfig({configVersion: 1, mode: "doc", containerDocIds: ["20240101120001-hijklmn"]}), true);
    assert.equal(saved, 1);
});

test("M-32: 搜索结果超过 100 条时 truncated=true 并报告命中总数", async () => {
    const {SearchCoordinator} = bundle.searchCoordinator;
    const {PreviewCacheService} = bundle.previewCache;
    const entries = Array.from({length: 130}, (_, i) => ({
        id: `xlc-item${String(i).padStart(8, "0")}`, blockId: `20240101120001-blk${String(i).padStart(4, "0")}`,
        libraryDocId: "20240101120001-hijklmn", itemType: "text", title: `常用回复 ${i}`, alias: "", tags: [], category: "", summary: "",
        createdAt: 1, updatedAt: 1,
    }));
    const coordinator = new SearchCoordinator({
        library: {
            getIndex: () => null,
            ensureIndex: async () => ({entries, truncated: false, stopped: false, errors: []}),
        },
        omniSearch: {searchInCurrentDoc: async () => [], searchInAllNotes: async () => []},
        previewCache: new PreviewCacheService(),
        getSearchContext: () => ({favorites: new Set(), recents: new Map(), usage: new Map(), sort: "manual"}),
    });
    const res = await coordinator.search({text: "", scope: "all"});
    assert.equal(res.entries.length, 100);
    assert.equal(res.total, 130, "保留既有 total=索引条目总数语义");
    assert.equal(res.totalMatches, 130, "新增 totalMatches=命中数");
    assert.equal(res.truncated, true, "命中超过 cap 时必须置 truncated=true");

    const detailed = bundle.search.searchEntriesDetailed(entries, {text: "不存在的关键词xyz", scope: "all"}, {favorites: new Set(), recents: new Map(), usage: new Map(), sort: "manual"});
    assert.equal(detailed.totalMatches, 0);
    assert.equal(detailed.capped, false);
    assert.equal(detailed.results.length, 0);
});

test("M-32: #常用语 标签投影分页拉取 >60 条；notebook 模式文档数受 maxDocs 约束并标记 truncated", async () => {
    const {LibraryService} = bundle.library;
    const DOC = "20260101120000-docmain1";
    const makeHit = (i) => {
        const suffix = `t${String(i).padStart(6, "0")}`;
        return {id: `20260101120001-${suffix}`, rootID: "20260101120002-other01", type: "p", content: `标签条目 ${i} #常用语#`, hPath: "/标签"};
    };
    const hits = Array.from({length: 130}, (_, i) => makeHit(i + 1));
    const pages = [];
    const kernel = {
        request: async (endpoint, payload = {}) => {
            if (endpoint === "getChildBlocks") return [];
            if (endpoint === "batchGetBlockAttrs") return {};
            if (endpoint === "fullTextSearchBlock") {
                pages.push(payload.page);
                const size = payload.pageSize || 60;
                const start = (payload.page - 1) * size;
                return {blocks: hits.slice(start, start + size)};
            }
            if (endpoint === "getBlockKramdowns") {
                const out = {};
                for (const id of payload.ids || []) {
                    const idx = hits.findIndex((h) => h.id === id);
                    if (idx >= 0) out[id] = hits[idx].content;
                }
                return out;
            }
            return {};
        },
    };
    const lib = new LibraryService(kernel);
    lib.setConfig({configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: [DOC], createdDocIds: [], configuredAt: 1});
    const idx = await lib.buildIndex();
    assert.ok(pages.length >= 3, `130 条标签块应至少分页 3 次，实际 ${pages.length}`);
    assert.equal(idx.entries.filter((e) => e.origin === "tag-projection").length, 130, "第 61 条之后的标签块不得丢失");

    const docs = Array.from({length: 203}, (_, i) => `20260101${String(120000 + i)}-nb${String(i).padStart(5, "0")}`);
    const nbKernel = {
        request: async (endpoint, payload = {}) => {
            if (endpoint === "listDocsByPath") {
                return {files: docs.slice(0, 203).map((id) => ({id, name: `${id}.sy`, path: `/${id}.sy`}))};
            }
            if (endpoint === "getChildBlocks") return [];
            if (endpoint === "batchGetBlockAttrs") return {};
            if (endpoint === "fullTextSearchBlock") return {blocks: []};
            return {};
        },
    };
    const nbLib = new LibraryService(nbKernel);
    nbLib.setConfig({configVersion: 1, mode: "notebook", notebookIds: ["20260101120000"], containerDocIds: [], createdDocIds: [], configuredAt: 1});
    const nbIdx = await nbLib.buildIndex();
    assert.equal(nbIdx.docsScanned, 200, "notebook 模式单次索引最多扫描 maxDocs=200 篇文档");
    assert.equal(nbIdx.truncated, true, "超过 maxDocs 必须标记 truncated");
    assert.ok(nbIdx.errors.some((e) => /notebook truncated/.test(e)), "截断应留下可见错误标记");
});

test("M-18: 剪贴板盾补齐手机号/邮箱/口令/中文验证码，并在 8000 字截断前全文检测", () => {
    const {detectSensitiveClipboardContent} = bundle.clipboardPrivacy;
    const {ClipboardMonitor} = bundle.clipboardMonitor;
    for (const sample of [
        "13800138000",
        "联系我：13800138000",
        "邮箱：someone@example.com",
        "password: SuperSecret123",
        "密码：我的生日大礼包",
        "服务验证码 7392，5分钟内有效",
        "【某银行】验证码：884213",
    ]) {
        assert.equal(detectSensitiveClipboardContent(sample).sensitive, true, `应拦截敏感样例：${sample}`);
    }
    for (const sample of ["今天开会讨论方案", "会议室预定 202611290001", "价格 12345 元"]) {
        assert.equal(detectSensitiveClipboardContent(sample).sensitive, false, `不应误报：${sample}`);
    }

    let history = [];
    const monitor = new ClipboardMonitor({
        isEnabled: () => true,
        getHistory: () => history,
        setHistory: (h) => { history = h; },
        getLimit: () => 30,
        persistSoon: () => {},
    });
    const longPrefix = "普通文本".repeat(2100); // 8400 字，敏感信息落在 8000 字截断之后
    assert.equal(monitor.recordClipboard(`${longPrefix} 13800138000`), false, "截断之后的手机号也必须被检测拦截");
    assert.equal(history.length, 0);
    monitor.dispose();
});

test("M-34: 长查询/长标题不触发模糊匹配；剪贴板昨日按本地日历计算；persistSoon/onDataChanged卸载预算守卫存在", async () => {
    const {matchEntry} = bundle.search;
    const item = {
        id: "xlc-item00000001", blockId: "20240101120001-blk0001", libraryDocId: "20240101120001-hijklmn",
        itemType: "text", title: "客服常用回复", alias: "", tags: [], category: "", summary: "", createdAt: 1, updatedAt: 1,
    };
    const longToken = "甲".repeat(180);
    const started = Date.now();
    assert.equal(matchEntry(item, longToken), null, "超长 token 不得进入模糊匹配");
    const longTitleItem = {...item, title: "客".repeat(200)};
    assert.equal(matchEntry(longTitleItem, "客报"), null, "超长标题不得进入模糊匹配");
    assert.ok(Date.now() - started < 500, "长查询不得造成明显主线程阻塞");

    const now = new Date(2026, 11, 16, 12, 0, 0).getTime();
    const yesterdayNoon = new Date(2026, 11, 15, 12, 0, 0).getTime();
    const yesterdayFirstMs = new Date(2026, 11, 15, 0, 0, 0).getTime();
    const twoDaysAgo = new Date(2026, 11, 14, 23, 59, 59).getTime();
    assert.equal(bundle.storage.getClipboardTimeGroup(yesterdayNoon, now), "yesterday");
    assert.equal(bundle.storage.getClipboardTimeGroup(yesterdayFirstMs, now), "yesterday");
    assert.equal(bundle.storage.getClipboardTimeGroup(twoDaysAgo, now), "earlier");

    const indexSrc = fs.readFileSync(path.join(ROOT, "src", "index.ts"), "utf8");
    assert.match(indexSrc, /public persistSoon\(\): void \{\s*if \(!this\.storageManager \|\| !this\.sidecarReady\) return;/, "persistSoon 必须有 sidecar 就绪守卫");
    const method = indexSrc.slice(indexSrc.indexOf("async onDataChanged("), indexSrc.indexOf("private refreshUiAfterDataChanged"));
    assert.ok(method.indexOf("flush()") >= 0 && method.indexOf("flush()") < method.indexOf("loadConfig"), "onDataChanged 必须先 flush 本地 pending 再重载");
    assert.ok(method.includes("replacePluginStateInPlace"), "onDataChanged 必须整体替换 state 而非 Object.assign");
    assert.doesNotMatch(method, /Object\.assign\(this\.state,\s*stateRes\.state\)/, "不得继续使用 Object.assign 覆盖本地状态");
    const unload = indexSrc.slice(indexSrc.indexOf("async onunload()"));
    assert.ok(unload.includes("flushWithBudget"), "onunload 必须使用有界 flush");
});
