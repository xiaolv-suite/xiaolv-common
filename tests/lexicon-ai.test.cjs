// 个人词库 AI 提名服务单测（Batch 1 · Line D）
// 直接用 esbuild 打包单文件服务，避免依赖 tests/entry.ts（该入口由其他批次维护）。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const esbuild = require("esbuild");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "xlc-lexicon-ai-"));
const outfile = path.join(tmp, "lexicon-ai.cjs");
esbuild.buildSync({
    entryPoints: [path.join(__dirname, "..", "src", "service", "lexicon-ai.ts")],
    outfile,
    bundle: true,
    format: "cjs",
    platform: "node",
    target: "node18",
    logLevel: "silent",
});
const ai = require(outfile);
process.on("exit", () => {
    try { fs.rmSync(tmp, {recursive: true, force: true}); } catch { /* ignore */ }
});

const settings = {enabled: true, shareContent: true};
const input = {
    scope: "note",
    noteTitle: "江苏新能源项目周会",
    text: "周会讨论了源网荷储二期、绿电交易与容量电价；联系人 13800138000，邮箱 test@example.com。",
};

function fakeGenerator(raw, calls = []) {
    return async (prompt, signal) => {
        calls.push({prompt, signal});
        return raw;
    };
}

function validRaw(extra = "") {
    return "```json\n" + JSON.stringify([
        {
            text: "绿证交易",
            kind: "term",
            shortcode: ":LZJY ",
            aliases: ["绿证", "GEC", "绿证"],
            category: "行业/新能源",
            tags: ["术语"],
            confidence: 0.92,
            reason: "第 3 段",
            body: "可再生能源绿色电力证书的买卖与核销。",
        },
        {
            text: "会议纪要开头",
            kind: "phrase",
            shortcode: "hyjy",
            aliases: "会议模板",
            category: "会议",
            tags: [],
            confidence: 1.4,
            reason: "第 6 段",
            body: "会议主题：\n时间：",
        },
        {text: "", kind: "term"},
    ]) + "\n```" + extra;
}

test("门禁：未启用时不请求生成器", async () => {
    const calls = [];
    const service = new ai.LexiconAiService({enabled: false, shareContent: true}, fakeGenerator(validRaw(), calls));
    await assert.rejects(() => service.suggest(input), (err) => err.reason === "disabled");
    assert.equal(calls.length, 0);
});

test("门禁：未允许正文出域时不请求生成器", async () => {
    const calls = [];
    const service = new ai.LexiconAiService({enabled: true, shareContent: false}, fakeGenerator(validRaw(), calls));
    await assert.rejects(() => service.suggest(input), (err) => err.reason === "content-not-allowed");
    assert.equal(calls.length, 0);
});

test("脱敏：手机、邮箱、身份证、银行卡在发送前替换", () => {
    const text = "电话 13800138000，邮箱 a.b+c@example.co，证件 11010519491231002X，卡号 4111 1111 1111 1111。";
    const preview = ai.previewLexiconAiInput({scope: "note", text});
    assert.equal(preview.redactions.phone, 1);
    assert.equal(preview.redactions.email, 1);
    assert.equal(preview.redactions.idCard, 1);
    assert.equal(preview.redactions.bankCard, 1);
    assert.match(preview.text, /【手机号】/);
    assert.match(preview.text, /【邮箱】/);
    assert.match(preview.text, /【证件号】/);
    assert.match(preview.text, /【银行卡】/);
    assert.doesNotMatch(preview.text, /13800138000/);
    assert.doesNotMatch(preview.text, /a\.b\+c@example\.co/);
    assert.doesNotMatch(preview.text, /4111/);
});

test("脱敏后的文本进入 prompt，原文中的 PII 不出域", async () => {
    const calls = [];
    const service = new ai.LexiconAiService(settings, fakeGenerator(validRaw(), calls));
    const result = await service.suggest({
        scope: "note",
        noteTitle: "客户沟通",
        text: "联系人 13800138000，邮箱 test@example.com，讨论绿证交易。",
    });
    assert.equal(calls.length, 1);
    const prompt = calls[0].prompt;
    assert.match(prompt, /【手机号】/);
    assert.match(prompt, /【邮箱】/);
    assert.doesNotMatch(prompt, /13800138000/);
    assert.doesNotMatch(prompt, /test@example\.com/);
    assert.equal(result.preview.redactions.phone, 1);
    assert.equal(result.preview.redactions.email, 1);
});

test("范围字段也脱敏：noteTitle/topic 中的手机号与邮箱不进入 prompt", async () => {
    const calls = [];
    const service = new ai.LexiconAiService(settings, fakeGenerator(validRaw(), calls));
    await service.suggest({
        scope: "topic",
        noteTitle: "客户 13800138000",
        topic: "test@example.com 项目",
        text: "13800138000",
    });
    const prompt = calls[0].prompt;
    assert.doesNotMatch(prompt, /13800138000/);
    assert.doesNotMatch(prompt, /test@example\.com/);
    assert.match(prompt, /【手机号】/);
    assert.match(prompt, /【邮箱】/);
});

