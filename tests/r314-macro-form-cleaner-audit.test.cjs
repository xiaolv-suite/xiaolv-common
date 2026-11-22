"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    placeholders,
    variables,
    variableForm,
    clipboardCleaner,
} = require("./.build/entry.cjs");

const {applyPlaceholders, formatLocalDate} = placeholders;
const {
    listAskFields,
    parseAskField,
    expandAsks,
    extractCursorPosition,
    stripCursorToken,
    hasCursorToken,
    hasDynamicMacros,
} = variables;
const {renderLivePreviewText} = variableForm;
const {
    stripInvisibleCharacters,
    mergeSoftLinebreaks,
    compactWhitespaceAndLines,
    cleanClipboardText,
    tsvToMarkdownTable,
    stripUrlTrackingParams,
    formatPanguSpacing,
} = clipboardCleaner;

const FIXED_DATE = new Date("2026-11-21T13:30:00+08:00");

test("专项 1 · 动态宏求值：日期算术与自定义格式化求值精确性", () => {
    // 基础日期与时间
    const d1 = applyPlaceholders("{{xlc:date}}", FIXED_DATE, true);
    assert.equal(d1, "2026-11-21");

    // 中文自然语言日期偏移
    const dTomorrow = applyPlaceholders("{{xlc:date|明天}}", FIXED_DATE, true);
    assert.equal(dTomorrow, "2026-11-22");

    const dYesterday = applyPlaceholders("{{xlc:date|昨天}}", FIXED_DATE, true);
    assert.equal(dYesterday, "2026-11-20");

    // 相对偏移
    const dPlus3 = applyPlaceholders("{{xlc:date|+3d}}", FIXED_DATE, true);
    assert.equal(dPlus3, "2026-11-24");

    // 自定义格式化
    const dFmt = applyPlaceholders("{{xlc:date|YYYY年MM月DD日}}", FIXED_DATE, true);
    assert.equal(dFmt, "2026年11月21日");

    // 中文复合格式化
    const dCombo = applyPlaceholders("{{xlc:date|明天|YYYY/MM/DD}}", FIXED_DATE, true);
    assert.equal(dCombo, "2026/11/22");
});

test("专项 1 · 动态宏求值：内联安全数学计算与复杂表达式", () => {
    // 基础四则运算
    const c1 = applyPlaceholders("{{xlc:calc|100*1.13}}", FIXED_DATE, true);
    assert.equal(c1, "113");

    // 复合括号运算
    const c2 = applyPlaceholders("{{xlc:calc|(50+30)*0.8}}", FIXED_DATE, true);
    assert.equal(c2, "64");

    // 函数运算 (round)
    const c3 = applyPlaceholders("{{xlc:calc|round(100/3, 2)}}", FIXED_DATE, true);
    assert.equal(c3, "33.33");

    // 非法表达式原样保留，不吞文本
    const cBad = applyPlaceholders("{{xlc:calc|invalid + ?}}", FIXED_DATE, true);
    assert.equal(cBad, "{{xlc:calc|invalid + ?}}");
});

test("专项 1 · 动态宏求值：光标锚点精确计算与宏多态共存", () => {
    const raw = "标题：{{xlc:date}}\n内容：{{cursor}}待补充\n备注：$|$结束";
    assert.ok(hasCursorToken(raw));

    // 先求值宏
    const expanded = applyPlaceholders(raw, FIXED_DATE, true);
    assert.ok(expanded.startsWith("标题：2026-11-21\n内容："));

    // 提取首个光标位置并剥离所有光标标记
    const {text, cursorOffset} = extractCursorPosition(expanded);
    assert.ok(!text.includes("{{cursor}}"));
    assert.ok(!text.includes("$|$"));
    assert.equal(cursorOffset, "标题：2026-11-21\n内容：".length);
    assert.equal(text, "标题：2026-11-21\n内容：待补充\n备注：结束");
});

test("专项 2 · 变量输入表单：多类型字段解析与实时展开预览联动", () => {
    const tpl = "项目: {{xlc:ask:名称=默认项目}} 日期: {{xlc:date}} 金额: {{xlc:calc|100*2}} 备注: {{xlc:ask:备注}}";
    const fields = listAskFields(tpl);
    assert.equal(fields.length, 2);
    assert.equal(fields[0].name, "名称");
    assert.equal(fields[0].defaultValue, "默认项目");
    assert.equal(fields[1].name, "备注");

    // 实时预览：同时展开 ask 填充值与动态宏
    const preview1 = renderLivePreviewText(tpl, {名称: "小驴常用", 备注: "已验收"}, 1000, FIXED_DATE);
    assert.equal(preview1, "项目: 小驴常用 日期: 2026-11-21 金额: 200 备注: 已验收");

    // 缺省值：未填字段使用默认值或 __字段名__ 兜底
    const previewDef = renderLivePreviewText(tpl, {}, 1000, FIXED_DATE);
    assert.equal(previewDef, "项目: 默认项目 日期: 2026-11-21 金额: 200 备注: __备注__");

    // 宏开关与文档上下文感知对比测试 (GTP 终审审查契约)
    const tplWithDoc = "文档: {{doc.title}} 日期: {{xlc:date}} 客户: {{xlc:ask:客户}}";
    // 场景 A: 禁用宏展开时，保留宏原文，仅展开 ask
    const previewDisabled = renderLivePreviewText(tplWithDoc, {客户: "张总"}, 1000, FIXED_DATE, false);
    assert.equal(previewDisabled, "文档: {{doc.title}} 日期: {{xlc:date}} 客户: 张总");

    // 场景 B: 启用宏展开且带文档上下文时，忠实求值文档标题与日期
    const previewDoc = renderLivePreviewText(tplWithDoc, {客户: "张总"}, 1000, FIXED_DATE, true, {title: "交付验收报告", path: "/工作/交付验收报告"});
    assert.equal(previewDoc, "文档: 交付验收报告 日期: 2026-11-21 客户: 张总");
});

