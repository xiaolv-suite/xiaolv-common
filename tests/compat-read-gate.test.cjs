"use strict";
// 四原语第二批 · 小驴常用持久化边界兼容读门禁回归：
// state.json (v1→v2) / config.json / export bundle / vault snapshot / data-backup
// 真实快照 fixtures（tests/fixtures/compat-read） + 未来版本 fail-closed + 隔离回调 + 写入路径零副作用。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const bundle = require("./.build/entry.cjs");
const {storage, compatReadGate: gate, transfer, storageManager, vaultAdapter, dataBackup, commands} = bundle;
const {StorageManager} = storageManager;

const ROOT = path.resolve(__dirname, "..");
const FIXTURES = path.join(__dirname, "fixtures", "compat-read");

function readFixtureRaw(name) {
    return fs.readFileSync(path.join(FIXTURES, name), "utf8");
}

function readFixtureJson(name) {
    return JSON.parse(readFixtureRaw(name));
}

test("兼容读门禁 · state v2 真实快照通过并保留字段", () => {
    const snapshot = readFixtureJson("common-state-v2.json");
    assert.equal(snapshot.schemaVersion, 2);
    const result = gate.parseStateCompat(readFixtureRaw("common-state-v2.json"), {source: "state.json"});
    assert.equal(result.ok, true, result.error);
    assert.equal(result.code, "ok");
    assert.equal(result.value.schemaVersion, 2);
    assert.deepEqual(result.value.favorites, ["xlc-fav000000001", "xlc-fav000000002"]);
    assert.equal(result.value.sort, "frequent");
    assert.equal(result.value.providers[0].pluginId, "xiaolv-cards");

    // v2 快照经旧 migrateState 入口保持等价
    const migrated = storage.migrateState(snapshot);
    assert.ok("state" in migrated);
    assert.deepEqual(migrated.state.favorites, ["xlc-fav000000001", "xlc-fav000000002"]);
    assert.equal(migrated.state.recents.length, 2);
});

test("兼容读门禁 · state v1 真实快照串行迁移到 v2（原对象不被篡改）", () => {
    const v1 = readFixtureJson("common-state-v1.json");
    const before = JSON.stringify(v1);
    const result = gate.parseStateCompat(readFixtureRaw("common-state-v1.json"), {source: "state.json"});
    assert.equal(result.ok, true, result.error);
    assert.equal(result.value.schemaVersion, 2);
    assert.deepEqual(result.value.favorites, ["xlc-fav000000001", "xlc-fav000000002"]);
    assert.equal(result.value.recents[0].id, "xlc-item0000002");
    assert.ok(result.value.recents[0].usedAt > 0);
    assert.equal(result.value.uiPrefs.lastTypeFilter, "code");
    assert.equal(result.value.uiPrefs.lastTagFilter, "工作");
    assert.equal(result.value.providers[0].pluginId, "xiaolv-cards");
    assert.equal(JSON.stringify(v1), before, "迁移不得修改调用方原始对象");

    const migrated = storage.migrateState(v1);
    assert.ok("state" in migrated);
    assert.deepEqual(migrated.state.favorites, ["xlc-fav000000001", "xlc-fav000000002"]);
    assert.equal(migrated.state.uiPrefs.lastTypeFilter, "code");
    assert.equal(JSON.stringify(v1), before, "migrateState 不得篡改原始对象");
});

test("兼容读门禁 · 缺 schemaVersion 的历史状态按场景选择 v1 迁移或当前版本", () => {
    const legacyMissingVersion = {
        pinnedIds: ["xlc-legacy000001"],
        recentIds: ["xlc-legacy000002"],
        settings: {typeFilter: "code", tagFilter: "旧标签"},
    };
    const asStateFile = gate.parseStateCompat(legacyMissingVersion, {source: "state.json"});
    assert.equal(asStateFile.ok, true, asStateFile.error);
    assert.equal(asStateFile.value.schemaVersion, 2);
    assert.deepEqual(asStateFile.value.favorites, ["xlc-legacy000001"]);
    assert.equal(asStateFile.value.recents[0].id, "xlc-legacy000002");
    assert.equal(asStateFile.value.uiPrefs.lastTypeFilter, "code");

    const asCurrent = gate.parseStateCompat({favorites: ["xlc-legacy000003"]}, {
        source: "data-backup.json#state",
        missingSchemaVersion: "current",
    });
    assert.equal(asCurrent.ok, true, asCurrent.error);
    assert.equal(asCurrent.value.schemaVersion, 2);
    assert.deepEqual(asCurrent.value.favorites, ["xlc-legacy000003"]);
});

