// 小驴常用 lv_common 只读内核 MCP：注册/schema、元数据边界、标签/分类/类型过滤、
// 笔记本与目录树 fail-closed、敏感正文/URL/变量不泄露、配置缺失/损坏降级。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {kernelMcp} = require("./.build/entry.cjs");

const OPEN_BOX = "20260101000001";
const ENC_BOX = "20260101000002";
const CLOSED_BOX = "20260101000003";
const UNLOCKED_BOX = "20260101000004";
const LOCKED_BOX = "20260101000005";
const MISSING_BOX = "20260101000006";
const ROOT_DOC = "20261201000001-docroot";
const CHILD_DOC = "20261201000002-doc0002";
const OTHER_DOC = "20261201000003-doc0003";
const ENC_DOC = "20261201000009-doc0009";

function attrsFor(id, extra = {}) {
    return {
        "custom-xlc-id": id,
        "custom-xlc-type": "text",
        "custom-xlc-title": "示例",
        "custom-xlc-alias": "",
        "custom-xlc-shortcode": "",
        "custom-xlc-tags": "",
        "custom-xlc-category": "",
        "custom-xlc-vars": "0",
        "custom-xlc-created": "1766900000000",
        "custom-xlc-updated": "1766900001000",
        "custom-xlc-src-doc": "",
        "custom-xlc-src-block": "",
        "custom-xlc-src-type": "manual",
        ...extra,
    };
}

function makeItemRows({blockId, rootId, box, hpath, attrs}) {
    const rows = Object.entries(attrs).map(([attrName, attrValue]) => ({
        blockId,
        rootId,
        box,
        hpath,
        created: "20261201120000",
        updated: "20261201120001",
        attrName,
        attrValue,
        // 模拟 SQL 多余列/敏感正文：实现不得读取或返回
        content: "SECRET_CONTENT_DO_NOT_RETURN",
        markdown: "SECRET_MARKDOWN_DO_NOT_RETURN",
    }));
    return rows;
}

