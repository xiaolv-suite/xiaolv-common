// T-W2-17：共享 lv-pinyin 迁移 golden 对照 + 降级契约
// 1) 对照迁移前从 tiny-pinyin 适配器抓取的 golden（tests/fixtures/pinyin-golden.json）；
// 2) 记录并验证 kit 的两处有意修正：ü 统一 v→u；字典修正（备 bao→bei、前 qie→qian）；
// 3) 保留导出与降级语义：字典未就绪/加载失败返回 noop，基础中文搜索不受影响。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const {pinyinLv, clipboardCleaner} = require("./.build/entry.cjs");
const golden = require("./fixtures/pinyin-golden.json");
const pinyinDict = require("../public/asset/pinyin-dict.json");

const ADAPTER = () => pinyinLv.createLvPinyinAdapter();

function normalizePinyinText(s) {
    return typeof s === "string" ? s.replace(/v/g, "u") : s;
}

function normalizeAnnotate(annotation) {
    if (!annotation) return annotation;
    return {py: normalizePinyinText(annotation.py), pyi: normalizePinyinText(annotation.pyi)};
}

const CHAR_DICT_FIXES = {备: ["bao", "bei"], 前: ["qie", "qian"]};

function normalizeCharInfos(list) {
    return list.map((item) => {
        const fix = CHAR_DICT_FIXES[item.char];
        const py = fix && item.py === fix[0] ? fix[1] : normalizePinyinText(item.py);
        return {...item, py, initial: py.charAt(0)};
    });
}

function expectedAnnotate(text) {
    const legacy = normalizeAnnotate(golden.annotate[text]);
    if (!legacy) return legacy;
    let py = legacy.py;
    // 迁移前 tiny-pinyin 字典的已知误音修正（kit / pinyin-pro 字典正确）
    py = py.replace(/baofen/g, "beifen").replace(/qiehou/g, "qianhou");
    return {py, pyi: legacy.pyi};
}

const longText = Object.keys(golden.matches).find((k) => k.length > 100);
assert.ok(longText, "golden fixture must include the long text sample");

test("T-W2-17 golden：POLYPHONE_PHRASES 与旧表逐项兼容", () => {
    assert.deepEqual(pinyinLv.POLYPHONE_PHRASES, golden.polyphonePhrases);
    assert.equal(Object.keys(pinyinLv.POLYPHONE_PHRASES).length, 24);
});

test("T-W2-17 golden：annotate 输出对照（ü→u 归一 + 两处旧字典误音修正）", () => {
    const adapter = ADAPTER();
    assert.equal(adapter.capabilities.initials, true);
    assert.equal(adapter.capabilities.fullPinyin, true);
    for (const [key, legacy] of Object.entries(golden.annotate)) {
        if (key === "long80") continue;
        const isAlias = key.startsWith("alias:");
        const text = isAlias ? key.slice(6) : key;
        const actual = adapter.annotate({title: text, alias: isAlias ? "别名" : ""});
        const expected = expectedAnnotate(key);
        assert.deepEqual(actual, expected, `annotate golden mismatch: ${key}`);
    }
    const longAnno = adapter.annotate({title: longText, alias: ""});
    assert.deepEqual(longAnno, expectedAnnotate("long80"));
});

test("T-W2-17 golden：extractCharPinyins 对照（多音词/截断/非汉字）", () => {
    for (const [key, legacy] of Object.entries(golden.extract)) {
        if (key === "long72" || key === "longCjk50") continue;
        const maxMatch = key.match(/^max3:/);
        const cjkMatch = key.match(/^cjk:/);
        const text = key.replace(/^(max3:|cjk:)/, "");
        const maxChars = maxMatch ? 3 : 80;
        if (maxMatch && legacy.length > maxChars) {
            // 旧实现允许词组前瞻越过 maxChars；共享 kit 保证不越界（有意修正）
            const fixed = pinyinLv.extractCharPinyins(text, maxChars);
            assert.ok(fixed.length <= maxChars, `extract must not exceed maxChars: ${key}`);
            continue;
        }
        const actual = pinyinLv.extractCharPinyins(text, maxChars, cjkMatch ? {cjkOnly: true} : undefined);
        assert.deepEqual(actual, normalizeCharInfos(legacy), `extract golden mismatch: ${key}`);
    }
    const long72 = pinyinLv.extractCharPinyins(longText, 72);
    assert.deepEqual(long72, normalizeCharInfos(golden.extract.long72));
    const long50 = pinyinLv.extractCharPinyins(longText, 50, {cjkOnly: true});
    assert.ok(long50.length <= 50, "extract must never exceed maxChars");
    const legacy50 = normalizeCharInfos(golden.extract.longCjk50);
    if (legacy50.length <= 50) {
        assert.deepEqual(long50, legacy50);
    } else {
        // 旧实现词组前瞻越过 maxChars；越界前字符保持一致，超界字符以 kit 截断为准
        assert.deepEqual(long50.slice(0, 48), legacy50.slice(0, 48));
    }
});

