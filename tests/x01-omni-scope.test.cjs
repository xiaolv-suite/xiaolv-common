// X-01 全域搜索范围语法闭环：in:/path:/book:/type:/排除词 对文档与块结果生效，未支持 token 明确提示
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {omniSearch} = require("./.build/entry.cjs");
const {
    parseOmniQueryScope,
    buildOmniScopeNotice,
    filterDocHitsByScope,
    filterBlockHitsByScope,
    matchesOmniPathScope,
    searchAllNotesDocuments,
    searchAllNotesBlocks,
    searchAllNotesUnified,
} = omniSearch;

const DOC_WORK = "20260101000001-doc0001";
const DOC_DIARY = "20260101000002-doc0002";
const DOC_SIMILAR = "20260101000003-doc0003";
const DOC_DIARY2 = "20260101000004-doc0004";
const BLK_H = "20260101000011-blk0001";
const BLK_P = "20260101000012-blk0002";
const BLK_DIARY = "20260101000013-blk0003";

function makeKernel() {
    const calls = [];
    const docs = [
        {path: `/${DOC_WORK}.sy`, hPath: "/工作/项目/预算", box: "nb-work"},
        {path: `/${DOC_DIARY}.sy`, hPath: "/日记/2026", box: "nb-diary"},
        {path: `/${DOC_SIMILAR}.sy`, hPath: "/工作台/杂项", box: "nb-work"},
        {path: `/${DOC_DIARY2}.sy`, hPath: "/日记/其他", box: "nb-diary"},
    ];
    const blocks = [
        {id: BLK_H, rootID: DOC_WORK, content: "<mark>预算</mark>说明", hPath: "/工作/项目/预算", type: "h", subType: "h2"},
        {id: BLK_P, rootID: DOC_WORK, content: "预算明细", hPath: "/工作/项目/预算", type: "p"},
        {id: BLK_DIARY, rootID: DOC_DIARY, content: "预算与工作", hPath: "/日记/2026", type: "p"},
    ];
    return {
        calls,
        async request(endpoint, payload) {
            calls.push({endpoint, payload});
            if (endpoint === "lsNotebooks") {
                return {notebooks: [{id: "nb-work", name: "工作本"}, {id: "nb-diary", name: "日记本"}]};
            }
            if (endpoint === "searchDocs") return docs;
            if (endpoint === "fullTextSearchBlock") return {blocks};
            return null;
        },
    };
}

test("X-01 parseOmniQueryScope：未支持/非法 token 显式记录并从关键词剔除", () => {
    const badType = parseOmniQueryScope("type:image 发票");
    assert.equal(badType.keyword, "发票");
    assert.deepEqual(badType.unsupportedTokens, ["type:image"]);
    assert.equal(badType.types, undefined);

    const tag = parseOmniQueryScope("tag:财务 发票");
    assert.equal(tag.keyword, "发票");
    assert.equal(tag.tag, "财务");
    assert.deepEqual(tag.unsupportedTokens, ["tag:财务"]);

    const hashTag = parseOmniQueryScope("#财务 发票");
    assert.equal(hashTag.keyword, "发票");
    assert.deepEqual(hashTag.unsupportedTokens, ["#财务"]);

    const cat = parseOmniQueryScope("cat:模板 发票");
    assert.equal(cat.keyword, "发票");
    assert.deepEqual(cat.unsupportedTokens, ["cat:模板"]);

    const emptyIn = parseOmniQueryScope("in: 发票");
    assert.equal(emptyIn.keyword, "发票");
    assert.deepEqual(emptyIn.unsupportedTokens, ["in:"]);
    assert.deepEqual(emptyIn.paths, []);

    const paragraph = parseOmniQueryScope("type:paragraph 财务");
    assert.deepEqual(paragraph.types, {p: true});
    assert.equal(paragraph.unsupportedTokens, undefined);
});

