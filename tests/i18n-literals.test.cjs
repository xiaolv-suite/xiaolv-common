"use strict";

/**
 * WP4 i18n 字面量门禁契约（topic#158）：
 * - 扫描口径：仅含汉字的字符串/模板字面量；排除注释、console.* 日志实参、完整 URL、
 *   纯符号/数字/ASCII/emoji、正则字面量、测试/共享 kit/模型/内核路径；
 * - 基线快照 tests/fixtures/i18n-literals-baseline.json 只降不增：当前任一文件或总数
 *   超过基线即失败；下降允许（可用 --write-baseline 下调基线）。
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const scanner = require(path.join(root, "scripts", "check-i18n-literals.cjs"));
const baselinePath = path.join(root, scanner.DEFAULT_BASELINE_REL);
const baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8"));

test("i18n-literals 词法口径：注释/console/URL/纯符号/正则不计，字符串/模板/对象键按节点计数", () => {
    const fixture = [
        '// 行注释 "中文"',
        "/* 块注释 '中文' */",
        'const a = "中文甲"; // 尾注释中文',
        "const b = '中文乙';",
        'console.log("日志中文", `模板日志${"内部中文"}`);',
        'console.warn(foo("嵌套日志中文"));',
        'console["warn"]("属性日志中文");',
        'const u = "https://example.com/中文路径";',
        'const p = "★ ✕ +";',
        'const tpl = `你好 ${cond ? "世界" : "x"} 结束`;',
        `const re = /["'中文]/g;`,
        "const re2 = /https?:\\/\\/中文/g;",
        'const obj = { "键中文": 1 };',
    ].join("\n");
    const result = scanner.scanSource(fixture, "fixture.ts");
    assert.equal(result.count, 5, JSON.stringify(result.occurrences, null, 2));
    assert.deepEqual(
        result.occurrences.map((item) => item.text),
        ["中文甲", "中文乙", "世界", "你好 结束", "键中文"],
    );
    assert.deepEqual(result.occurrences.map((item) => item.kind), [
        "string", "string", "string", "template", "string",
    ]);
});

test("i18n-literals 基线门禁：当前仓库不超基线（只降不增）", () => {
    assert.equal(Array.isArray(baseline.exemptRules), true);
    assert.deepEqual(baseline.scanRoots, scanner.SCAN_ROOTS);
    const current = scanner.scanRepository(root);
    const result = scanner.compareWithBaseline(current, baseline);
    assert.equal(result.ok, true, JSON.stringify(result.violations, null, 2));
    assert.ok(current.total <= baseline.total, `当前 ${current.total} > 基线 ${baseline.total}`);
    for (const [file, count] of Object.entries(current.files)) {
        assert.ok(
            count <= (baseline.files[file] ?? 0),
            `${file} 当前 ${count} > 基线 ${baseline.files[file] ?? 0}`,
        );
    }
});

test("i18n-literals 门禁对新增/增长失败、对下降通过", () => {
    const current = scanner.scanRepository(root);
    const target = Object.keys(current.files).find((file) => file === "src/ui/dialog.ts") || Object.keys(current.files)[0];
    assert.ok(target, "扫描结果应至少包含一个文件");

    const increased = JSON.parse(JSON.stringify(current));
    increased.files[target] += 1;
    increased.total += 1;
    const increasedResult = scanner.compareWithBaseline(increased, baseline);
    assert.equal(increasedResult.ok, false);
    assert.ok(increasedResult.violations.some((v) => v.kind === "literal-increase" && v.file === target && v.delta === 1));
    assert.ok(increasedResult.violations.some((v) => v.kind === "total-increase"));

    const newFile = JSON.parse(JSON.stringify(current));
    newFile.files["src/ui/new-unregistered-file.ts"] = 1;
    newFile.total += 1;
    const newFileResult = scanner.compareWithBaseline(newFile, baseline);
    assert.equal(newFileResult.ok, false);
    assert.ok(newFileResult.violations.some((v) => v.kind === "new-file-literals" && v.file === "src/ui/new-unregistered-file.ts"));

    const lowered = JSON.parse(JSON.stringify(current));
    lowered.files[target] -= 1;
    lowered.total -= 1;
    const loweredResult = scanner.compareWithBaseline(lowered, baseline);
    assert.equal(loweredResult.ok, true);
    assert.equal(loweredResult.totalDelta, -1);
});
