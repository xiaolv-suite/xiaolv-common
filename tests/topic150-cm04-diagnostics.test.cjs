"use strict";
// topic#150 CM-04：关键写入/回滚/检索失败路径接 pushDiagError，不再空 catch 静默吞错。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const bundle = require("./.build/entry.cjs");

const ROOT = path.resolve(__dirname, "..");

function installLocalStorageMock(t) {
    const prevLocalStorage = globalThis.localStorage;
    const prevWindow = globalThis.window;
    const store = new Map();
    const mock = {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => { store.set(String(key), String(value)); },
        removeItem: (key) => { store.delete(String(key)); },
        clear: () => { store.clear(); },
    };
    globalThis.localStorage = mock;
    globalThis.window = {...(prevWindow || {}), localStorage: mock};
    t.after(() => {
        globalThis.localStorage = prevLocalStorage;
        globalThis.window = prevWindow;
    });
    bundle.lvNoticeKit.clearRecentDiagErrors();
    return mock;
}

function diagMessages() {
    return bundle.lvNoticeKit.getRecentDiagErrors().map((entry) => entry.message);
}

test("CM-04 library.buildIndex：unmanaged 块 kramdown 回查失败写入诊断环，不再静默", async (t) => {
    installLocalStorageMock(t);
    const DOC = "20240101120001-hijklmn";
    const H = "20240101120000-head001";
    const P = "20240101120002-blk0001";
    const kernel = {
        request(endpoint, payload = {}) {
            switch (endpoint) {
                case "lsNotebooks": return Promise.resolve([{id: "20240101", name: "笔记"}]);
                case "getBlockInfo": return Promise.resolve({box: "nb", path: "/x"});
                case "getChildBlocks": return Promise.resolve([{id: H, type: "h"}, {id: P, type: "p"}]);
                case "batchGetBlockAttrs": return Promise.resolve({});
                case "getBlockKramdowns": return Promise.reject(new Error("batch kramdown unavailable"));
                case "getBlockKramdown": return Promise.reject(new Error("single kramdown failed"));
                case "fullTextSearchBlock": return Promise.resolve([]);
                case "searchDocs": return Promise.resolve({});
                default: return Promise.resolve(null);
            }
        },
    };
    const svc = new bundle.library.LibraryService(kernel, {});
    svc.setConfig({mode: "doc", notebookIds: [], containerDocIds: [DOC], createdDocIds: [], configuredAt: 1});
    await svc.buildIndex();

    const messages = diagMessages();
    assert.ok(messages.some((m) => m.includes("unmanaged 块 kramdown 回查失败") && m.includes(P)), `应记录 unmanaged 块回查失败诊断，实际：${JSON.stringify(messages)}`);
});

test("CM-04 library.findRelinkCandidates：块检索与文档检索双双失败均写入诊断并仍返回空候选", async (t) => {
    installLocalStorageMock(t);
    const kernel = {
        request(endpoint) {
            if (endpoint === "fullTextSearchBlock") return Promise.reject(new Error("fts down"));
            if (endpoint === "searchDocs") return Promise.reject(new Error("docs down"));
            return Promise.resolve(null);
        },
    };
    const svc = new bundle.library.LibraryService(kernel, {});
    const res = await svc.findRelinkCandidates({id: "xlc-test00000001", title: "财务报销", alias: "", summary: ""});
    assert.equal(res.ok, true);
    assert.deepEqual(res.data, []);

    const messages = diagMessages();
    assert.ok(messages.some((m) => m.includes("断链重连块检索失败") && m.includes("fts down")), `块检索失败应写入诊断，实际：${JSON.stringify(messages)}`);
    assert.ok(messages.some((m) => m.includes("断链重连文档检索失败") && m.includes("docs down")), `文档检索失败应写入诊断，实际：${JSON.stringify(messages)}`);
});

