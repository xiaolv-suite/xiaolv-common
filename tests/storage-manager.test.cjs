"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {storageManager, storage} = require("./.build/entry.cjs");
const {StorageManager} = storageManager;
const {CONFIG_VERSION, normalizeState} = storage;

test("StorageManager · 正常加载配置与缓存清理", async () => {
    const dataCache = {
        "config.json": {stale: true},
        "state.json": {stale: true},
    };
    const backend = {
        dataCache,
        loadData: async (key) => {
            if (key === "config.json") {
                return {
                    configVersion: CONFIG_VERSION,
                    mode: "notebook",
                    notebookIds: ["20261123150000"],
                    containerDocIds: [],
                    createdDocIds: [],
                    configuredAt: 12345678,
                };
            }
            return null;
        },
        saveData: async () => ({code: 0}),
    };

    const mgr = new StorageManager({backend});
    const res = await mgr.loadConfig();

    assert.equal(res.ok, true);
    assert.equal(res.config?.mode, "notebook");
    assert.deepEqual(res.config?.notebookIds, ["20261123150000"]);
    // 确认读取前清除了该项会话缓存
    assert.equal(dataCache["config.json"], undefined);
});

test("StorageManager · 未来版本配置拒绝降级读取", async () => {
    const backend = {
        loadData: async () => ({
            configVersion: CONFIG_VERSION + 99,
            mode: "notebook",
            notebookIds: ["20261123150000"],
        }),
        saveData: async () => ({code: 0}),
    };

    const mgr = new StorageManager({backend});
    const res = await mgr.loadConfig();

    assert.equal(res.ok, true);
    assert.equal(res.config, null);
});

test("StorageManager · 读取状态支持 v1 到 v2 平滑迁移与未来版本锁定防护", async () => {
    // 1. v1 迁移场景
    const v1Backend = {
        loadData: async () => ({
            schemaVersion: 1,
            pinnedIds: ["xlc-item-1"],
            recentIds: ["xlc-item-2"],
            sort: "recent",
        }),
        saveData: async () => ({code: 0}),
    };

    const mgr1 = new StorageManager({backend: v1Backend});
    const res1 = await mgr1.loadState();
    assert.equal(res1.ok, true);
    assert.equal(res1.writable, true);
    assert.deepEqual(res1.state.favorites, ["xlc-item-1"]);
    assert.equal(res1.state.recents[0].id, "xlc-item-2");

    // 2. 未来版本锁定防护场景
    const futureBackend = {
        loadData: async () => ({
            schemaVersion: 999,
            futureKey: "do-not-overwrite",
        }),
        saveData: async () => ({code: 0}),
    };

    let notifiedKind = "";
    let notifiedMsg = "";
    const mgr2 = new StorageManager({
        backend: futureBackend,
        onNotify: (kind, msg) => {
            notifiedKind = kind;
            notifiedMsg = msg;
        },
    });

    const res2 = await mgr2.loadState();
    assert.equal(res2.ok, false);
    assert.equal(res2.writable, false);
    assert.equal(res2.futureVersion, true);
    assert.equal(res2.observedVersion, 999);
    assert.equal(mgr2.isStateWritable(), false);

    // 未来版本下禁止保存状态，防止破坏磁盘数据
    const saved = await mgr2.saveStateNow(normalizeState(null));
    assert.equal(saved, false);
    assert.equal(notifiedKind, "error");
    assert.ok(notifiedMsg.includes("未来版本只读保护"));
});

test("StorageManager · persistStateSoon 节流防抖与 flush 立即提交", async () => {
    let saveCount = 0;
    let lastSaved = null;

    const backend = {
        loadData: async () => null,
        saveData: async (_key, data) => {
            saveCount++;
            lastSaved = data;
            return {code: 0};
        },
    };

    const mgr = new StorageManager({backend, writable: true});

    const state1 = normalizeState(null);
    state1.favorites = ["xlc-state-1"];
    const state2 = normalizeState(null);
    state2.favorites = ["xlc-state-2"];

    // 快速连续两次防抖保存
    mgr.persistStateSoon(state1, 50);
    mgr.persistStateSoon(state2, 50);

    // 尚未经过 50ms 前不触发保存
    assert.equal(saveCount, 0);

    // 调用 flush 立即提前提交最新状态
    await mgr.flush();
    assert.equal(saveCount, 1);
    assert.deepEqual(lastSaved.favorites, ["xlc-state-2"]);

    // 等待 70ms，防抖计时器已被取消，不产生二次保存
    await new Promise((r) => setTimeout(r, 70));
    assert.equal(saveCount, 1);

    mgr.dispose();
});

test("StorageManager · 锁竞争临时失败自动重试机制", async () => {
    let attempts = 0;
    const backend = {
        loadData: async () => null,
        saveData: async () => {
            attempts++;
            if (attempts === 1) {
                throw new Error("Resource is locked: database sync lock busy");
            }
            return {code: 0};
        },
    };

    const mgr = new StorageManager({
        backend,
        writable: true,
        maxRetries: 2,
        retryDelayMs: 20,
    });

    const ok = await mgr.saveStateNow(normalizeState(null));
    assert.equal(ok, true);
    assert.equal(attempts, 2);
});

test("StorageManager · 保存超时与非零业务错误码防护", async () => {
    // 1. 模拟非零错误码
    const errCodeBackend = {
        loadData: async () => null,
        saveData: async () => ({code: -1, msg: "disk quota exceeded"}),
    };

    let errorReported = "";
    const mgr1 = new StorageManager({
        backend: errCodeBackend,
        writable: true,
        maxRetries: 0,
        onNotify: (_k, msg) => {
            errorReported = msg;
        },
    });

    const res1 = await mgr1.saveStateNow(normalizeState(null));
    assert.equal(res1, false);
    assert.ok(errorReported.includes("disk quota exceeded"));

    // 2. 模拟超时拒绝
    const hangBackend = {
        loadData: async () => null,
        saveData: () => new Promise(() => {}), // 持续悬挂
    };

    let timeoutReported = "";
    const mgr2 = new StorageManager({
        backend: hangBackend,
        writable: true,
        saveTimeoutMs: 50,
        maxRetries: 0,
        onNotify: (_k, msg) => {
            timeoutReported = msg;
        },
    });

    const res2 = await mgr2.saveStateNow(normalizeState(null));
    assert.equal(res2, false);
    assert.ok(timeoutReported.includes("timed out"));
});