test("T-W2-17 golden：findPinyinMatches 区间与旧适配器一致", () => {
    for (const [text, tokens] of Object.entries(golden.matches)) {
        for (const [token, intervals] of Object.entries(tokens)) {
            assert.deepEqual(
                pinyinLv.findPinyinMatches(text, token),
                intervals,
                `match mismatch: ${text.slice(0, 12)} / ${token}`,
            );
        }
    }
});

test("T-W2-17 golden：剪贴板首字母缩写与旧适配器一致", () => {
    for (const [text, initials] of Object.entries(golden.clipboardInitials)) {
        assert.equal(clipboardCleaner.extractChinesePinyinInitials(text), initials, `initials mismatch: ${text}`);
    }
});

test("T-W2-17 降级：字典未注入时适配器退回 noop，基础中文搜索不受影响", () => {
    pinyinLv.setPinyinDict(null);
    try {
        assert.equal(pinyinLv.pinyinReady(), false);
        const adapter = ADAPTER();
        assert.equal(adapter.capabilities.initials, false);
        assert.equal(adapter.capabilities.fullPinyin, false);
        assert.equal(adapter.annotate({title: "常用语", alias: ""}), null);
        assert.deepEqual(adapter.expand(" 常用 "), ["常用"]);
    } finally {
        pinyinLv.setPinyinDict(pinyinDict);
    }
    assert.equal(pinyinLv.pinyinReady(), true);
    assert.ok(ADAPTER().annotate({title: "常用语", alias: ""}));
});

test("T-W2-17 加载：ensurePinyinDict 拉取 asset/pinyin-dict.json，失败静默降级", async (t) => {
    const prevLocation = globalThis.location;
    const prevFetch = globalThis.fetch;
    t.after(() => {
        if (prevLocation === undefined) delete globalThis.location;
        else globalThis.location = prevLocation;
        if (prevFetch === undefined) delete globalThis.fetch;
        else globalThis.fetch = prevFetch;
        pinyinLv.resetPinyinDictLoader();
        pinyinLv.setPinyinDict(pinyinDict);
    });
    globalThis.location = {origin: "http://127.0.0.1:6806"};
    pinyinLv.setPinyinDict(null);
    pinyinLv.resetPinyinDictLoader();

    const seen = [];
    globalThis.fetch = async (url) => {
        seen.push(url);
        return {ok: false, status: 404, async json() { return {}; }};
    };
    assert.equal(await pinyinLv.ensurePinyinDict(), false);
    assert.equal(pinyinLv.pinyinReady(), false);
    assert.equal(pinyinLv.createLvPinyinAdapter().capabilities.initials, false);
    assert.deepEqual(seen, ["http://127.0.0.1:6806/plugins/xiaolv-common/asset/pinyin-dict.json"]);

    pinyinLv.resetPinyinDictLoader();
    globalThis.fetch = async () => ({ok: true, status: 200, async json() { return pinyinDict; }});
    assert.equal(await pinyinLv.ensurePinyinDict(), true);
    assert.equal(pinyinLv.pinyinReady(), true);
    assert.ok(pinyinLv.createLvPinyinAdapter().annotate({title: "常用语", alias: ""}));
});

test("T-W2-17 迁移守卫：tiny-pinyin / pinyin-adapter 已删除，公共资产落位且可打包", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    assert.equal(pkg.dependencies?.["tiny-pinyin"], undefined);
    const plugin = JSON.parse(fs.readFileSync(path.join(root, "plugin.json"), "utf8"));
    assert.ok(!plugin.publish.resources.includes("pinyin-adapter.js"));
    assert.ok(fs.existsSync(path.join(root, "src/libs/core/lv-pinyin.ts")));
    assert.ok(fs.existsSync(path.join(root, "public/asset/pinyin-dict.json")));
    assert.ok(!fs.existsSync(path.join(root, "src/model/pinyin-tiny.ts")));
    const indexSrc = fs.readFileSync(path.join(root, "src/index.ts"), "utf8");
    assert.doesNotMatch(indexSrc, /pinyin-adapter|pinyin-tiny/);
    const webpackSrc = fs.readFileSync(path.join(root, "webpack.config.js"), "utf8");
    assert.match(webpackSrc, /public\/asset\/pinyin-dict\.json/);
    const checkPkg = fs.readFileSync(path.join(root, "scripts/check-package.cjs"), "utf8");
    assert.match(checkPkg, /asset\/pinyin-dict\.json/);
});