test("CM-04 data-backup.restoreData：回滚写回与同步失败写入诊断，不再静默吞错", async (t) => {
    installLocalStorageMock(t);
    const prevConfig = {
        configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: ["20240101120001-olddoc1"], createdDocIds: [], configuredAt: 1,
    };
    const nextConfig = {
        configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: ["20240101120002-newdoc1"], createdDocIds: [], configuredAt: 2,
    };
    let saveConfigCalls = 0;
    const storageManager = {
        isConfigWritable: () => true,
        setConfigWritable: () => {},
        resetConfigProtection: () => {},
        saveConfig: async () => {
            saveConfigCalls += 1;
            if (saveConfigCalls === 1) return false; // 主恢复写 config 失败 → 触发回滚
            throw new Error("disk full");            // 回滚写回旧 config 失败
        },
        saveStateNow: async () => false,             // 主恢复与回滚写 state 均返回失败
        flush: async () => {},
    };
    const plugin = {
        config: prevConfig,
        state: bundle.storage.normalizeState(null),
        library: {setConfig() {}, invalidateIndex() {}},
        storageManager,
        persistSidecar: () => true,
        invalidatePreviewCache() {},
        notifyExternalDataChange() {},
        ai: {updateSettings() {}},
        registry: {restore() { throw new Error("registry sync broken"); }},
        applyPinyinAdapter() {},
    };
    const svc = new bundle.dataBackup.DataBackupService(plugin);
    const ok = await svc.restoreData({config: nextConfig, state: bundle.storage.normalizeState(null)});
    assert.equal(ok, false, "恢复失败必须返回 false");
    assert.equal(plugin.config.containerDocIds[0], "20240101120001-olddoc1", "内存 config 必须回滚");
    assert.equal(saveConfigCalls, 2, "回滚必须尝试写回旧 config");

    const messages = diagMessages();
    assert.ok(messages.some((m) => m.includes("灾备恢复配置回滚写回失败") && m.includes("disk full")), `配置回滚失败应写入诊断，实际：${JSON.stringify(messages)}`);
    assert.ok(messages.some((m) => m.includes("灾备恢复状态回滚同步失败") && m.includes("registry sync broken")), `状态回滚同步失败应写入诊断，实际：${JSON.stringify(messages)}`);
    assert.ok(messages.some((m) => m.includes("灾备恢复状态回滚写回未成功")), `状态回滚写回未成功应写入诊断，实际：${JSON.stringify(messages)}`);
});

test("CM-04 静态守卫：library.ts 四处关键空 catch 与 data-backup 三处回滚空 catch 均已接 pushDiagError；dock-and-slash 有意忽略均有注释说明", () => {
    const librarySrc = fs.readFileSync(path.join(ROOT, "src/service/library.ts"), "utf8");
    assert.ok(librarySrc.includes("unmanaged 块 kramdown 回查失败"), "library unmanaged 回查失败需记录诊断");
    assert.ok(librarySrc.includes("标签投影 kramdown 批量回查失败"), "library 标签投影批量回查失败需记录诊断");
    assert.ok(librarySrc.includes("断链重连块检索失败"), "library 断链块检索失败需记录诊断");
    assert.ok(librarySrc.includes("断链重连文档检索失败"), "library 断链文档检索失败需记录诊断");

    const backupSrc = fs.readFileSync(path.join(ROOT, "src/service/data-backup.ts"), "utf8");
    assert.ok(backupSrc.includes("灾备恢复配置回滚写回失败"));
    assert.ok(backupSrc.includes("灾备恢复配置回滚写回未成功"));
    assert.ok(backupSrc.includes("灾备恢复状态回滚同步失败"));
    assert.ok(backupSrc.includes("灾备恢复状态回滚写回未成功"));
    assert.ok(backupSrc.includes("灾备恢复状态回滚写回失败"));

    const dockSrc = fs.readFileSync(path.join(ROOT, "src/service/dock-and-slash.ts"), "utf8");
    assert.ok(dockSrc.includes("变量默认值记忆仅是本机输入便利偏好"), "dock-and-slash onConfirm 变量记忆 catch 需注释说明有意忽略");
    assert.ok(dockSrc.includes("同 onConfirm：变量记忆失败不阻断本次复制"), "dock-and-slash onCopy 变量记忆 catch 需注释说明有意忽略");
    assert.ok(dockSrc.includes("变量记忆失败不阻断本次复制"), "dock-and-slash quickInsert 变量记忆 catch 需注释说明有意忽略");
    assert.ok(!/catch\s*\{\s*\}\s*\n\s*controls\?\.commitTokenRemoval/.test(dockSrc), "quickInsert onConfirm 变量记忆 catch 不得为裸 catch {}");
    assert.ok(!/catch\s*\{\s*\}\s*\n\s*const copied = await this\.runDockItemAction/.test(dockSrc), "runDockItemAction onCopy 变量记忆 catch 不得为裸 catch {}");
});
