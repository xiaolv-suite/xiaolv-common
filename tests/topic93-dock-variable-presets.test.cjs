// topic#93 · 常用 P1-3：Dock/斜杠变量填充卡的「存为预设」必须与主搜索面板同口径落盘。
const test = require("node:test");
const assert = require("node:assert/strict");
const { DockAndSlashService } = require("./.build/entry.cjs").dockAndSlash;

function makeService() {
    let persists = 0;
    const state = {variablePresets: undefined};
    const plugin = {
        state,
        persistSoon: () => { persists += 1; },
        i18nFn: () => (key) => key,
        notify: () => {},
        library: null,
    };
    return {service: new DockAndSlashService(plugin), state, persists: () => persists};
}

test("Dock 变量卡：存为预设写入 state.variablePresets 并触发持久化", () => {
    const {service, state, persists} = makeService();
    const handlers = service.presetHandlers("xlc-item-1");

    handlers.onSavePreset("客户A专票", {客户: "A公司", 税率: "13"});

    assert.deepEqual(state.variablePresets["xlc-item-1"]["客户A专票"], {客户: "A公司", 税率: "13"});
    assert.equal(persists(), 1);
});

test("Dock 变量卡：复用已有预设对象，不覆盖其他方案", () => {
    const {service, state} = makeService();
    state.variablePresets = {"xlc-item-1": {旧方案: {客户: "旧"}}};
    const handlers = service.presetHandlers("xlc-item-1");

    handlers.onSavePreset("新方案", {客户: "新"});

    assert.deepEqual(Object.keys(state.variablePresets["xlc-item-1"]).sort(), ["新方案", "旧方案"].sort());
    assert.deepEqual(state.variablePresets["xlc-item-1"]["旧方案"], {客户: "旧"});
});

test("Dock 变量卡：删除最后一个方案时清空条目键并持久化", () => {
    const {service, state, persists} = makeService();
    state.variablePresets = {"xlc-item-1": {唯一方案: {客户: "A"}}};
    const handlers = service.presetHandlers("xlc-item-1");

    handlers.onDeletePreset("唯一方案");

    assert.equal(state.variablePresets["xlc-item-1"], undefined);
    assert.equal(persists(), 1);
});