function makeFixture() {
    const itemRows = [];
    const add = (blockId, rootId, box, hpath, attrs) => {
        itemRows.push(...makeItemRows({blockId, rootId, box, hpath, attrs}));
    };
    add("20261202000101-blk0001", ROOT_DOC, OPEN_BOX, "/07-小驴常用/库", attrsFor("xlc-01abcdefgh", {
        "custom-xlc-title": "发票抬头",
        "custom-xlc-alias": "fapiao",
        "custom-xlc-shortcode": ":fp",
        "custom-xlc-tags": "财务,报销",
        "custom-xlc-category": "工作/财务",
        "custom-xlc-vars": "3",
        "custom-xlc-src-doc": ROOT_DOC,
        "custom-xlc-src-block": "20261201000011-blk0011",
        "custom-xlc-src-type": "block",
        "custom-xlc-updated": "1766900003000",
        "custom-xlc-url": "https://secret.example/TOKEN_SECRET_URL",
        "custom-xlc-summary": "SECRET_SUMMARY_DO_NOT_RETURN",
    }));
    add("20261202000102-blk0002", CHILD_DOC, OPEN_BOX, "/07-小驴常用/库/子文档", attrsFor("xlc-02abcdefgh", {
        "custom-xlc-type": "code",
        "custom-xlc-title": "退款模板",
        "custom-xlc-alias": "tuikuan",
        "custom-xlc-shortcode": ";tk",
        "custom-xlc-tags": "财务/退款,模板",
        "custom-xlc-category": "工作/财务/退款",
        "custom-xlc-updated": "1766900002000",
    }));
    add("20261202000103-blk0003", ROOT_DOC, OPEN_BOX, "/07-小驴常用/库", attrsFor("xlc-03abcdefgh", {
        "custom-xlc-type": "url",
        "custom-xlc-title": "行政地址",
        "custom-xlc-alias": "xingzheng",
        "custom-xlc-tags": "行政",
        "custom-xlc-category": "生活",
        "custom-xlc-vars": "1",
        "custom-xlc-src-type": "external",
        "custom-xlc-updated": "1766900001500",
    }));
    // 目录树外（同开放本但不在容器文档子树）：必须被 rootIds 过滤
    add("20261202000104-blk0004", OTHER_DOC, OPEN_BOX, "/其他/文档", attrsFor("xlc-05abcdefgh", {
        "custom-xlc-title": "SECRET_OUTSIDE_TREE_TITLE",
    }));
    // 关闭/加密/已解锁/锁定/缺失本：配置不含但模拟 SQL 越界返回，实现必须按可访问集合剔除
    for (const [box, secret] of [
        [ENC_BOX, "ENC"],
        [CLOSED_BOX, "CLOSED"],
        [UNLOCKED_BOX, "UNLOCKED"],
        [LOCKED_BOX, "LOCKED"],
        [MISSING_BOX, "MISSING"],
    ]) {
        add("20261202000999-blk0009", "20261201000009-doc0009", box, `/秘密/${secret}`, attrsFor(`xlc-06${secret.toLowerCase().padEnd(10, "0")}`, {
            "custom-xlc-title": `SECRET_${secret}_TITLE`,
            "custom-xlc-tags": `SECRET_${secret}_TAG`,
            "custom-xlc-category": `SECRET_${secret}_CAT`,
            "custom-xlc-vars": "7",
        }));
    }
    // 非法逻辑 ID 与重复逻辑 ID（后出现且更新时间更旧）必须跳过
    add("20261202000105-blk0005", ROOT_DOC, OPEN_BOX, "/07-小驴常用/库", attrsFor("not-a-logical-id", {
        "custom-xlc-title": "SECRET_INVALID_ID_TITLE",
    }));
    add("20261202000106-blk0006", ROOT_DOC, OPEN_BOX, "/07-小驴常用/库", attrsFor("xlc-01abcdefgh", {
        "custom-xlc-title": "SECRET_DUPLICATE_TITLE",
        "custom-xlc-updated": "1766800000000",
    }));

    const containerRows = [
        {id: ROOT_DOC, box: OPEN_BOX, hpath: "/07-小驴常用/库"},
        {id: ENC_DOC, box: ENC_BOX, hpath: "/加密/库"},
    ];
    const docRows = [
        {id: ROOT_DOC, box: OPEN_BOX, hpath: "/07-小驴常用/库"},
        {id: CHILD_DOC, box: OPEN_BOX, hpath: "/07-小驴常用/库/子文档"},
        {id: OTHER_DOC, box: OPEN_BOX, hpath: "/其他/文档"},
        {id: ENC_DOC, box: ENC_BOX, hpath: "/加密/库"},
    ];
    const notebooks = [
        {id: OPEN_BOX, name: "开放本"},
        {id: ENC_BOX, name: "加密本", encrypted: true},
        {id: CLOSED_BOX, name: "关闭本", closed: true},
        {id: UNLOCKED_BOX, name: "已解锁本", encrypted: true, unlocked: true},
        {id: LOCKED_BOX, name: "锁定本", state: "Locked"},
    ];
    const config = {
        configVersion: 1,
        mode: "tree",
        notebookIds: [],
        containerDocIds: [ROOT_DOC, ENC_DOC],
        createdDocIds: [],
        configuredAt: 1766900000000,
    };
    return {itemRows, containerRows, docRows, notebooks, config};
}