test("专项 2 · 变量输入表单：条件开关与多选胶囊展开逻辑", () => {
    const tplToggle = "单据已审核。{{xlc:ask:发票=请随货附带纸质专票|toggle}}";
    // 勾选开
    assert.equal(expandAsks(tplToggle, {发票: "是"}), "单据已审核。请随货附带纸质专票");
    // 关
    assert.equal(expandAsks(tplToggle, {发票: "否"}), "单据已审核。");
    assert.equal(expandAsks(tplToggle, {发票: ""}), "单据已审核。");

    // 多选
    const tplMulti = "技能包: {{xlc:ask:技术栈|Vue,React,Node,Go|multi}}";
    const fMulti = parseAskField("技术栈", "Vue,React,Node,Go|multi");
    assert.equal(fMulti.kind, "multi");
    assert.deepEqual(fMulti.options, ["Vue", "React", "Node", "Go"]);
    assert.equal(expandAsks(tplMulti, {技术栈: "Vue、Go"}), "技能包: Vue、Go");
});

test("专项 3 · 剪贴板清洗管线：多行软换行智能合并与中英文空白防护", () => {
    // 场景 1：跨行中文两端带有首尾空格或缩进时，必须无缝连接，绝不在汉字之间插入空格
    const cjkIndented = "这是第一句中文，   \n    这是第二句紧接的中文。";
    const cjkRes = mergeSoftLinebreaks(cjkIndented);
    assert.equal(cjkRes.result, "这是第一句中文，这是第二句紧接的中文。");
    assert.equal(cjkRes.mergedCount, 1);

    // 场景 2：英文换行两端有空格时，严格收敛为单个空格连接
    const enSpaced = "Hello world   \n   from deepseek harness";
    const enRes = mergeSoftLinebreaks(enSpaced);
    assert.equal(enRes.result, "Hello world from deepseek harness");
    assert.equal(enRes.mergedCount, 1);

    // 场景 3：首行为空或空行前缀，安全处理不产生前导空格
    const leadingBlank = "\n  第一行中文\n第二行中文";
    const leadRes = mergeSoftLinebreaks(leadingBlank);
    assert.equal(leadRes.result, "第一行中文第二行中文");
});

test("专项 3 · 剪贴板清洗管线：不可见字符、Word Joiner 与控制符彻底剥离", () => {
    // 包含 \u200B (零宽空格), \uFEFF (BOM), \u2060 (Word Joiner), \u202A (LRE), \u00AD (软连字符)
    const dirty = "客户\u200B经理\uFEFF协同\u2060文档\u202A安全\u00AD审计";
    const res = stripInvisibleCharacters(dirty);
    assert.equal(res.result, "客户经理协同文档安全审计");
    assert.equal(res.count, 5);

    // null / undefined / 空串健壮性测试
    assert.equal(stripInvisibleCharacters("").count, 0);
    assert.equal(stripInvisibleCharacters(null).count, 0);
});

test("专项 3 · 剪贴板清洗管线：综合管线与空值边界安全防护", () => {
    // 空串与 null 保护
    const emptyRes = cleanClipboardText("");
    assert.equal(emptyRes.cleanedText, "");
    assert.equal(emptyRes.hasChanges, false);

    const nullRes = cleanClipboardText(null);
    assert.equal(nullRes.cleanedText, "");
    assert.equal(nullRes.hasChanges, false);

    // 端到端综合清洗（去零宽 + 智能软换行 + 压缩连续空行 + 盘古空格 + 去跟踪参数）
    const comprehensive = "营销方案\u200B说明\n   这是第一段中文正文，  \n   这是第一段下一句。   \n\n\n\n第二段产品链接: https://example.com/product?id=123&utm_source=twitter&si=abcd5678 \n点击查看详情。";
    const cleaned = cleanClipboardText(comprehensive, {
        stripInvisible: true,
        mergeSoftBreaks: true,
        compactEmptyLines: true,
        panguSpacing: true,
        stripUrlTrackers: true,
    });

    assert.equal(cleaned.hasChanges, true);
    assert.ok(!cleaned.cleanedText.includes("\u200B"));
    assert.ok(!cleaned.cleanedText.includes("utm_source"));
    assert.ok(!cleaned.cleanedText.includes("\n\n\n"));
    assert.ok(cleaned.cleanedText.includes("营销方案说明"));
    assert.ok(cleaned.cleanedText.includes("这是第一段中文正文，这是第一段下一句。"));
    assert.ok(cleaned.cleanedText.includes("https://example.com/product?id=123"));
});