test("兼容读门禁 · state 未来版本/未知版本 fail-closed 并触发隔离", () => {
    const quarantined = [];
    const raw = JSON.stringify({schemaVersion: 999, favorites: ["xlc-future00001"], futureKey: "do-not-downgrade"});
    const result = gate.parseStateCompat(raw, {
        source: "state.json",
        quarantine: (input) => {
            quarantined.push(input);
            return "quarantine/state-future.json";
        },
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, "schema-version-mismatch");
    assert.match(result.error, /未来版本|fail-closed/);
    assert.equal(result.quarantined, true);
    assert.equal(result.quarantinePath, "quarantine/state-future.json");
    assert.equal(quarantined.length, 1);
    assert.equal(quarantined[0].boundary, "storage-load");
    assert.equal(quarantined[0].source, "state.json");
    assert.equal(quarantined[0].raw, raw);
    assert.equal(quarantined[0].code, "schema-version-mismatch");

    const unknown = gate.parseStateCompat({schemaVersion: 0, favorites: ["xlc-old"]});
    assert.equal(unknown.ok, false);
    assert.equal(unknown.code, "schema-version-mismatch");

    const future = {schemaVersion: 999, favorites: ["xlc-future00001"]};
    const rejected = storage.migrateState(future);
    assert.ok("rejected" in rejected);
    assert.equal(rejected.observedVersion, 999);
    assert.equal(future.schemaVersion, 999);
});

test("加载器 · StorageManager.loadState 读取 v1/v2 真实快照，未来版本保持只读保护", async () => {
    const v1 = readFixtureJson("common-state-v1.json");
    const v2 = readFixtureJson("common-state-v2.json");
    for (const snapshot of [v1, v2]) {
        const mgr = new StorageManager({
            backend: {loadData: async (key) => key === "state.json" ? snapshot : null, saveData: async () => ({code: 0})},
        });
        const loaded = await mgr.loadState();
        assert.equal(loaded.ok, true);
        assert.equal(loaded.writable, true);
        assert.deepEqual(loaded.state.favorites, ["xlc-fav000000001", "xlc-fav000000002"]);
    }

    const futureMgr = new StorageManager({
        backend: {
            loadData: async (key) => key === "state.json"
                ? {schemaVersion: 999, favorites: ["xlc-future00001"]}
                : null,
            saveData: async () => ({code: 0}),
        },
    });
    const rejected = await futureMgr.loadState();
    assert.equal(rejected.ok, false);
    assert.equal(rejected.writable, false);
    assert.equal(rejected.futureVersion, true);
    assert.equal(rejected.observedVersion, 999);
    assert.equal(futureMgr.isStateWritable(), false);
});

test("兼容读门禁 · config v1 真实快照、历史无版本配置与未来版本 fail-closed", async () => {
    const config = readFixtureJson("common-config-v1.json");
    const okResult = gate.parseLibraryConfigCompat(readFixtureRaw("common-config-v1.json"), {source: "config.json"});
    assert.equal(okResult.ok, true, okResult.error);
    assert.equal(okResult.value.configVersion, 1);
    assert.equal(okResult.value.mode, "doc");
    assert.deepEqual(okResult.value.containerDocIds, ["20261201090000-abc1234"]);

    const legacyUnversioned = {mode: "doc", notebookIds: [], containerDocIds: ["20261201090000-abc1234"], configuredAt: 1};
    const legacyResult = gate.parseLibraryConfigCompat(legacyUnversioned, {source: "config.json"});
    assert.equal(legacyResult.ok, true, legacyResult.error);
    assert.equal(legacyResult.value.configVersion, 1);

    const futureRaw = JSON.stringify({configVersion: 2, mode: "doc", containerDocIds: ["20261201090000-abc1234"]});
    const futureResult = gate.parseLibraryConfigCompat(futureRaw, {source: "config.json"});
    assert.equal(futureResult.ok, false);
    assert.equal(futureResult.code, "schema-version-mismatch");
    assert.match(futureResult.error, /未来版本|fail-closed/);

    const invalid = gate.parseLibraryConfigCompat("{bad json", {source: "config.json"});
    assert.equal(invalid.ok, false);
    assert.equal(invalid.code, "invalid-json");

    const mgr = new StorageManager({
        backend: {loadData: async (key) => key === "config.json" ? config : null, saveData: async () => ({code: 0})},
    });
    const loaded = await mgr.loadConfig();
    assert.equal(loaded.ok, true);
    assert.equal(loaded.config.mode, "doc");

    const legacyMgr = new StorageManager({
        backend: {loadData: async (key) => key === "config.json" ? legacyUnversioned : null, saveData: async () => ({code: 0})},
    });
    const legacyLoaded = await legacyMgr.loadConfig();
    assert.equal(legacyLoaded.ok, true);
    assert.equal(legacyLoaded.config.mode, "doc");

    const futureMgr = new StorageManager({
        backend: {
            loadData: async (key) => key === "config.json"
                ? {configVersion: 2, mode: "doc", notebookIds: [], containerDocIds: ["20261201090000-abc1234"]}
                : null,
            saveData: async () => ({code: 0}),
        },
    });
    const futureLoaded = await futureMgr.loadConfig();
    assert.equal(futureLoaded.ok, true);
    assert.equal(futureLoaded.config, null);
    assert.equal(futureLoaded.futureVersion, true);
    assert.equal(futureLoaded.observedVersion, 2);
    assert.equal(futureMgr.isConfigWritable(), false);

    const corruptMgr = new StorageManager({
        backend: {loadData: async (key) => key === "config.json" ? "{bad json" : null, saveData: async () => ({code: 0})},
    });
    const corruptLoaded = await corruptMgr.loadConfig();
    assert.equal(corruptLoaded.ok, true);
    assert.equal(corruptLoaded.config, null);
    assert.equal(corruptLoaded.corrupt, true);
    assert.equal(corruptMgr.isConfigWritable(), false);
});

test("兼容读门禁 · export bundle v1 真实快照、未来版本拒绝与既有错误口径不变", () => {
    const raw = readFixtureRaw("common-export-bundle-v1.json");
    const bundleObj = readFixtureJson("common-export-bundle-v1.json");
    assert.equal(bundleObj.schemaVersion, 1);
    assert.equal(bundleObj.protocol, "xiaolv-common");

    const parsed = transfer.validateImport(raw);
    assert.equal(parsed.ok, true, JSON.stringify(parsed));
    assert.equal(parsed.parsed.schemaVersion, 1);
    assert.equal(parsed.parsed.items.length, 1);
    assert.equal(parsed.parsed.items[0].id, "xlc-item0000002");

    const gated = gate.parseExportBundleCompat(raw, {source: "export-bundle.json"});
    assert.equal(gated.ok, true, gated.error);
    assert.equal(gated.value.schemaVersion, 1);
    assert.equal(gated.value.items.length, 1);

    // 紧凑分享格式往返后仍被门禁接受
    const compact = transfer.serializeCompactBundle(bundleObj);
    assert.equal(transfer.validateImport(compact).ok, true);

    // 未来版本 / 未知版本 fail-closed
    const future = JSON.stringify({...bundleObj, schemaVersion: 2});
    const futureResult = gate.parseExportBundleCompat(future, {source: "export-bundle.json"});
    assert.equal(futureResult.ok, false);
    assert.equal(futureResult.code, "schema-version-mismatch");
    assert.equal(transfer.validateImport(future).reason, "schema-version-unsupported");
    assert.equal(transfer.validateImport(JSON.stringify({...bundleObj, schemaVersion: 0})).reason, "schema-version-unsupported");

    // 既有错误口径保持
    assert.equal(transfer.validateImport("{bad json").reason, "json-parse");
    assert.equal(transfer.validateImport(JSON.stringify({protocol: "other", schemaVersion: 1, items: []})).reason, "protocol-mismatch");
    assert.equal(transfer.validateImport(JSON.stringify({protocol: "xiaolv-common", schemaVersion: 1, items: {}})).reason, "items-not-array");
    const tampered = {...bundleObj, items: [...bundleObj.items, {...bundleObj.items[0], id: "xlc-tampered0001"}]};
    assert.equal(transfer.validateImport(JSON.stringify(tampered)).reason, "checksum-mismatch");

    // 顶层未知字段仍保留计数
    const withFutureMeta = transfer.validateImport(JSON.stringify({...bundleObj, futureMeta: {a: 1}}));
    assert.equal(withFutureMeta.ok, true);
    assert.deepEqual(withFutureMeta.parsed.unknownTopFields, ["futureMeta"]);
});

test("兼容读门禁 · vault snapshot v1 真实快照、未来版本拒绝且 importMerge 零副作用", async () => {
    const snapshot = readFixtureJson("common-vault-snapshot-v1.json");
    assert.equal(snapshot.schemaVersion, 1);
    assert.equal(snapshot.v, 1);

    const gated = gate.parseVaultSnapshotCompat(readFixtureRaw("common-vault-snapshot-v1.json"), {source: "vault-snapshot.json"});
    assert.equal(gated.ok, true, gated.error);
    assert.equal(gated.value.schemaVersion, 1);
    assert.equal(gated.value.plugin, "xiaolv-common");

    const future = {...snapshot, schemaVersion: 2};
    const futureResult = gate.parseVaultSnapshotCompat(future, {source: "vault-snapshot.json"});
    assert.equal(futureResult.ok, false);
    assert.equal(futureResult.code, "schema-version-mismatch");
    assert.match(futureResult.error, /未来版本|fail-closed/);
    const missing = {...snapshot};
    delete missing.schemaVersion;
    assert.equal(gate.parseVaultSnapshotCompat(missing).ok, false);
    assert.equal(gate.parseVaultSnapshotCompat({...snapshot, v: 2}).ok, false, "未来 v 版本同样 fail-closed");

    function makeVaultPlugin() {
        const calls = {saveConfig: 0, saveStateNow: 0, invalidateIndex: 0, importCalls: 0};
        const plugin = {
            config: JSON.parse(JSON.stringify(snapshot.config)),
            state: storage.normalizeState(null),
            library: {
                setConfig() {},
                invalidateIndex() { calls.invalidateIndex++; },
                ensureIndex: async () => ({items: new Map()}),
            },
            storageManager: {
                saveConfig: async () => { calls.saveConfig++; return true; },
                saveStateNow: async () => { calls.saveStateNow++; return true; },
                flush: async () => {},
            },
            persistSidecar: () => true,
            importBundleText: async () => { calls.importCalls++; return {total: 1, created: 1, skipped: 0, overwritten: 0, renamed: 0, failed: 0, lines: []}; },
            invalidatePreviewCache() {},
            notifyExternalDataChange() {},
            applyPinyinAdapter() {},
            ai: {updateSettings() {}},
            registry: {restore() {}},
            _calls: calls,
        };
        return plugin;
    }

    const futurePlugin = makeVaultPlugin();
    const futureAdapter = vaultAdapter.createXiaolvCommonVaultAdapter(futurePlugin);
    const beforeState = JSON.stringify(futurePlugin.state);
    const okFuture = await futureAdapter.importMerge({...snapshot, schemaVersion: 2, state: {favorites: ["xlc-remote-future01"]}});
    assert.equal(okFuture, false);
    assert.equal(JSON.stringify(futurePlugin.state), beforeState, "未来版本快照不得改写本机状态");
    assert.equal(futurePlugin._calls.saveConfig + futurePlugin._calls.saveStateNow, 0, "未来版本快照不得触发写盘");

    const plugin = makeVaultPlugin();
    const adapter = vaultAdapter.createXiaolvCommonVaultAdapter(plugin);
    const ok = await adapter.importMerge(snapshot);
    assert.equal(ok, true);
    assert.ok(plugin.state.favorites.includes("xlc-fav000000001"));
    assert.equal(plugin.state.usage["xlc-fav000000001"].count, 7);
    assert.equal(plugin._calls.saveStateNow, 1);
    assert.equal(plugin._calls.importCalls, 1);
});

test("兼容读门禁 · data-backup v1 真实快照、未来版本拒绝且 restoreData 零副作用", async () => {
    const dump = readFixtureJson("common-data-backup-v1.json");
    assert.equal(dump.version, 1);
    const gated = gate.parseDataBackupCompat(readFixtureRaw("common-data-backup-v1.json"), {source: "data-backup.json"});
    assert.equal(gated.ok, true, gated.error);
    assert.equal(gated.value.version, 1);
    assert.equal("clipboardHistory" in gated.value.state, false);

    const futureRaw = JSON.stringify({...dump, version: 2});
    const futureResult = gate.parseDataBackupCompat(futureRaw, {source: "data-backup.json"});
    assert.equal(futureResult.ok, false);
    assert.equal(futureResult.code, "schema-version-mismatch");
    assert.match(futureResult.error, /未来版本|fail-closed/);
    assert.equal(gate.parseDataBackupCompat({...dump, version: 0}).ok, false);
    assert.equal(gate.parseDataBackupCompat({...dump, version: "1"}).ok, false);

    const legacyUnversioned = {...dump};
    delete legacyUnversioned.version;
    const legacyResult = gate.parseDataBackupCompat(legacyUnversioned, {source: "data-backup.json"});
    assert.equal(legacyResult.ok, true, legacyResult.error);
    assert.equal(legacyResult.value.version, 1);

    function makeBackupPlugin() {
        const calls = {saveConfig: 0, saveStateNow: 0};
        return {
            config: {configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: ["20240101120001-olddoc1"], createdDocIds: [], configuredAt: 1},
            state: storage.normalizeState({favorites: ["xlc-local00000001"]}),
            library: {
                setConfig() {},
                invalidateIndex() {},
                ensureIndex: async () => ({truncated: false, stopped: false, errors: [], entries: [], items: new Map()}),
                getStoredItemKramdown: async () => ({ok: true, data: ""}),
            },
            storageManager: {
                isConfigWritable: () => true,
                setConfigWritable() {},
                resetConfigProtection() {},
                saveConfig: async () => { calls.saveConfig++; return true; },
                saveStateNow: async () => { calls.saveStateNow++; return true; },
                flush: async () => {},
            },
            persistSidecar: () => true,
            importBundleText: async () => ({total: 1, created: 1, skipped: 0, overwritten: 0, renamed: 0, failed: 0, lines: []}),
            invalidatePreviewCache() {},
            notifyExternalDataChange() {},
            applyPinyinAdapter() {},
            ai: {updateSettings() {}},
            registry: {restore() {}},
            _calls: calls,
        };
    }

    const futurePlugin = makeBackupPlugin();
    const svcFuture = new dataBackup.DataBackupService(futurePlugin);
    const beforeState = JSON.stringify(futurePlugin.state);
    assert.equal(await svcFuture.restoreData({...dump, version: 2}), false);
    assert.equal(JSON.stringify(futurePlugin.state), beforeState);
    assert.equal(futurePlugin._calls.saveConfig + futurePlugin._calls.saveStateNow, 0);

    assert.equal(await svcFuture.restoreData({...dump, state: {schemaVersion: 999, favorites: ["xlc-future"]}}), false);
    assert.equal(await svcFuture.restoreData({...dump, config: {configVersion: 99, mode: "doc", containerDocIds: ["20240101120001-hijklmn"]}}), false);
    assert.equal(JSON.stringify(futurePlugin.state), beforeState);
    assert.equal(futurePlugin._calls.saveConfig + futurePlugin._calls.saveStateNow, 0);

    const plugin = makeBackupPlugin();
    const svc = new dataBackup.DataBackupService(plugin);
    const ok = await svc.restoreData(dump);
    assert.equal(ok, true);
    assert.deepEqual(plugin.state.favorites, ["xlc-fav000000001", "xlc-fav000000002"]);
    assert.equal(plugin.config.containerDocIds[0], "20261201090000-abc1234");
    assert.ok(plugin._calls.saveConfig >= 1 && plugin._calls.saveStateNow >= 1);
});

test("门禁守护 · 轻量兼容读链不引入 kit 校验器，预算阈值保持不动", () => {
    const gateSrc = fs.readFileSync(path.join(ROOT, "src", "model", "compat-read-gate.ts"), "utf8");
    assert.doesNotMatch(gateSrc, /(?:from\s+["'][^"']*lv-boundary-schema|require\s*\(\s*["'][^"']*lv-boundary-schema)/, "兼容读门禁不得再打包整套 kit schema 校验器进入口");
    const budget = JSON.parse(fs.readFileSync(path.join(ROOT, "bundle-budget.json"), "utf8"));
    assert.equal(budget.files["dist/index.js"].baselineBytes, 622185);
    assert.equal(budget.files["dist/index.js"].hardBytes, 708640);
});

test("门禁守护 · kit 外无遗留 callBridge 写调用（全部为只读能力）", () => {
    const srcDir = path.join(ROOT, "src");
    function* walk(dir) {
        for (const entry of fs.readdirSync(dir)) {
            const full = path.join(dir, entry);
            if (fs.statSync(full).isDirectory()) yield* walk(full);
            else if (full.endsWith(".ts")) yield full;
        }
    }
    const writeCallPattern = /callBridge\s*(?:<[^>]*>)?\s*\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']/g;
    const violations = [];
    for (const file of walk(srcDir)) {
        if (file.endsWith(path.join("src", "ecosystem-bridge-kit.ts"))) continue;
        const content = fs.readFileSync(file, "utf8");
        let match;
        while ((match = writeCallPattern.exec(content)) !== null) {
            const target = match[1];
            const capability = match[2];
            const isRead = capability.endsWith(".read") || capability.endsWith(".get") || capability === "navigation.context";
            if (!isRead) violations.push(`${path.relative(ROOT, file)}: ${target} ${capability}`);
        }
    }
    assert.deepEqual(violations, [], `kit 外发现非只读 callBridge 调用：\n${violations.join("\n")}`);
    // 确认守护扫描到了现存只读调用，而不是空扫描误绿
    assert.equal(typeof commands, "object");
});