function makeMockSiyuan(opts = {}) {
    const fixture = makeFixture();
    const registered = [];
    const unregistered = [];
    const infoLogs = [];
    const warnLogs = [];
    const fetchCalls = [];
    const files = {...(opts.files || {})};
    if (!opts.omitConfig) files["config.json"] = opts.configText ?? JSON.stringify(fixture.config);
    const sqlResult = (stmt) => {
        if (stmt.includes("FROM blocks WHERE type = 'd' AND id IN")) {
            return fixture.containerRows.filter((row) => stmt.includes(`'${row.id}'`));
        }
        if (stmt.includes("FROM blocks WHERE type = 'd' AND box =")) {
            const m = stmt.match(/box = '((?:[^']|'')+)'/);
            const box = m ? m[1].replace(/''/g, "'") : "";
            return fixture.docRows.filter((row) => row.box === box);
        }
        if (stmt.includes("FROM blocks b") && stmt.includes("JOIN attributes a")) {
            return fixture.itemRows;
        }
        return [];
    };
    const api = {
        plugin: {name: "xiaolv-common", lifecycle: {}},
        storage: {
            get: async (rel) => {
                if (!Object.prototype.hasOwnProperty.call(files, rel)) throw new Error("no such file");
                return {text: async () => files[rel] ?? ""};
            },
        },
        logger: {
            info: async (m) => infoLogs.push(String(m)),
            warn: async (m) => warnLogs.push(String(m)),
            error: async (m) => warnLogs.push(String(m)),
        },
        client: {
            fetch: async (endpoint, init) => {
                const body = String(init?.body ?? "");
                fetchCalls.push({endpoint, body});
                if (opts.brokenNotebooks && endpoint === "/api/notebook/lsNotebooks") {
                    throw new Error("network down");
                }
                if (endpoint === "/api/notebook/lsNotebooks") {
                    return {ok: true, status: 200, text: async () => JSON.stringify({code: 0, data: {notebooks: fixture.notebooks}})};
                }
                if (endpoint === "/api/query/sql") {
                    if (opts.brokenSql) {
                        return {ok: false, status: 500, text: async () => JSON.stringify({code: -1, msg: "sql failed"})};
                    }
                    const stmt = String(JSON.parse(body || "{}").stmt || "");
                    return {ok: true, status: 200, text: async () => JSON.stringify({code: 0, data: sqlResult(stmt)})};
                }
                return {ok: true, status: 200, text: async () => JSON.stringify({code: 0, data: null})};
            },
        },
        agent: {
            registerCapability: async (name, config, handler) => {
                registered.push({name, config, handler});
                return {name: `plugin__xiaolv_common__${name}__test`};
            },
            unregisterCapability: async (name) => {
                unregistered.push(name);
            },
        },
    };
    return {fixture, api, registered, unregistered, infoLogs, warnLogs, fetchCalls};
}

async function boot(opts = {}) {
    const mock = makeMockSiyuan(opts);
    const controller = kernelMcp.createCommonKernelMcpController(mock.api);
    await controller.onload();
    return {...mock, controller, reg: mock.registered[0]};
}

test("lv_common 注册只读 capability 与严格 schema，无写 action", async () => {
    const {registered, unregistered, infoLogs, reg, controller} = await boot();
    assert.equal(registered.length, 1);
    assert.equal(reg.name, "lv_common");
    assert.equal(reg.config.title, "小驴常用 · 只读查询");
    assert.ok(reg.config.description.includes("[read]"));
    assert.equal(reg.config.inputSchema.type, "object");
    assert.deepEqual(reg.config.inputSchema.required, ["action"]);
    assert.equal(reg.config.inputSchema.additionalProperties, false);
    assert.deepEqual(reg.config.inputSchema.properties.action.enum, ["stats", "list_items", "search_items", "get_item"]);
    assert.deepEqual(reg.config.inputSchema.properties.type.enum, ["text", "markdown", "url", "code", "image", "asset", "blockref", "structure"]);
    assert.equal(reg.config.inputSchema.properties.limit.maximum, 50);
    assert.deepEqual(reg.config.effects, {localRead: true});
    assert.deepEqual(Object.keys(reg.config.actionEffects).sort(), ["get_item", "list_items", "search_items", "stats"]);
    for (const action of Object.keys(reg.config.actionEffects)) assert.deepEqual(reg.config.actionEffects[action], {localRead: true});
    assert.ok(infoLogs.some((line) => line.includes("[xiaolv-common] registered capability lv_common")));
    await controller.onunload();
    assert.deepEqual(unregistered, ["lv_common"]);
});