test("超长：超过 4000 字直接拒绝，不请求", async () => {
    const calls = [];
    const service = new ai.LexiconAiService(settings, fakeGenerator(validRaw(), calls));
    const preview = ai.previewLexiconAiInput({scope: "note", text: "字".repeat(4001)});
    assert.equal(preview.truncated, true);
    assert.equal(preview.text.length, 4000);
    await assert.rejects(() => service.suggest({scope: "note", text: "字".repeat(4001)}), (err) => err.reason === "content-too-long");
    assert.equal(calls.length, 0);
});

test("门禁：外部 guard 抛错时不请求生成器", async () => {
    const calls = [];
    let guarded = 0;
    const service = new ai.LexiconAiService(settings, fakeGenerator(validRaw(), calls), () => {
        guarded += 1;
        throw new Error("AI 通道被策略拦截");
    });
    await assert.rejects(() => service.suggest(input), (err) => err.reason === "blocked");
    assert.equal(guarded, 1);
    assert.equal(calls.length, 0);
});

test("解析：围栏 JSON、简码规范化、别名去重、置信度截断、空候选过滤", async () => {
    const service = new ai.LexiconAiService(settings, fakeGenerator(validRaw()));
    const result = await service.suggest(input);
    assert.equal(result.candidates.length, 2);
    const term = result.candidates[0];
    assert.equal(term.text, "绿证交易");
    assert.equal(term.shortcode, "lzjy");
    assert.deepEqual(term.aliases, ["绿证", "GEC"]);
    assert.equal(term.confidence, 0.92);
    const phrase = result.candidates[1];
    assert.equal(phrase.kind, "phrase");
    assert.deepEqual(phrase.aliases, ["会议模板"]);
    assert.equal(phrase.confidence, 1);
    assert.equal(phrase.tags.length, 0);
});

test("解析失败与空响应：诚实报错", async () => {
    const bad = new ai.LexiconAiService(settings, fakeGenerator("抱歉，我无法完成。"));
    await assert.rejects(() => bad.suggest(input), (err) => err.reason === "parse");
    const empty = new ai.LexiconAiService(settings, fakeGenerator("   "));
    await assert.rejects(() => empty.suggest(input), (err) => err.reason === "empty-response");
});

test("取消：已 abort 的 signal 不请求；生成器抛 AbortError 映射为 cancelled", async () => {
    const calls = [];
    const service = new ai.LexiconAiService(settings, fakeGenerator(validRaw(), calls));
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(() => service.suggest(input, {signal: controller.signal}), (err) => err.reason === "cancelled");
    assert.equal(calls.length, 0);

    const aborting = new ai.LexiconAiService(settings, async () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        throw err;
    });
    await assert.rejects(() => aborting.suggest(input), (err) => err.reason === "cancelled");
});

test("查重状态由注入函数标记，服务本身不判断写入", async () => {
    const service = new ai.LexiconAiService(settings, fakeGenerator(validRaw()));
    const seen = [];
    const result = await service.suggest(input, {
        dedupe: (draft) => {
            seen.push(draft.text);
            if (draft.text === "绿证交易") return {status: "existing", existingTitle: "绿证交易"};
            if (draft.text === "会议纪要开头") return {status: "alias", existingTitle: "会议模板"};
            return {status: "new"};
        },
    });
    assert.deepEqual(seen, ["绿证交易", "会议纪要开头"]);
    assert.equal(result.candidates[0].dedupe.status, "existing");
    assert.equal(result.candidates[1].dedupe.status, "alias");
});

test("候选上限：maxCandidates 截断到 1..20", async () => {
    const service = new ai.LexiconAiService(settings, fakeGenerator(validRaw()));
    const one = await service.suggest(input, {maxCandidates: 1});
    assert.equal(one.candidates.length, 1);
    const zero = await service.suggest(input, {maxCandidates: 0});
    assert.equal(zero.candidates.length, 1);
    const huge = await service.suggest(input, {maxCandidates: 999});
    assert.equal(huge.candidates.length, 2);
});

test("将写入预览：分类前缀、标题简码、元信息行与正文", () => {
    const md = ai.buildLexiconCandidateMarkdown({
        text: "绿证交易",
        kind: "term",
        shortcode: "lzjy",
        aliases: ["绿证", "GEC"],
        category: "行业/新能源",
        tags: ["术语"],
        confidence: 0.9,
        reason: "",
        body: "可再生能源绿色电力证书的买卖与核销。",
    });
    assert.match(md, /^## 绿证交易 :lzjy/m);
    assert.match(md, /分类: 词库\/词条\/行业\/新能源/);
    assert.match(md, /别名: 绿证, GEC/);
    assert.match(md, /标签: #术语#/);
    assert.match(md, /可再生能源绿色电力证书/);

    const phrase = ai.buildLexiconCandidateMarkdown({
        text: "会议纪要开头",
        kind: "phrase",
        shortcode: "",
        aliases: [],
        category: "",
        tags: [],
        confidence: 0.8,
        reason: "",
        body: "",
    });
    assert.match(phrase, /分类: 词库\/短语/);
    assert.match(phrase, /标签: #常用语#/);
    assert.match(phrase, /待补充一句话释义/);
});

test("prompt 版本与范围可读", async () => {
    const calls = [];
    const service = new ai.LexiconAiService(settings, fakeGenerator(validRaw(), calls));
    await service.suggest({scope: "topic", topic: "储能项目", text: "储能项目周会"});
    assert.match(calls[0].prompt, /prompt v1/);
    assert.match(calls[0].prompt, /按主题：储能项目/);
});
