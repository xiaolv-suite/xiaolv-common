"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");

const outfile = path.join(__dirname, ".build", "lexicon-import-test.cjs");
fs.mkdirSync(path.dirname(outfile), {recursive: true});
esbuild.buildSync({
    entryPoints: [path.join(__dirname, "..", "src", "ui", "lexicon-import-dialog.ts")],
    outfile,
    bundle: true,
    format: "cjs",
    platform: "node",
    target: "node18",
    logLevel: "error",
});
const {parseLexiconImport} = require(outfile);

test("批量导入：多行解析标题/简码/别名/分类/正文", () => {
    const drafts = parseLexiconImport("lines", [
        "客户拜访 :khbf | 拜访,BD | 词库/词条/客户 | 拜访前确认目标、参会人和后续动作。",
        "会议纪要开头 :hyjy | 会议模板 | 词库/短语/会议 | 主题：\\\\n时间：",
    ].join("\n"));
    assert.equal(drafts.length, 2);
    assert.equal(drafts[0].title, "客户拜访");
    assert.equal(drafts[0].shortcode, "khbf");
    assert.deepEqual(drafts[0].aliases, ["拜访", "BD"]);
    assert.equal(drafts[0].kind, "term");
    assert.equal(drafts[1].kind, "phrase");
    assert.equal(drafts[1].title, "会议纪要开头");
});

test("批量导入：CSV 表头与引号内逗号", () => {
    const drafts = parseLexiconImport("csv", [
        "title,shortcode,aliases,category,body",
        '客户拜访,khbf,"拜访,BD",词库/词条/客户,"拜访前确认目标、参会人,和后续动作。"',
    ].join("\n"));
    assert.equal(drafts.length, 1);
    assert.deepEqual(drafts[0].aliases, ["拜访", "BD"]);
    assert.match(drafts[0].body, /参会人,和后续动作/);
});

test("批量导入：CSV 无表头时不丢第一条数据", () => {
    const drafts = parseLexiconImport("csv", [
        "客户拜访,khbf,拜访,词库/词条/客户,拜访前确认目标",
        "会议纪要,hyjy,会议模板,词库/词条/会议,主题：",
    ].join("\n"));
    assert.equal(drafts.length, 2);
    assert.equal(drafts[0].title, "客户拜访");
    assert.equal(drafts[0].shortcode, "khbf");
    assert.equal(drafts[1].title, "会议纪要");
    // 单行无表头数据同样应解析出 1 条
    assert.equal(parseLexiconImport("csv", "只有一条,one,别名,词库/词条/单条,正文").length, 1);
});

test("批量导入：CSV 分类声明为短语时保留短语类型与分类", () => {
    const drafts = parseLexiconImport("csv", [
        "title,shortcode,aliases,category,body",
        "会议纪要开头,hyjy,会议模板,词库/短语/会议,主题：\\n时间：",
    ].join("\n"));
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0].kind, "phrase");
    assert.equal(drafts[0].category, "词库/短语/会议");
});

test("批量导入：CSV 中文表头按列名映射，不只认英文", () => {
    const drafts = parseLexiconImport("csv", [
        "标题,简码,别名,分类,正文",
        "客户拜访,khbf,拜访,词库/词条/客户,拜访前确认目标",
    ].join("\n"));
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0].title, "客户拜访");
    assert.equal(drafts[0].shortcode, "khbf");
    assert.deepEqual(drafts[0].aliases, ["拜访"]);
});

test("批量导入：Markdown 小节复用分类/别名/标签", () => {
    const drafts = parseLexiconImport("markdown", [
        "## 工作复盘 :gzfp",
        "分类: 词库/词条/工作方法 · 别名: 复盘, GZFP · 标签: #术语# #工作#",
        "",
        "对阶段目标、关键推进和后续改进做一次结构化梳理。",
        "",
        "## 会议纪要开头 :hyjy",
        "分类: 词库/短语/会议 · 别名: 会议模板",
        "",
        "会议主题：\n时间：",
    ].join("\n"));
    assert.equal(drafts.length, 2);
    assert.equal(drafts[0].shortcode, "gzfp");
    assert.deepEqual(drafts[0].aliases, ["复盘", "GZFP"]);
    assert.deepEqual(drafts[0].tags, ["术语", "工作"]);
    assert.equal(drafts[1].kind, "phrase");
});

test("批量导入：超过 50 条由界面分批，不在单批写入", () => {
    const text = Array.from({length: 51}, (_, i) => `词条${i + 1} :c${i + 1} | | 词库/词条/工作 | 正文`).join("\n");
    assert.equal(parseLexiconImport("lines", text).length, 51);
});


test("导出向导：四步、范围、简码策略与各输入法导入说明在位", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const src = fs.readFileSync(path.join(__dirname, "..", "src", "ui", "lexicon-export-dialog.ts"), "utf8");
    assert.match(src, /1 目标/);
    assert.match(src, /4 预览与导入/);
    assert.match(src, /当前筛选/);
    assert.match(src, /缺失时跳过/);
    assert.match(src, /IMPORT_HINTS/);
    assert.match(src, /如何导入到/);
});

test("批量导入入口接到词库「＋ 新建」菜单", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const view = fs.readFileSync(path.join(__dirname, "..", "src", "ui", "lexicon-view.ts"), "utf8");
    const dialog = fs.readFileSync(path.join(__dirname, "..", "src", "ui", "dialog.ts"), "utf8");
    assert.match(view, /onImportEntries/);
    assert.match(view, /批量导入/);
    assert.match(dialog, /openLexiconImportDialog/);
});