test("stats：目录树/笔记本 fail-closed、元数据计数且不泄露正文/URL/变量与禁用本", async () => {
    const {reg, fetchCalls} = await boot();
    const res = await reg.handler({action: "stats"});
    assert.equal(res.ok, true);
    assert.equal(res.action, "stats");
    const d = res.data;
    assert.equal(d.configured, true);
    assert.equal(d.mode, "tree");
    assert.equal(d.total, 3);
    assert.deepEqual(d.byType, {text: 1, code: 1, url: 1});
    assert.equal(d.withVariables, 2);
    assert.equal(d.categories.some((c) => c.name === "工作/财务" && c.count === 1), true);
    assert.equal(d.tags.some((t) => t.name === "财务" && t.count === 1), true);
    const raw = JSON.stringify(res);
    for (const secret of [
        "SECRET_ENC", "SECRET_CLOSED", "SECRET_UNLOCKED", "SECRET_LOCKED", "SECRET_MISSING",
        "SECRET_OUTSIDE_TREE", "SECRET_DUPLICATE", "SECRET_INVALID_ID",
        "SECRET_CONTENT_DO_NOT_RETURN", "SECRET_MARKDOWN_DO_NOT_RETURN", "TOKEN_SECRET_URL",
        "SECRET_SUMMARY_DO_NOT_RETURN",
    ]) {
        assert.equal(raw.includes(secret), false, `stats 不得泄露 ${secret}`);
    }
    const sqlCalls = fetchCalls.filter((c) => c.endpoint === "/api/query/sql").map((c) => JSON.parse(c.body).stmt);
    assert.ok(sqlCalls.length >= 3);
    for (const stmt of sqlCalls) {
        assert.match(stmt, /^SELECT\b/i);
        assert.match(stmt, /LIMIT \d+/);
        assert.equal(/'2026010100000[2-6]'/.test(stmt), false, "不得在 SQL 中查询不可访问/加密/关闭笔记本");
        assert.equal(/--|\/\*|\*\//.test(stmt), false);
    }
});

test("list_items：元数据字段白名单、类型/标签/分类层级过滤、分页与 limit 边界", async () => {
    const {reg} = await boot();
    const all = await reg.handler({action: "list_items"});
    assert.equal(all.ok, true);
    assert.equal(all.data.total, 3);
    assert.equal(all.data.limit, 20);
    assert.deepEqual(all.data.items.map((i) => i.id), ["xlc-01abcdefgh", "xlc-02abcdefgh", "xlc-03abcdefgh"]);
    for (const item of all.data.items) {
        assert.deepEqual(Object.keys(item).sort(), [
            "alias", "blockId", "category", "createdAt", "id", "itemType", "shortcode",
            "sourceBlockId", "sourceDocId", "sourceType", "tags", "title", "updatedAt", "varCount",
        ].sort());
        assert.equal("content" in item, false);
        assert.equal("summary" in item, false);
        assert.equal("url" in item, false);
        assert.equal("markdown" in item, false);
        assert.equal("vars" in item, false);
    }
    const first = all.data.items[0];
    assert.equal(first.title, "发票抬头");
    assert.equal(first.alias, "fapiao");
    assert.equal(first.shortcode, ":fp");
    assert.deepEqual(first.tags, ["财务", "报销"]);
    assert.equal(first.varCount, 3);
    assert.equal(JSON.stringify(all).includes("SECRET_"), false);

    const byTagParent = await reg.handler({action: "list_items", tag: "财务"});
    assert.deepEqual(byTagParent.data.items.map((i) => i.id), ["xlc-01abcdefgh", "xlc-02abcdefgh"]);
    const byTagChild = await reg.handler({action: "list_items", tag: "财务/退款"});
    assert.deepEqual(byTagChild.data.items.map((i) => i.id), ["xlc-02abcdefgh"]);
    const byCategory = await reg.handler({action: "list_items", category: "工作"});
    assert.deepEqual(byCategory.data.items.map((i) => i.id), ["xlc-01abcdefgh", "xlc-02abcdefgh"]);
    const byCategoryLeaf = await reg.handler({action: "list_items", category: "工作/财务/退款"});
    assert.deepEqual(byCategoryLeaf.data.items.map((i) => i.id), ["xlc-02abcdefgh"]);
    const byType = await reg.handler({action: "list_items", type: "url"});
    assert.deepEqual(byType.data.items.map((i) => i.id), ["xlc-03abcdefgh"]);

    const page = await reg.handler({action: "list_items", limit: 1, offset: 1});
    assert.equal(page.ok, true);
    assert.equal(page.data.total, 3);
    assert.deepEqual(page.data.items.map((i) => i.id), ["xlc-02abcdefgh"]);

    const tooLarge = await reg.handler({action: "list_items", limit: 51});
    assert.equal(tooLarge.ok, false);
    assert.equal(tooLarge.error.code, "INVALID_ARGUMENT");
    const badType = await reg.handler({action: "list_items", type: "secret"});
    assert.equal(badType.ok, false);
});

test("search_items：仅元数据关键字（多词 AND/别名/简码/标签/分类），不搜正文/摘要/变量，分页与错误边界", async () => {
    const {reg} = await boot();
    const byTitle = await reg.handler({action: "search_items", query: "发票"});
    assert.deepEqual(byTitle.data.items.map((i) => i.id), ["xlc-01abcdefgh"]);
    const byAlias = await reg.handler({action: "search_items", query: "FAPIAO"});
    assert.deepEqual(byAlias.data.items.map((i) => i.id), ["xlc-01abcdefgh"]);
    const byShortcode = await reg.handler({action: "search_items", query: "tk"});
    assert.deepEqual(byShortcode.data.items.map((i) => i.id), ["xlc-02abcdefgh"]);
    const byTag = await reg.handler({action: "search_items", keyword: "报销"});
    assert.deepEqual(byTag.data.items.map((i) => i.id), ["xlc-01abcdefgh"]);
    const byMulti = await reg.handler({action: "search_items", query: "工作 退款"});
    assert.deepEqual(byMulti.data.items.map((i) => i.id), ["xlc-02abcdefgh"]);
    const byCategory = await reg.handler({action: "search_items", query: "生活"});
    assert.deepEqual(byCategory.data.items.map((i) => i.id), ["xlc-03abcdefgh"]);
    const secretContent = await reg.handler({action: "search_items", query: "SECRET_CONTENT"});
    assert.equal(secretContent.ok, true);
    assert.deepEqual(secretContent.data.items, []);
    const secretSummary = await reg.handler({action: "search_items", query: "SECRET_SUMMARY"});
    assert.deepEqual(secretSummary.data.items, []);
    const combined = await reg.handler({action: "search_items", query: "财务", type: "text", category: "工作"});
    assert.deepEqual(combined.data.items.map((i) => i.id), ["xlc-01abcdefgh"]);
    const page = await reg.handler({action: "search_items", query: "财务", limit: 1, offset: 1});
    assert.equal(page.data.total, 2);
    assert.deepEqual(page.data.items.map((i) => i.id), ["xlc-02abcdefgh"]);
    const filterOnly = await reg.handler({action: "search_items", tag: "财务"});
    assert.equal(filterOnly.ok, true);
    assert.equal(filterOnly.data.total, 2);
    const emptyQuery = await reg.handler({action: "search_items"});
    assert.equal(emptyQuery.ok, true);
    assert.equal(emptyQuery.data.total, 3);
    const tooLong = await reg.handler({action: "search_items", query: "x".repeat(101)});
    assert.equal(tooLong.ok, false);
    assert.equal(tooLong.error.code, "INVALID_ARGUMENT");
});

test("get_item：逻辑 ID/块 ID 查询、越界与不可读本按不存在拒绝、无效参数统一信封", async () => {
    const {reg} = await boot();
    const byId = await reg.handler({action: "get_item", id: "xlc-01abcdefgh"});
    assert.equal(byId.ok, true);
    assert.equal(byId.data.item.id, "xlc-01abcdefgh");
    assert.equal(byId.data.item.title, "发票抬头");
    assert.equal(byId.data.item.blockId, "20261202000101-blk0001");
    assert.equal(JSON.stringify(byId).includes("SECRET_"), false);
    const byBlock = await reg.handler({action: "get_item", blockId: "20261202000102-blk0002"});
    assert.equal(byBlock.ok, true);
    assert.equal(byBlock.data.item.id, "xlc-02abcdefgh");
    const byAlias = await reg.handler({action: "get_item", itemId: "xlc-03abcdefgh"});
    assert.equal(byAlias.ok, true);
    const enc = await reg.handler({action: "get_item", id: `xlc-06${"enc".padEnd(10, "0")}`});
    assert.equal(enc.ok, false);
    assert.equal(enc.error.code, "ITEM_NOT_FOUND");
    const outside = await reg.handler({action: "get_item", id: "xlc-05abcdefgh"});
    assert.equal(outside.ok, false);
    assert.equal(outside.error.code, "ITEM_NOT_FOUND");
    const missing = await reg.handler({action: "get_item"});
    assert.equal(missing.ok, false);
    assert.equal(missing.error.code, "MISSING_ARGUMENT");
    const invalid = await reg.handler({action: "get_item", id: "not-an-id"});
    assert.equal(invalid.ok, false);
    assert.equal(invalid.error.code, "INVALID_ARGUMENT");
    const unknown = await reg.handler({action: "delete_item"});
    assert.equal(unknown.ok, false);
    assert.equal(unknown.error.code, "UNKNOWN_ACTION");
});

test("配置缺失/无效/未来版本与笔记本访问失败均安全降级/fail-closed", async () => {
    const missing = await boot({omitConfig: true});
    const statsMissing = await missing.reg.handler({action: "stats"});
    assert.equal(statsMissing.ok, true);
    assert.equal(statsMissing.data.configured, false);
    assert.equal(statsMissing.data.total, 0);
    const listMissing = await missing.reg.handler({action: "list_items"});
    assert.equal(listMissing.data.total, 0);
    assert.deepEqual(listMissing.data.items, []);
    const getMissing = await missing.reg.handler({action: "get_item", id: "xlc-01abcdefgh"});
    assert.equal(getMissing.ok, false);
    assert.equal(getMissing.error.code, "CONFIG_MISSING");
    assert.equal(missing.fetchCalls.some((c) => c.endpoint === "/api/query/sql"), false, "未配置不得发起 SQL");

    const invalid = await boot({configText: "{broken"});
    const statsInvalid = await invalid.reg.handler({action: "stats"});
    assert.equal(statsInvalid.data.configured, false);
    const future = await boot({configText: JSON.stringify({configVersion: 9, mode: "tree", containerDocIds: [ROOT_DOC]})});
    const statsFuture = await future.reg.handler({action: "stats"});
    assert.equal(statsFuture.data.configured, false);
    assert.match(statsFuture.data.reason, /版本高于/);

    const broken = await boot({brokenNotebooks: true});
    const res = await broken.reg.handler({action: "stats"});
    assert.equal(res.ok, false);
    assert.equal(res.error.code, "NOTEBOOK_ACCESS_FAILED");
    assert.equal(broken.fetchCalls.some((c) => c.endpoint === "/api/query/sql"), false, "访问状态失败不得继续查 SQL");
});