test("X-01 只有范围语法没有关键词：不调用内核、返回空并给出缺关键词提示", async () => {
    const parsed = parseOmniQueryScope("in:日记");
    assert.equal(parsed.keyword, "");
    assert.equal(parsed.missingKeyword, true);

    const kernel = makeKernel();
    const unified = await searchAllNotesUnified(kernel, "in:日记");
    assert.deepEqual(unified, []);
    assert.equal(kernel.calls.length, 0, "缺关键词不得发起检索请求");

    const t = (key, ...args) => {
        const dict = {
            omniScopeNeedKeyword: "范围语法后还需要输入关键词",
            omniScopeUnsupported: "已忽略暂不支持的范围语法：%s",
        };
        let text = dict[key] || key;
        for (const arg of args) text = text.replace("%s", arg);
        return text;
    };
    assert.equal(buildOmniScopeNotice(parsed, t), "范围语法后还需要输入关键词");
    const notice = buildOmniScopeNotice(parseOmniQueryScope("tag:财务 type:image 发票"), t);
    assert.match(notice, /已忽略暂不支持的范围语法/);
    assert.match(notice, /tag:财务/);
    assert.match(notice, /type:image/);
    assert.equal(buildOmniScopeNotice(parseOmniQueryScope("发票"), t), "");
});

test("X-01 in:/path: 对全库文档结果真正生效（目录边界 + 剥离语法后检索真实关键词）", async () => {
    const kernel = makeKernel();
    const hidden = await searchAllNotesDocuments(kernel, "in:工作 预算");
    assert.deepEqual(hidden.map((e) => e.blockId), [DOC_WORK], "in:工作 不得命中 /工作台 且必须过滤非工作文档");
    assert.equal(kernel.calls.find((c) => c.endpoint === "searchDocs").payload.k, "预算");

    const pathAlias = await searchAllNotesDocuments(kernel, "path:/日记 预算 报销");
    assert.deepEqual(pathAlias.map((e) => e.blockId), [DOC_DIARY, DOC_DIARY2]);
    assert.equal(kernel.calls.filter((c) => c.endpoint === "searchDocs").pop().payload.k, "预算 报销", "普通关键词与范围语法组合保留");
    assert.equal(matchesOmniPathScope("/工作/项目", "/工作"), true);
    assert.equal(matchesOmniPathScope("/工作台/杂项", "/工作"), false);
    assert.equal(matchesOmniPathScope("/工作", "/工作/"), true);
});

test("X-01 book: 对文档结果按笔记本过滤（名称解析为 ID）", async () => {
    const kernel = makeKernel();
    const byName = await searchAllNotesDocuments(kernel, "book:日记本 预算");
    assert.deepEqual(byName.map((e) => e.blockId), [DOC_DIARY, DOC_DIARY2]);
    const byId = await searchAllNotesDocuments(kernel, "box:nb-work 预算");
    assert.deepEqual(byId.map((e) => e.blockId).sort(), [DOC_SIMILAR, DOC_WORK].sort());
    assert.equal(kernel.calls.some((c) => c.endpoint === "lsNotebooks"), true);
});

test("X-01 type: 对文档/块结果生效，type:doc 不漏文档且块不混入", async () => {
    const kernel = makeKernel();
    const codeDocs = await searchAllNotesDocuments(kernel, "type:code 预算");
    assert.deepEqual(codeDocs, []);
    assert.equal(kernel.calls.some((c) => c.endpoint === "searchDocs"), false, "type:code 时文档检索应短路");

    const docOnlyDocs = await searchAllNotesDocuments(kernel, "type:doc 预算");
    assert.equal(docOnlyDocs.length, 4);

    const docOnlyUnified = await searchAllNotesUnified(kernel, "type:doc 预算");
    assert.equal(docOnlyUnified.every((e) => e.tags.includes("全库笔记")), true, "type:doc 不应夹带块结果");
    assert.equal(docOnlyUnified.length, 4);
});

