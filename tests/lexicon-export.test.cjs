"use strict";

// Batch 1C · 个人词库导出适配器黄金测试
// 本文件自带 esbuild 小包，避免修改 tests/entry.ts / run-tests.cjs 的共享入口。

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const esbuild = require("esbuild");

const root = path.resolve(__dirname, "..");
const outfile = path.join(__dirname, ".build", "lexicon-export.test-bundle.cjs");
fs.mkdirSync(path.dirname(outfile), {recursive: true});
esbuild.buildSync({
    entryPoints: [path.join(root, "src", "service", "lexicon-export", "index.ts")],
    outfile,
    bundle: true,
    format: "cjs",
    platform: "node",
    target: "node18",
    logLevel: "warning",
});
const api = require(outfile);

const NOW = "2026-12-06T12:00:00+08:00";
const TERM_A = {
    id: "t1", kind: "term", title: "思源笔记", code: "sybj", aliases: ["SiYuan", "思源"],
    category: "工具", tags: ["笔记"], usage: 5, status: "approved", updatedAt: 1,
};
const TERM_SPECIAL = {
    id: "t2", kind: "term", title: "A&B <tag> \"quote\" 'apos'", code: "ab",
    category: "特殊", tags: [], status: "approved", updatedAt: 2,
};
const PHRASE_ONE_LINE = {
    id: "p1", kind: "phrase", title: "收到回复", body: "收到，马上处理。", code: "sd",
    category: "沟通", tags: ["常用"], status: "approved", updatedAt: 3,
};
const PHRASE_MULTI = {
    id: "p2", kind: "phrase", title: "会议开场", body: "大家好：\n今天讨论三件事。", code: "hykc",
    category: "会议", tags: [], status: "approved", updatedAt: 4,
};
const DRAFT = {
    id: "d1", kind: "term", title: "草稿词条", code: "cg", status: "draft", updatedAt: 5,
};
const PENDING = {
    id: "q1", kind: "term", title: "待审核词条", code: "dsh", status: "pending", updatedAt: 6,
};
const FIXTURE = [TERM_A, TERM_SPECIAL, PHRASE_ONE_LINE, PHRASE_MULTI, DRAFT, PENDING];
const OPTIONS = {now: NOW};

