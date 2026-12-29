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

test("StorageManager · 首次无侧车数据：不判损坏、不通知、可写可保存", async () => {
    const notes = [];
    let saves = 0;
    const mgr = new StorageManager({
        backend: {
            loadData: async () => null,
            saveData: async () => {
                saves++;
                return {code: 0};
            },
        },
        onNotify: (kind, msg) => notes.push({kind, msg}),
    });

    const res = await mgr.loadConfig();
    assert.equal(res.ok, true);
    assert.equal(res.config, null);
    assert.equal(res.corrupt, undefined);
    assert.equal(res.futureVersion, undefined);
    assert.equal(res.readFailed, undefined);
    assert.equal(mgr.isConfigWritable(), true, "首次缺省配置必须可写");
    assert.deepEqual(notes, [], "首次缺省配置不得弹错误通知");
    assert.equal(await mgr.saveConfig({configVersion: 1, mode: "doc", containerDocIds: ["20240101120001-hijklmn"]}), true);
    assert.equal(saves, 1);
});

test("StorageManager · 首启读取超时退避重读成功，不判损坏、不锁只读", async () => {
    let calls = 0;
    const mgr = new StorageManager({
        loadAttempts: 2,
        loadTimeoutMs: 25,
        retryDelayMs: 5,
        maxRetries: 0,
        backend: {
            loadData: async () => {
                calls++;
                if (calls === 1) return new Promise(() => {}); // 首次首启繁忙超时
                return null;
            },
            saveData: async () => ({code: 0}),
        },
    });

    const res = await mgr.loadConfig();
    assert.equal(calls, 2, "超时后必须按 loadAttempts 退避重读一次");
    assert.equal(res.ok, true);
    assert.equal(res.config, null);
    assert.equal(res.readFailed, undefined);
    assert.equal(res.corrupt, undefined);
    assert.equal(mgr.isConfigWritable(), true);
});

test("StorageManager · 瞬态读取持续抛错/超时：标记 readFailed 不判损坏、不锁配置保存", async () => {
    const notes = [];
    let calls = 0;
    let saves = 0;
    const mgr = new StorageManager({
        loadAttempts: 2,
        loadTimeoutMs: 25,
        retryDelayMs: 5,
        maxRetries: 0,
        onNotify: (kind, msg) => notes.push({kind, msg}),
        backend: {
            loadData: async () => {
                calls++;
                throw new Error("kernel busy");
            },
            saveData: async () => {
                saves++;
                return {code: 0};
            },
        },
    });

    const res = await mgr.loadConfig();
    assert.equal(calls, 2, "抛错也必须走有限重试后返回");
    assert.equal(res.ok, false);
    assert.equal(res.config, null);
    assert.equal(res.readFailed, true);
    assert.equal(res.corrupt, undefined, "瞬态读取失败不得伪装 corrupt");
    assert.equal(res.futureVersion, undefined);
    assert.equal(mgr.isConfigWritable(), true, "瞬态读取失败不得永久锁死配置保存");
    assert.deepEqual(notes, [], "读取失败不得发只读保护错误通知");
    assert.equal(await mgr.saveConfig({configVersion: 1, mode: "doc", containerDocIds: ["20240101120001-hijklmn"]}), true);
    assert.equal(saves, 1);

    // 持续超时同样按 readFailed 处理
    const timeoutMgr = new StorageManager({
        loadAttempts: 1,
        loadTimeoutMs: 15,
        maxRetries: 0,
        backend: {loadData: () => new Promise(() => {}), saveData: async () => ({code: 0})},
    });
    const timeoutRes = await timeoutMgr.loadConfig();
    assert.equal(timeoutRes.ok, false);
    assert.equal(timeoutRes.readFailed, true);
    assert.equal(timeoutRes.failureReason, "timeout");
    assert.equal(timeoutRes.corrupt, undefined);
    assert.equal(timeoutMgr.isConfigWritable(), true);
});

test("StorageManager · 状态读取首次抛错退避重读成功；真未来版本仍锁保护", async () => {
    let calls = 0;
    const mgr = new StorageManager({
        loadAttempts: 2,
        loadTimeoutMs: 25,
        retryDelayMs: 5,
        maxRetries: 0,
        writable: true,
        backend: {
            loadData: async () => {
                calls++;
                if (calls === 1) throw new Error("busy");
                return null;
            },
            saveData: async () => ({code: 0}),
        },
    });
    const res = await mgr.loadState();
    assert.equal(calls, 2);
    assert.equal(res.ok, true);
    assert.equal(res.writable, true);
    assert.equal(res.readFailed, undefined);

    // 真损坏载荷仍必须只读保护（不能因本次修复放松数据保护）
    const corruptMgr = new StorageManager({
        backend: {loadData: async () => ({configVersion: 1, mode: "doc", containerDocIds: []}), saveData: async () => ({code: 0})},
    });
    const corruptRes = await corruptMgr.loadConfig();
    assert.equal(corruptRes.corrupt, true);
    assert.equal(corruptRes.readFailed, undefined);
    assert.equal(corruptMgr.isConfigWritable(), false);
    assert.equal(await corruptMgr.saveConfig({configVersion: 1, mode: "doc", containerDocIds: ["20240101120001-hijklmn"]}), false);
});

test("StorageManager · 空串/纯空白配置等同首次无配置：不判损坏、可写可保存", async () => {
    for (const raw of ["", "   ", "\n\t "]) {
        let saves = 0;
        const notes = [];
        const mgr = new StorageManager({
            backend: {
                loadData: async () => raw,
                saveData: async () => { saves++; return {code: 0}; },
            },
            onNotify: (kind, msg) => notes.push({kind, msg}),
        });
        const res = await mgr.loadConfig();
        assert.equal(res.ok, true, `raw=${JSON.stringify(raw)} 应读取成功`);
        assert.equal(res.config, null);
        assert.equal(res.corrupt, undefined, "空串不得判 corrupt");
        assert.equal(res.futureVersion, undefined);
        assert.equal(res.readFailed, undefined);
        assert.equal(mgr.isConfigWritable(), true, "空串配置必须可写");
        assert.deepEqual(notes, []);
        assert.equal(await mgr.saveConfig({configVersion: 1, mode: "doc", containerDocIds: ["20240101120001-hijklmn"]}), true);
        assert.equal(saves, 1);
    }
});

test("StorageManager · 非空非法配置仍保持损坏只读保护", async () => {
    for (const raw of ["not-a-config", "{}", {configVersion: 1, mode: "doc", containerDocIds: []}]) {
        const mgr = new StorageManager({
            backend: {loadData: async () => raw, saveData: async () => ({code: 0})},
        });
        const res = await mgr.loadConfig();
        assert.equal(res.ok, true);
        assert.equal(res.config, null);
        assert.equal(res.corrupt, true, `raw=${JSON.stringify(raw)} 仍应判损坏`);
        assert.equal(mgr.isConfigWritable(), false, "非法配置仍应保持只读保护");
    }
});