test("X-01 排除词与块类型/路径守卫过滤对块与文档都生效", async () => {
    const kernel = makeKernel();
    const blocks = await searchAllNotesBlocks(kernel, "type:h 预算");
    assert.deepEqual(blocks.map((e) => e.blockId), [BLK_H], "即使端点回传段落，也必须按 type:h 二次过滤");
    const blockCall = kernel.calls.find((c) => c.endpoint === "fullTextSearchBlock");
    assert.equal(blockCall.payload.query, "预算");
    assert.deepEqual(blockCall.payload.types, {h: true});

    const excluded = await searchAllNotesBlocks(kernel, "预算 -明细");
    assert.deepEqual(excluded.map((e) => e.blockId).sort(), [BLK_DIARY, BLK_H].sort());
    const excludedDocs = await searchAllNotesDocuments(kernel, "预算 -日记");
    assert.deepEqual(excludedDocs.map((e) => e.blockId).sort(), [DOC_SIMILAR, DOC_WORK].sort());

    const scopedBlocks = await searchAllNotesBlocks(kernel, "in:工作 预算");
    assert.deepEqual(scopedBlocks.map((e) => e.blockId).sort(), [BLK_H, BLK_P].sort());
    assert.deepEqual(kernel.calls.filter((c) => c.endpoint === "fullTextSearchBlock").pop().payload.paths, ["/工作"]);
});

test("X-01 统一搜索：范围语法同时约束块与文档，book 名称只解析一次并贯通两条链路", async () => {
    const kernel = makeKernel();
    const unified = await searchAllNotesUnified(kernel, "in:日记 预算");
    assert.deepEqual(unified.map((e) => e.blockId), [BLK_DIARY, DOC_DIARY2]);

    const nbKernel = makeKernel();
    const rawRequest = nbKernel.request;
    nbKernel.request = async (endpoint, payload) => {
        const res = await rawRequest(endpoint, payload);
        if (endpoint === "fullTextSearchBlock" && res && Array.isArray(res.blocks)) {
            // 模拟内核按 notebook 参数过滤：nb-diary 只含 /日记 下的块
            return {blocks: res.blocks.filter((b) => b.hPath.startsWith("/日记"))};
        }
        return res;
    };
    const nbUnified = await searchAllNotesUnified(nbKernel, "book:日记本 预算");
    const nbCalls = nbKernel.calls.filter((c) => c.endpoint === "lsNotebooks");
    assert.equal(nbCalls.length, 1, "统一检索只解析一次笔记本名称");
    assert.equal(nbKernel.calls.find((c) => c.endpoint === "fullTextSearchBlock").payload.notebook, "nb-diary");
    assert.deepEqual(nbUnified.map((e) => e.blockId), [BLK_DIARY, DOC_DIARY2]);
});

test("X-01 纯函数过滤：filterDocHitsByScope / filterBlockHitsByScope 直接覆盖无关键词/无命中分支", () => {
    const parsed = parseOmniQueryScope("in:工作 -杂项 预算");
    const docHits = [
        {id: DOC_WORK, hPath: "/工作/项目", box: "nb-1", name: "项目"},
        {id: DOC_SIMILAR, hPath: "/工作台/杂项", box: "nb-1", name: "杂项"},
    ];
    assert.deepEqual(filterDocHitsByScope(docHits, parsed), [docHits[0]]);
    assert.deepEqual(filterDocHitsByScope(docHits, parseOmniQueryScope("type:h 预算")), []);
    const blockHits = [
        {id: BLK_H, rootId: DOC_WORK, content: "预算说明", hPath: "/工作/项目", type: "h"},
        {id: BLK_P, rootId: DOC_WORK, content: "预算杂项", hPath: "/工作/项目", type: "p"},
        {id: BLK_DIARY, rootId: DOC_DIARY, content: "预算", hPath: "/日记", type: "p"},
    ];
    assert.deepEqual(filterBlockHitsByScope(blockHits, parsed).map((h) => h.id), [BLK_H]);
});