test("SHA-256 标准向量与浏览器兼容纯函数", () => {
    assert.equal(api.sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    assert.equal(api.sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert.equal(api.sha256Hex("小驴常用"), api.sha256Hex("小驴常用"));
});

test("默认只导出已审核条目，draft/pending 被排除，排序稳定，includePhrases 可关", () => {
    const selected = api.selectExportEntries(FIXTURE, OPTIONS);
    assert.deepEqual(selected.map((entry) => entry.id), ["t1", "t2", "p2", "p1"]);
    const termsOnly = api.selectExportEntries(FIXTURE, {...OPTIONS, includePhrases: false});
    assert.deepEqual(termsOnly.map((entry) => entry.id), ["t1", "t2"]);
    assert.equal(api.selectExportEntries([], OPTIONS).length, 0);
});

test("Rime 黄金输出：YAML 头、权重、多行短语跳过与警告", () => {
    const out = api.exportLexicon("rime", FIXTURE, OPTIONS);
    assert.equal(out.target, "rime");
    assert.equal(out.count, 3);
    assert.equal(out.skippedCount, 1);
    assert.equal(out.filename, "personal_lexicon.dict.yaml");
    assert.equal(out.mimeType, "text/yaml");
    assert.equal(out.text, [
        "# 个人词库 · Rime 词库",
        "# 生成于 2026-12-06 · 只含已审核条目",
        "---",
        "name: personal_lexicon",
        'version: "1"',
        "sort: by_weight",
        "columns:",
        "  - text",
        "  - code",
        "  - weight",
        "...",
        "思源笔记\tsybj\t105",
        "A&B <tag> \"quote\" 'apos'\tab\t100",
        "收到，马上处理。\tsd\t100",
        "# 已跳过 1 条多行短语：会议开场",
    ].join("\n"));
    assert.match(out.warnings[0], /多行短语/);
    assert.match(out.footHint, /重新部署/);
});

test("TypeFree Android 复用 Rime 格式但词库名独立", () => {
    const out = api.exportLexicon("typefree-android", FIXTURE, OPTIONS);
    assert.equal(out.target, "typefree-android");
    assert.equal(out.count, 3);
    assert.match(out.text, /name: typefree_lexicon/);
    assert.equal(out.filename, "typefree_lexicon.dict.yaml");
    assert.equal(out.footHint.includes("Rime"), true);
});

test("搜狗黄金输出：缩写,1=内容，多行压平并提醒", () => {
    const out = api.exportLexicon("sogou", FIXTURE, OPTIONS);
    assert.equal(out.count, 4);
    assert.equal(out.skippedCount, 0);
    assert.equal(out.filename, "sogou-phrases.txt");
    assert.equal(out.text, [
        "# 搜狗自定义短语",
        "# 缩写,排序=内容 · 2026-12-06",
        "sybj,1=思源笔记",
        "ab,1=A&B <tag> \"quote\" 'apos'",
        "hykc,1=大家好： 今天讨论三件事。",
        "sd,1=收到，马上处理。",
    ].join("\n"));
    assert.match(out.warnings[0], /压成一行/);
});

test("豆包黄金输出：匹配码,=短语、500 条与 5000 字上限告警", () => {
    const out = api.exportLexicon("doubao", FIXTURE, OPTIONS);
    assert.equal(out.count, 4);
    assert.match(out.text, /^# 豆包常用语模板（匹配码,=短语）/);
    assert.match(out.text, /\nsybj,=思源笔记/);
    assert.match(out.text, /\nhykc,=大家好： 今天讨论三件事。/);
    assert.equal(out.warnings.length, 1, "压平提醒");

    const many = Array.from({length: 501}, (_, index) => ({
        id: `m${index}`, kind: "term", title: `词条${index}`, code: `c${index}`, status: "approved",
    }));
    const overflow = api.exportLexicon("doubao", many, OPTIONS);
    assert.equal(overflow.count, 501);
    assert.match(overflow.warnings.join(" "), /超过官方常用语约 500 条上限/);

    const long = api.exportLexicon("doubao", [{
        id: "long", kind: "phrase", title: "超长", body: "字".repeat(5001), code: "long", status: "approved",
    }], OPTIONS);
    assert.match(long.warnings.join(" "), /超过单条 5000 字上限/);
});

test("Apple plist 黄金输出：五个 XML 字符严格转义且保留换行", () => {
    const out = api.exportLexicon("apple", FIXTURE, OPTIONS);
    assert.equal(out.count, 4);
    assert.equal(out.mimeType, "application/xml");
    assert.match(out.text, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    assert.match(out.text, /<key>replace<\/key><string>ab<\/string>/);
    assert.match(out.text, /A&amp;B &lt;tag&gt; &quot;quote&quot; &apos;apos&apos;/);
    assert.match(out.text, /大家好：\n今天讨论三件事。/);
    assert.match(out.warnings[0], /没有官方文件导入/);
});

test("TypeFree macOS：只出词条文本，不带简码与短语", () => {
    const out = api.exportLexicon("typefree-macos", FIXTURE, OPTIONS);
    assert.equal(out.count, 2);
    assert.equal(out.text.includes("sybj"), false);
    assert.equal(out.text.includes("收到，马上处理。"), false);
    assert.match(out.text, /思源笔记/);
    assert.match(out.text, /A&B <tag> "quote" 'apos'/);
    assert.match(out.warnings[0], /AI 语音输入/);
});

test("增量清单：基线内未变项不重复，新增/变更项才输出并可复制", () => {
    const baseline = {
        exportedAt: "2026-12-01T09:30:00+08:00",
        fingerprints: {
            [TERM_A.id]: api.entryFingerprint(TERM_A),
        },
    };
    const out = api.exportLexicon("delta", FIXTURE, {...OPTIONS, baseline});
    assert.equal(out.target, "delta");
    assert.equal(out.count, 3);
    assert.equal(out.text.includes("思源笔记"), false);
    assert.match(out.text, /\+ 词条 {2}A&B/);
    assert.match(out.text, /\+ 短语 {2}会议开场/);
    assert.match(out.text, /\nab,=A&B <tag> "quote" 'apos'/);
    assert.match(out.text, /自 2026-12-01T09:30:00\+08:00 起/);
    assert.match(out.warnings[0], /没有批量导入接口/);
});

test("静态快照：schema/版本/校验和稳定，不含账号或剪贴板敏感字段", () => {
    const out = api.exportLexicon("snapshot", FIXTURE, OPTIONS);
    assert.equal(out.target, "snapshot");
    assert.equal(out.mimeType, "application/json");
    assert.equal(out.filename, "personal-lexicon.snapshot.json");
    const data = JSON.parse(out.text);
    assert.equal(data.schema, "xlc-lexicon/1");
    assert.equal(data.generatedAt, "2026-12-06T04:00:00.000Z");
    assert.equal(data.items.length, 4);
    assert.match(data.checksum, /^[0-9a-f]{64}$/);
    const {checksum, ...payload} = data;
    assert.equal(checksum, api.sha256Hex(JSON.stringify(payload)));
    assert.equal(data.items[0].kind, "term");
    assert.equal(data.items[0].category, "词库/词条/工具");
    assert.deepEqual(data.items[0].aliases, ["SiYuan", "思源"]);
    assert.equal(data.items[0].weight, 105);
    const lowered = out.text.toLowerCase();
    assert.equal(lowered.includes("token"), false);
    assert.equal(lowered.includes("clipboard"), false);
    assert.equal(lowered.includes("password"), false);
});

test("导出简码统一去掉前导冒号（防止 :gzfp 泄漏到输入法）", () => {
    const colonEntry = {
        id: "colon-1", kind: "term", title: "工作复盘", code: ":gzfp",
        category: "工作方法", tags: ["术语"], status: "approved", updatedAt: 10,
    };
    for (const target of ["rime", "sogou", "doubao", "apple", "typefree-android", "typefree-macos", "delta", "snapshot"]) {
        const out = api.exportLexicon(target, [colonEntry], {now: NOW, includePhrases: true});
        assert.equal(out.text.includes(":gzfp"), false, `${target} 不得导出前导冒号简码`);
    }
    const rime = api.exportLexicon("rime", [colonEntry], {now: NOW});
    assert.match(rime.text, /工作复盘\tgzfp\t/);
    const sogou = api.exportLexicon("sogou", [colonEntry], {now: NOW});
    assert.match(sogou.text, /^gzfp,1=工作复盘$/m);
    const snapshot = JSON.parse(api.exportLexicon("snapshot", [colonEntry], {now: NOW}).text);
    assert.equal(snapshot.items[0].pinyin, "gzfp");
});

test("空词库与非法目标不崩溃", () => {
    for (const target of ["rime", "sogou", "doubao", "apple", "typefree-android", "typefree-macos", "delta", "snapshot"]) {
        const out = api.exportLexicon(target, [], OPTIONS);
        assert.equal(out.count, 0);
        assert.equal(typeof out.text, "string");
        assert.ok(out.text.length > 0);
    }
    assert.throws(() => api.exportLexicon("unknown", [], OPTIONS), /unsupported lexicon export target/);
});
