// AI 共享路由接线测试（topic#98 P0）：
// 1) 优先走 window.getSharedAiRouter().chat（可到思源内置 AI / Ollama）；
// 2) 路由失败/缺失回退既有 lvAi.chat（仅 user_custom），错误分类保持；
// 3) 路由返回离线规则兜底内容（isFallback）绝不当成 AI 成功；
// 4) aiSiyuanOnly 下只允许思源通道，不误发外部请求；
// 5) 能力文案与实际链路一致（有/无路由两种）。
const test = require("node:test");
const assert = require("node:assert");
const bundle = require("./.build/entry.cjs");
const {ai, lvNoticeKit} = bundle;

function installFakeEnv(routerFactory) {
    const prevWin = global.window;
    const prevDoc = global.document;
    const prevLs = global.localStorage;
    const lsMap = new Map();
    const ls = {
        getItem: (k) => lsMap.get(k) ?? null,
        setItem: (k, v) => lsMap.set(k, String(v)),
        removeItem: (k) => lsMap.delete(k),
    };
    const docStub = {createElement: () => ({})};
    global.document = docStub;
    global.localStorage = ls;
    global.window = {
        __LV_KIT_CHUNKS__: {"lv-kit-ai-hub": require("../public/lv-kit-ai-hub.js")},
        document: docStub,
        localStorage: ls,
        setTimeout,
        clearTimeout,
        dispatchEvent: () => true,
        getSharedAiRouter: routerFactory,
    };
    return {
        lsMap,
        restore: () => {
            global.window = prevWin;
            global.document = prevDoc;
            global.localStorage = prevLs;
        },
    };
}

function makeTransport() {
    return {request: async () => []};
}

function routerReturning(calls, resultOrImpl) {
    return () => ({
        chat: async (payload) => {
            calls.push(payload);
            return typeof resultOrImpl === "function" ? resultOrImpl(payload) : resultOrImpl;
        },
        getConfig: () => ({}),
    });
}

test("SR-ROUTE-01: 有共享路由时优先 route.chat，lvAi.chat 不再被调用", async (t) => {
    const calls = [];
    const env = installFakeEnv(routerReturning(calls, {
        ok: true,
        content: "```json\n{\"title\":\"路由标题\",\"tags\":[\"a\"]}\n```",
        provider: "siyuan",
    }));
    const prevLvAiChat = lvNoticeKit.lvAi.chat;
    let lvAiCalled = 0;
    lvNoticeKit.lvAi.chat = async () => { lvAiCalled++; throw new Error("lvAi.chat 不应被调用"); };
    t.after(() => {
        lvNoticeKit.lvAi.chat = prevLvAiChat;
        env.restore();
    });

    const assistant = new ai.AiAssistant(makeTransport(), {enabled: true, shareContent: true});
    const result = await assistant.tidy("正文");
    assert.equal(result.title, "路由标题");
    assert.equal(lvAiCalled, 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].source, "小驴常用");
    assert.equal(calls[0].allowPublicFree, false, "常用不擅自启用公网免费池");
    assert.equal(calls[0].messages.length, 1);
    assert.ok(ai.getSharedAiRouterBridge(), "桥接应可读取到共享路由");
    assert.match(ai.describeCommonAiRoute(), /ai-shared-router/);
});

test("SR-ROUTE-02: 路由失败回退 lvAi.chat（共享 Key 通道），错误分类仍为 AiUnavailableError", async (t) => {
    const calls = [];
    const env = installFakeEnv(routerReturning(calls, {ok: false, content: "", provider: "siyuan", error: "siyuan not configured"}));
    const prevFetch = global.fetch;
    const fetchUrls = [];
    global.fetch = async (url) => {
        fetchUrls.push(String(url));
        if (String(url).startsWith("/api/")) return {ok: true, status: 200, async json() { return {code: 0, data: {}}; }};
        return {
            ok: true,
            status: 200,
            async json() { return {choices: [{message: {content: "回退成功"}}], model: "test-model"}; },
        };
    };
    lvNoticeKit.lvAi.setConfig({apiKey: "sk-test-router-fallback", endpoint: "https://api.example.com/v1", model: "test-model"});
    t.after(() => {
        global.fetch = prevFetch;
        env.restore();
    });

    const assistant = new ai.AiAssistant(makeTransport(), {enabled: true, shareContent: true});
    const out = await assistant.draft("写个模板");
    assert.equal(out, "回退成功");
    assert.equal(calls.length, 1, "应先尝试共享路由");
    assert.ok(fetchUrls.some((u) => u.includes("chat/completions")), "路由失败后应回退共享 Key 网关");
});

