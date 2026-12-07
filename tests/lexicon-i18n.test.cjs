// 词库 i18n 完整性：源码里 tr("lexicon...") 的 key 必须在 zh-CN/en 都有非空文案。
// 直接运行：node --test tests/lexicon-i18n.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const UI_DIR = path.join(ROOT, "src", "ui");
const I18N = {
    "zh-CN": JSON.parse(fs.readFileSync(path.join(ROOT, "src", "i18n", "zh-CN.json"), "utf8")),
    en: JSON.parse(fs.readFileSync(path.join(ROOT, "src", "i18n", "en.json"), "utf8")),
};

function collectLexiconKeys() {
    const keys = new Set();
    for (const file of fs.readdirSync(UI_DIR)) {
        if (!file.endsWith(".ts")) continue;
        const text = fs.readFileSync(path.join(UI_DIR, file), "utf8");
        for (const match of text.matchAll(/\btr\(\s*["'](lexicon[A-Za-z0-9_]+)["']/g)) {
            keys.add(match[1]);
        }
    }
    return [...keys].sort();
}

test("词库 tr(lexicon...) key 在 zh-CN 与 en 都有非空文案，不能回退成 raw key", () => {
    const keys = collectLexiconKeys();
    assert.ok(keys.length > 20, `应收集到词库 key，实际 ${keys.length}`);
    for (const locale of Object.keys(I18N)) {
        for (const key of keys) {
            const value = I18N[locale][key];
            assert.equal(typeof value, "string", `${locale} 缺少词库 key: ${key}`);
            assert.ok(value.trim().length > 0, `${locale} 的词库 key 为空: ${key}`);
            assert.notEqual(value, key, `${locale} 的 ${key} 仍是 raw key`);
        }
    }
});

test("词库新建/导入按钮不再暴露 raw key", () => {
    for (const key of ["lexiconNew", "lexiconNewTerm", "lexiconNewPhrase", "lexiconNewFromClipboard", "lexiconImport"]) {
        for (const locale of Object.keys(I18N)) {
            assert.ok(I18N[locale][key], `${locale} 缺少 ${key}`);
            assert.notEqual(I18N[locale][key], key);
        }
    }
});
