"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {previewCache, searchCoordinator} = require("./.build/entry.cjs");
const {PreviewCacheService} = previewCache;
const {SearchCoordinator} = searchCoordinator;

test("PreviewCacheService · 缓存读写、并发合并与代数失效", async () => {
    const service = new PreviewCacheService(10, 1000);

    // 1. 基础读写
    service.set("item-1", "正文内容 1");
    assert.equal(service.get("item-1"), "正文内容 1");
    assert.equal(service.has("item-1"), true);
    assert.equal(service.has("non-exist"), false);

    // 2. 并发合并任务
    let loadCount = 0;
    const slowLoader = async () => {
        loadCount++;
        await new Promise((r) => setTimeout(r, 20));
        return "异步慢读取内容";
    };

    const [t1, t2, t3] = await Promise.all([
        service.getOrFetch("item-concurrent", slowLoader),
        service.getOrFetch("item-concurrent", slowLoader),
        service.getOrFetch("item-concurrent", slowLoader),
    ]);

    assert.equal(t1, "异步慢读取内容");
    assert.equal(t2, "异步慢读取内容");
    assert.equal(t3, "异步慢读取内容");
    assert.equal(loadCount, 1); // 确认合并为单次执行

    // 3. 定向失效
    service.set("item-2", "正文内容 2");
    service.invalidate(["item-1"]);
    assert.equal(service.get("item-1"), undefined);
    assert.equal(service.get("item-2"), "正文内容 2");

    // 4. 全量代数失效
    service.invalidate();
    assert.equal(service.get("item-2"), undefined);
});

test("SearchCoordinator · SWR 索引搜索调度与健康度预取", async () => {
    let ensureIndexCalledWithTtl = 0;
    let prefetchCalled = false;
    let firstLoadedTriggered = false;

    const mockEntries = [
        {
            id: "xlc-item-1",
            title: "商务合同模板",
            alias: "ht",
            category: "商务",
            tags: ["合同"],
            summary: "合同核心条款",
            itemType: "markdown",
        },
        {
            id: "xlc-item-2",
            title: "开发环境配置",
            alias: "dev",
            category: "研发",
            tags: ["工具"],
            summary: "Node/PNPM",
            itemType: "code",
        },
    ];

    const mockLibrary = {
        getIndex: () => null, // 首次未加载
        ensureIndex: async (ttl) => {
            ensureIndexCalledWithTtl = ttl;
            return {
                entries: mockEntries,
                truncated: false,
                errors: [],
            };
        },
        searchDocs: async (k) => ({ok: true, data: [{id: "doc-1", title: `文档-${k}`}]}),
    };

    const mockOmni = {
        searchInCurrentDoc: async () => [],
        searchInAllNotes: async () => [],
    };

    const cache = new PreviewCacheService();

    const coordinator = new SearchCoordinator({
        library: mockLibrary,
        omniSearch: mockOmni,
        previewCache: cache,
        getSearchContext: () => ({
            favorites: new Set(),
            recents: [],
            usage: {},
            sort: "manual",
        }),
        prefetchSourceHealth: async () => { prefetchCalled = true; },
        onFirstIndexLoaded: () => { firstLoadedTriggered = true; },
    });

    // 执行搜索
    const res = await coordinator.search({text: "商务"});

    assert.equal(res.loading, true); // 首次索引加载标志
    assert.equal(res.total, 2);
    assert.equal(res.entries.length, 1);
    assert.equal(res.entries[0].title, "商务合同模板");
    assert.equal(ensureIndexCalledWithTtl, 300_000); // 5分钟 SWR
    assert.equal(prefetchCalled, true);
    assert.equal(firstLoadedTriggered, true);

    // 文档搜索代理
    const docs = await coordinator.searchDocs("会议");
    assert.equal(docs.length, 1);
    assert.equal(docs[0].title, "文档-会议");
});