test("SR-ROUTE-03: 路由返回离线规则兜底内容（isFallback）绝不当成 AI 结果", async (t) => {
    const calls = [];
    const env = installFakeEnv(routerReturning(calls, {
        ok: false,
        isFallback: true,
        content: "本地离线草稿",
        provider: "rule_fallback",
        error: "offline_rule_fallback",
    }));
    const prevLvAiChat = lvNoticeKit.lvAi.chat;
    lvNoticeKit.lvAi.chat = async () => { throw new Error("未配置共享 API Key"); };
    t.after(() => {
        lvNoticeKit.lvAi.chat = prevLvAiChat;
        env.restore();
    });

    const assistant = new ai.AiAssistant(makeTransport(), {enabled: true, shareContent: true});
    await assert.rejects(
        () => assistant.transform("polish", "原文"),
        (err) => {
            assert.equal(err.name, "AiUnavailableError");
            assert.equal(err.reason, "not-configured");
            assert.ok(!String(err.message).includes("本地离线草稿"));
            return true;
        },
    );
});

test("SR-ROUTE-04: aiSiyuanOnly 下路由走思源成功，且不发任何外部请求", async (t) => {
    const calls = [];
    const env = installFakeEnv(routerReturning(calls, {ok: true, content: "思源结果", provider: "siyuan"}));
    const prevFetch = global.fetch;
    const fetchUrls = [];
    global.fetch = async (url) => {
        fetchUrls.push(String(url));
        return {ok: true, status: 200, async json() { return {code: 0, data: {}}; }};
    };
    lvNoticeKit.setLvEcosystemToggles({aiSiyuanOnly: true});
    t.after(() => {
        lvNoticeKit.setLvEcosystemToggles({aiSiyuanOnly: false});
        global.fetch = prevFetch;
        env.restore();
    });

    const assistant = new ai.AiAssistant(makeTransport(), {enabled: true, shareContent: true});
    const out = await assistant.transform("shorten", "原文");
    assert.equal(out, "思源结果");
    assert.equal(calls.length, 1);
    assert.deepEqual(fetchUrls.filter((u) => /^https?:\/\//i.test(u)), [], "仅思源模式下绝不能有外部请求");
    assert.equal(ai.resolveCommonAiDestination().kind, "siyuan", "去向标签应与仅思源模式一致");
});

test("SR-ROUTE-05: 路由门禁抛出的策略拦截原样透传（不降级为 transport）", async (t) => {
    const calls = [];
    const env = installFakeEnv(routerReturning(calls, () => {
        const err = new Error("ai_siyuan_only");
        err.name = "LvAiPolicyBlockedError";
        err.code = "LV_AI_POLICY_BLOCKED";
        throw err;
    }));
    t.after(() => env.restore());

    const assistant = new ai.AiAssistant(makeTransport(), {enabled: true, shareContent: true});
    await assert.rejects(
        () => assistant.tidy("正文"),
        (err) => ai.isAiPolicyBlockedError(err),
    );
});

test("SR-ROUTE-06: 未装共享路由时能力文案诚实说明只走共享 Key 网关", async (t) => {
    const env = installFakeEnv(undefined);
    t.after(() => env.restore());
    assert.equal(ai.getSharedAiRouterBridge(), null);
    const text = ai.describeCommonAiRoute();
    assert.match(text, /shared-key-only/);
    assert.match(text, /不调用思源内置 AI/);
});

test("SR-ROUTE-07: 正文出域开关关闭时连共享路由都不发起", async (t) => {
    const calls = [];
    const env = installFakeEnv(routerReturning(calls, {ok: true, content: "x"}));
    t.after(() => env.restore());
    const assistant = new ai.AiAssistant(makeTransport(), {enabled: true, shareContent: false});
    await assert.rejects(() => assistant.tidy("正文"), (err) => err.reason === "content-not-allowed");
    assert.equal(calls.length, 0);
});
