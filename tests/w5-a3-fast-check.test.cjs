"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fc = require("fast-check");
const { clipboardCleaner, espanso } = require("./.build/entry.cjs");

/**
 * W5-A3b fast-check 属性回归（固定 seed，可复现）：
 * - 剪贴板工具（clipboard-cleaner）：Base64/URL 编解码往返、追踪参数剥离幂等、JSON 格式化边界、不可见字符清理
 * - YAML 解析边界（espanso 导入）：任意输入不抛异常、JSON 子集合法 YAML 映射守恒、非法/超限 fail-closed
 */
const FC_SEED = 20261231;
const FC_RUNS = 150;
const FC_OPTS = { seed: FC_SEED, numRuns: FC_RUNS };

// 合法 Unicode 标量值（排除代理区，避免 TextEncoder/Buffer 替换字符导致往返不等）
const scalarStringArb = fc
    .array(
        fc.oneof(
            fc.integer({ min: 0x20, max: 0xd7ff }),
            fc.integer({ min: 0xe000, max: 0xfffd }),
        ),
        { maxLength: 40 },
    )
    .map((codePoints) => String.fromCodePoint(...codePoints));

const plainTextArb = fc.stringMatching(/^[A-Za-z0-9 _.,;:/@#&?=+-]{0,60}$/);

test("W5-A3b common 剪贴板：Base64 编解码往返，畸形输入返回 ok=false 且不抛异常", () => {
    fc.assert(
        fc.property(scalarStringArb, (text) => {
            const encoded = clipboardCleaner.encodeBase64(text);
            const decoded = clipboardCleaner.decodeBase64(encoded);
            assert.equal(decoded.ok, true);
            assert.equal(decoded.result, text);
        }),
        FC_OPTS,
    );
    fc.assert(
        fc.property(fc.string({ maxLength: 80 }), (raw) => {
            const decoded = clipboardCleaner.decodeBase64(raw);
            assert.equal(typeof decoded.ok, "boolean");
            assert.equal(typeof decoded.result, "string");
            if (!decoded.ok) assert.equal(decoded.result, raw);
        }),
        FC_OPTS,
    );
    assert.deepEqual(clipboardCleaner.decodeBase64(""), { result: "", ok: true });
    assert.equal(clipboardCleaner.decodeBase64("%%%%").ok, false);
});

test("W5-A3b common 剪贴板：URL 编解码往返、追踪参数剥离幂等、非法编码 fail-closed", () => {
    fc.assert(
        fc.property(scalarStringArb, fc.boolean(), (text, component) => {
            const encoded = clipboardCleaner.encodeUrlText(text, component);
            const decoded = clipboardCleaner.decodeUrlText(encoded, component);
            assert.equal(decoded.ok, true);
            assert.equal(decoded.result, text);
        }),
        FC_OPTS,
    );
    fc.assert(
        fc.property(fc.string({ maxLength: 40 }), (raw) => {
            const decoded = clipboardCleaner.decodeUrlText(raw, true);
            assert.equal(typeof decoded.ok, "boolean");
            if (!decoded.ok) assert.equal(decoded.result, raw);
        }),
        FC_OPTS,
    );
    assert.equal(clipboardCleaner.decodeUrlText("%E0%A4%A", true).ok, false);

    fc.assert(
        fc.property(fc.stringMatching(/^[a-z0-9/_-]{1,24}$/), (slug) => {
            const base = `https://example.com/${slug}?ref=abc`;
            const dirty = `${base}&utm_source=test&utm_medium=cpc&fbclid=xyz`;
            const cleaned = clipboardCleaner.stripUrlTrackingParams(dirty);
            assert.equal(cleaned.cleanedCount >= 3, true);
            assert.equal(cleaned.result.includes("utm_source"), false);
            assert.equal(cleaned.result.includes("fbclid"), false);
            const again = clipboardCleaner.stripUrlTrackingParams(cleaned.result);
            assert.equal(again.cleanedCount, 0);
            assert.equal(again.result, cleaned.result);
        }),
        FC_OPTS,
    );
    assert.deepEqual(clipboardCleaner.stripUrlTrackingParams("纯文本没有链接"), { result: "纯文本没有链接", cleanedCount: 0 });
});

test("W5-A3b common 剪贴板：JSON 格式化/紧凑化边界与不可见字符清理", () => {
    const primitiveArb = fc.oneof(
        fc.integer({ min: -10000, max: 10000 }),
        fc.string({ maxLength: 20 }),
        fc.boolean(),
        fc.constant(null),
    );
    const jsonArb = fc.oneof(
        fc.dictionary(fc.stringMatching(/^[a-z][a-z0-9_]{0,8}$/), primitiveArb, { maxKeys: 5 }),
        fc.array(primitiveArb, { maxLength: 6 }),
    );
    fc.assert(
        fc.property(jsonArb, fc.boolean(), (value, pretty) => {
            const plain = JSON.parse(JSON.stringify(value));
            const source = pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value);
            const formatted = clipboardCleaner.formatJsonText(source);
            assert.equal(formatted.formatted, true);
            assert.deepEqual(JSON.parse(formatted.result), plain);
            const compacted = clipboardCleaner.compactJsonText(formatted.result);
            assert.equal(compacted.compacted, true);
            assert.deepEqual(JSON.parse(compacted.result), plain);
            assert.equal(compacted.result.includes("\n"), false);
        }),
        FC_OPTS,
    );
    fc.assert(
        fc.property(fc.string({ maxLength: 60 }), (raw) => {
            const formatted = clipboardCleaner.formatJsonText(raw);
            assert.equal(typeof formatted.result, "string");
            assert.equal(typeof formatted.formatted, "boolean");
            if (!formatted.formatted) assert.equal(formatted.result, raw);
            else assert.doesNotThrow(() => JSON.parse(formatted.result));
        }),
        FC_OPTS,
    );

    const invisiblePool = ["\u200B", "\u200C", "\u200D", "\uFEFF", "\u200E", "\u200F", "\u202A", "\u2060", "\u00AD"];
    fc.assert(
        fc.property(
            plainTextArb,
            fc.array(fc.constantFrom(...invisiblePool), { maxLength: 10 }),
            (cleanText, invisible) => {
                const dirty = cleanText + invisible.join("");
                const cleaned = clipboardCleaner.stripInvisibleCharacters(dirty);
                assert.equal(cleaned.count, invisible.length);
                assert.equal(cleaned.result, cleanText);
                const again = clipboardCleaner.stripInvisibleCharacters(cleaned.result);
                assert.equal(again.count, 0);
                assert.equal(again.result, cleaned.result);
            },
        ),
        FC_OPTS,
    );
});

test("W5-A3b common YAML：parseEspansoYaml 合法 JSON 子集 YAML 映射守恒，任意/非法输入不抛异常", () => {
    fc.assert(
        fc.property(fc.string({ maxLength: 160 }), (raw) => {
            const result = espanso.parseEspansoYaml(raw, 1700000000000);
            assert.ok(Array.isArray(result.items));
            assert.ok(Array.isArray(result.issues));
            if (result.items.length === 0) assert.ok(result.issues.length >= 1);
        }),
        FC_OPTS,
    );

    const safeLine = fc.stringMatching(/^[A-Za-z0-9 _.,;:/@#&?=+-]{1,24}$/);
    fc.assert(
        fc.property(
            fc.array(fc.record({ trigger: safeLine, replace: safeLine }), { maxLength: 5 }),
            (matches) => {
                const now = 1700000000000;
                const yaml = JSON.stringify({ matches });
                const result = espanso.parseEspansoYaml(yaml, now);
                if (matches.length === 0) {
                    assert.deepEqual(result.items, []);
                    assert.ok(result.issues.length >= 1, "empty matches list must report an issue");
                    return;
                }
                assert.equal(result.issues.length, 0);
                assert.equal(result.items.length, matches.length);
                result.items.forEach((item, index) => {
                    const match = matches[index];
                    assert.equal(item.alias, match.trigger);
                    assert.equal(item.id, espanso.espansoLogicalId(match.trigger));
                    assert.equal(item.createdAt, now);
                    assert.equal(item.updatedAt, now);
                    assert.ok(item.tags.includes("espanso"));
                    assert.equal(item.kramdown, match.replace);
                });
                const again = espanso.parseEspansoYaml(yaml, now);
                assert.deepEqual(again, result, "parse must be deterministic");
            },
        ),
        FC_OPTS,
    );

    for (const malformed of ["matches: [", "[]", "- a\n- b", "foo: bar"]) {
        const result = espanso.parseEspansoYaml(malformed, 1700000000000);
        assert.deepEqual(result.items, []);
        assert.ok(result.issues.length >= 1, `expected issues for ${JSON.stringify(malformed)}`);
    }
    for (const nonString of [null, undefined, 42, {}]) {
        const result = espanso.parseEspansoYaml(nonString, 1700000000000);
        assert.deepEqual(result.items, []);
        assert.ok(result.issues.length >= 1);
    }
    const oversized = "a".repeat(espanso.ESPANSO_MAX_YAML_BYTES + 1);
    const tooLarge = espanso.parseEspansoYaml(oversized, 1700000000000);
    assert.deepEqual(tooLarge.items, []);
    assert.match(tooLarge.issues.join(" "), /limit|too large/i);
});
