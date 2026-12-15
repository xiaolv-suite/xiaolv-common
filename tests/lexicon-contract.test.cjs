// 个人词库契约与只读筛选（Batch 1A）：分类前缀、别名、查重键、状态与搜索。
// 直接运行：node --test --test-timeout=30000 tests/lexicon-contract.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const esbuild = require("esbuild");

function loadModules() {
    const outfile = path.join(__dirname, ".build", "lexicon-contract.cjs");
    fs.mkdirSync(path.dirname(outfile), {recursive: true});
    esbuild.buildSync({
        stdin: {
            contents: [
                'import * as contract from "../src/model/lexicon-contract";',
                'import * as filter from "../src/model/lexicon-filter";',
                'import * as docSections from "../src/model/doc-sections";',
                "export { contract, filter, docSections };",
            ].join("\n"),
            resolveDir: __dirname,
            sourcefile: "lexicon-contract-entry.ts",
            loader: "ts",
        },
        outfile,
        bundle: true,
        format: "cjs",
        platform: "node",
        target: "node18",
        sourcemap: false,
        logLevel: "warning",
        alias: {siyuan: path.join(__dirname, "stub-siyuan.cjs")},
    });
    return require(outfile);
}

const {contract, filter, docSections} = loadModules();
const DOC = "20261206120000-doclex1";
const H1 = "20261206120000-hd00001";
const B1 = "20261206120001-blk0001";

function makeSection(overrides = {}) {
    return {
        logicalId: "xlc-sec00000001",
        headingBlockId: H1,
        sectionBlockIds: [B1],
        libraryDocId: DOC,
        title: "工作复盘",
        alias: "复盘, GZFP",
        shortcode: ":gzfp",
        tags: ["术语", "客户"],
        category: "词库/词条/工作方法",
        itemType: "text",
        bodyMarkdown: "主营新能源与新材料投资；内部常简称“复盘”。",
        summary: "主营新能源与新材料投资",
        varCount: 0,
        updatedAt: 1765000000000,
        ...overrides,
    };
}

function makeItem(overrides = {}) {
    return {
        logicalId: "xlc-item00000001",
        docId: DOC,
        headingBlockId: H1,
        title: "工作复盘",
        shortcode: ":gzfp",
        aliases: ["复盘", "GZFP"],
        category: "词库/词条/工作方法",
        subcategory: "工作方法",
        tags: ["术语"],
        kind: "term",
        status: "approved",
        itemType: "text",
        bodyMarkdown: "释义",
        summary: "释义",
        updatedAt: 1765000000000,
        sectionBlockIds: [B1],
        ...overrides,
    };
}

test("分类前缀：词条 / 短语 / 多级子分类", () => {
    assert.deepEqual(contract.parseLexiconCategory("词库/词条"), {kind: "term", subcategory: "", segments: ["词库", "词条"]});
    assert.deepEqual(contract.parseLexiconCategory("词库/短语/会议"), {kind: "phrase", subcategory: "会议", segments: ["词库", "短语", "会议"]});
    assert.deepEqual(contract.parseLexiconCategory("词库/词条/行业/储能").subcategory, "行业/储能");
    assert.equal(contract.parseLexiconCategory("词库/词条/行业/储能").kind, "term");
});

test("分类前缀：全角斜杠与空白也能识别，非词库分类返回 null", () => {
    assert.equal(contract.parseLexiconCategory(" 词库 ／ 短语 ／ 客户 ").kind, "phrase");
    assert.equal(contract.parseLexiconCategory("工作/邮件"), null);
    assert.equal(contract.parseLexiconCategory("词库/其他"), null);
    assert.equal(contract.isLexiconCategory("词库/词条"), true);
    assert.equal(contract.isLexiconCategory("词库"), false);
});

test("buildLexiconCategory 生成规范前缀", () => {
    assert.equal(contract.buildLexiconCategory("term"), "词库/词条");
    assert.equal(contract.buildLexiconCategory("phrase", "会议"), "词库/短语/会议");
    assert.equal(contract.buildLexiconCategory("term", " 行业 / 储能 "), "词库/词条/行业/储能");
});

test("别名拆分：中英文标点、去重、限制总长", () => {
    assert.deepEqual(contract.parseLexiconAliases("复盘, GZFP、复盘；gzfp|GZFP"), ["复盘", "GZFP"]);
    assert.deepEqual(contract.parseLexiconAliases(["a", " A ", "b"]), ["a", "b"]);
    assert.deepEqual(contract.parseLexiconAliases(""), []);
});

test("查重键忽略大小写、空白与常见标点", () => {
    assert.equal(contract.normalizeLexiconKey(" 复 盘！"), contract.normalizeLexiconKey("复盘"));
    assert.equal(contract.normalizeLexiconKey("G.Z.F.P"), contract.normalizeLexiconKey("gzfp"));
    assert.equal(contract.normalizeLexiconKey("（测试）"), contract.normalizeLexiconKey("测试"));
});

test("待审核状态：标签大小写与中文标记", () => {
    assert.equal(contract.deriveLexiconStatus(["待审核"]), "pending");
    assert.equal(contract.deriveLexiconStatus(["DRAFT"]), "pending");
    assert.equal(contract.deriveLexiconStatus(["草稿"]), "pending");
    assert.equal(contract.deriveLexiconStatus(["术语"]), "approved");
});

test("buildLexiconItem：词条字段映射与子分类", () => {
    const item = contract.buildLexiconItem(makeSection());
    assert.equal(item.kind, "term");
    assert.equal(item.category, "词库/词条/工作方法");
    assert.equal(item.subcategory, "工作方法");
    assert.equal(item.shortcode, ":gzfp");
    assert.deepEqual(item.aliases, ["复盘", "GZFP"]);
    assert.equal(item.status, "approved");
    assert.equal(item.updatedAt, 1765000000000);
});

test("buildLexiconItem：非词库分类、无正文、空标题均不入库", () => {
    assert.equal(contract.buildLexiconItem(makeSection({category: "工作/邮件"})), null);
    assert.equal(contract.buildLexiconItem(makeSection({bodyMarkdown: "   "})), null);
    assert.equal(contract.buildLexiconItem(makeSection({title: "  "})), null);
    assert.equal(contract.buildLexiconItems([makeSection(), makeSection({category: "工作/邮件"})]).length, 1);
});

test("buildLexiconItem：短语与待审核", () => {
    const item = contract.buildLexiconItem(makeSection({
        title: "会议纪要开头",
        category: "词库/短语/会议",
        alias: "会议模板",
        tags: ["常用语", "待审核"],
        shortcode: ":hyjy",
    }));
    assert.equal(item.kind, "phrase");
    assert.equal(item.status, "pending");
    assert.equal(item.subcategory, "会议");
});

test("查重：标题命中与别名命中", () => {
    const existing = makeItem();
    assert.equal(contract.findLexiconDuplicate(makeItem({title: "工作复盘", aliases: []}), [existing]).field, "title");
    assert.equal(contract.findLexiconDuplicate(makeItem({title: "复盘", aliases: []}), [existing]).field, "alias");
    assert.equal(contract.findLexiconDuplicate(makeItem({title: "源网荷储", aliases: []}), [existing]), null);
});

test("dedupe keys 同时覆盖标题与别名", () => {
    assert.deepEqual(contract.lexiconDedupeKeys({title: "工作复盘", aliases: ["复盘", "GZFP"]}), ["工作复盘", "复盘", "gzfp"]);
});

test("元信息行：生成后能被 doc-sections 识别并还原字段", () => {
    const line = contract.buildLexiconMetaLine({
        shortcode: ":gzfp",
        category: "词库/词条/工作方法",
        aliases: ["复盘", "GZFP"],
        tags: ["术语", "客户"],
    });
    const parsed = docSections.parseDocSectionMetaBlock(line, "p");
    assert.equal(parsed.isMetaOnly, true);
    assert.equal(parsed.shortcode, ":gzfp");
    assert.equal(parsed.category, "词库/词条/工作方法");
    assert.equal(parsed.alias, "复盘, GZFP");
    assert.deepEqual(parsed.tags, ["术语", "客户"]);
});

test("Markdown 小节：标题携带简码、元信息行、正文", () => {
    const md = contract.buildLexiconSectionMarkdown({
        title: "工作复盘",
        kind: "term",
        shortcode: ":gzfp",
        category: "词库/词条/工作方法",
        aliases: ["复盘"],
        tags: ["术语"],
        body: "主营新能源与新材料投资。",
    });
    assert.match(md, /^## 工作复盘 :gzfp\n/);
    assert.match(md, /分类: 词库\/词条\/工作方法/);
    assert.match(md, /别名: 复盘/);
    assert.match(md, /标签: #术语#/);
    assert.match(md, /主营新能源与新材料投资。/);
});

test("Markdown 小节：headingLevel=3 生成 ### 标题", () => {
    const md = contract.buildLexiconSectionMarkdown({
        title: "三级标题词条",
        kind: "term",
        body: "正文",
    }, 3);
    assert.match(md, /^### 三级标题词条\n/);
});

test("Markdown 小节：待审核自动补标签；分类与 kind 不符抛错", () => {
    const md = contract.buildLexiconSectionMarkdown({
        title: "待定术语",
        kind: "term",
        category: "词库/词条",
        status: "pending",
        body: "待确认的释义。",
    });
    assert.match(md, /#待审核#/);
    assert.throws(() => contract.buildLexiconSectionMarkdown({
        title: "错误分类",
        kind: "phrase",
        category: "词库/词条",
        body: "正文",
    }), /不匹配/);
    assert.throws(() => contract.buildLexiconSectionMarkdown({title: "空正文", kind: "term", body: " "}), /正文不能为空/);
});

test("normalizeLexiconDraft 清洗标题、正文、简码与别名", () => {
    const draft = contract.normalizeLexiconDraft({
        title: "  工作复盘  ",
        kind: "term",
        shortcode: "GZFP",
        aliases: "复盘, GZFP, 复盘",
        body: "  释义  ",
        status: "pending",
    });
    assert.equal(draft.title, "工作复盘");
    assert.equal(draft.shortcode, ":gzfp");
    assert.deepEqual(draft.aliases, ["复盘", "GZFP"]);
    assert.equal(draft.category, "词库/词条");
    assert.equal(draft.status, "pending");
    assert.deepEqual(draft.tags, ["待审核"]);
});

test("doc-sections：标题+元信息无正文保留普通片段，词库分类条目按无正文词条投影（topic#116）", () => {
    const blocks = [
        {id: H1, type: "h", subtype: "h2", kramdown: "## 只有元信息", attrs: {}},
        {id: B1, type: "p", kramdown: "分类: 词库/词条 · 别名: 空壳", attrs: {}},
    ];
    const sections = docSections.groupDocumentSections(blocks, {docId: DOC});
    assert.equal(sections.length, 1, "普通解析不得丢弃标题+元信息小节");
    assert.equal(sections[0].metaOnly, true);
    assert.equal(sections[0].bodyMarkdown, "分类: 词库/词条 · 别名: 空壳");
    const item = contract.buildLexiconItem(sections[0]);
    assert.ok(item, "只写标题+元信息行的词库分类条目不得被当成空壳静默丢弃");
    assert.equal(item.kind, "term");
    assert.equal(item.category, "词库/词条");
    assert.deepEqual(item.aliases, ["空壳"]);
    assert.equal(item.bodyMarkdown, "");
    assert.equal(item.summary, "");
});

test("doc-sections：标题+单段元信息（无正文）同样提取分类/简码/别名/标签并投影词条与短语", () => {
    const blocks = [
        {id: H1, type: "h", subtype: "h2", kramdown: "## 无正文词条", attrs: {updated: "20261210165758"}},
        {id: B1, type: "p", kramdown: "简码: :wzw · 分类: 词库/词条/工作方法 · 别名: 别名A, 别名B · 标签: #术语# #待审核#", attrs: {}},
        {id: "20261206120030-hd00003", type: "h", subtype: "h2", kramdown: "## 无正文短语", attrs: {}},
        {id: "20261206120031-blk0003", type: "p", kramdown: "分类: 词库/短语/会议 · 别名: 短语别名", attrs: {}},
    ];
    const sections = docSections.groupDocumentSections(blocks, {docId: DOC});
    assert.equal(sections.length, 2);
    assert.equal(sections[0].metaOnly, true);
    assert.equal(sections[0].category, "词库/词条/工作方法");
    assert.equal(sections[0].shortcode, ":wzw");
    assert.deepEqual(sections[0].tags, ["术语", "待审核"]);
    assert.ok(sections[0].updatedAt > 0);
    const term = contract.buildLexiconItem(sections[0]);
    assert.ok(term);
    assert.equal(term.kind, "term");
    assert.equal(term.subcategory, "工作方法");
    assert.deepEqual(term.aliases, ["别名A", "别名B"]);
    assert.equal(term.status, "pending");
    assert.equal(term.bodyMarkdown, "");
    const phrase = contract.buildLexiconItem(sections[1]);
    assert.ok(phrase);
    assert.equal(phrase.kind, "phrase");
    assert.equal(phrase.subcategory, "会议");
    assert.deepEqual(phrase.aliases, ["短语别名"]);
    assert.equal(phrase.bodyMarkdown, "");
});

test("doc-sections：普通非词库小节只有标题+元信息样文本时仍完整入索引", () => {
    const blocks = [
        {id: H1, type: "h", subtype: "h2", kramdown: "## 普通邮件片段", attrs: {}},
        {id: B1, type: "p", kramdown: "分类: 工作/邮件 · 收件人: 团队", attrs: {}},
    ];
    const sections = docSections.groupDocumentSections(blocks, {docId: DOC});
    assert.equal(sections.length, 1);
    assert.equal(sections[0].bodyMarkdown, "分类: 工作/邮件 · 收件人: 团队");
    assert.equal(contract.buildLexiconItem(sections[0]), null);
});

test("doc-sections：标题+元信息+正文正常入库，并读取 updated", () => {
    const blocks = [
        {id: H1, type: "h", subtype: "h2", kramdown: "## 工作复盘 :gzfp", attrs: {updated: "20261206120000"}},
        {id: B1, type: "p", kramdown: "分类: 词库/词条/工作方法 · 别名: 复盘 · 标签: #术语#", attrs: {}},
        {id: "20261206120002-blk0002", type: "p", kramdown: "主营新能源与新材料投资。", attrs: {}},
    ];
    const sections = docSections.groupDocumentSections(blocks, {docId: DOC});
    assert.equal(sections.length, 1);
    assert.equal(sections[0].category, "词库/词条/工作方法");
    assert.equal(sections[0].shortcode, ":gzfp");
    assert.deepEqual(sections[0].tags, ["术语"]);
    assert.ok(sections[0].updatedAt > 0);
});

test("筛选：全部 / 词条 / 短语 / 待审核与搜索", () => {
    const items = [
        makeItem(),
        makeItem({logicalId: "xlc-item2", title: "会议纪要开头", shortcode: ":hyjy", aliases: ["会议模板"], kind: "phrase", category: "词库/短语/会议", subcategory: "会议", status: "pending", tags: ["常用语"]}),
        makeItem({logicalId: "xlc-item3", title: "源网荷储", shortcode: ":ywhc", aliases: [], subcategory: "行业/储能", category: "词库/词条/行业/储能"}),
    ];
    assert.equal(filter.filterLexiconItems(items).length, 3);
    assert.equal(filter.filterLexiconItems(items, {kind: "term"}).length, 2);
    assert.equal(filter.filterLexiconItems(items, {kind: "phrase"}).length, 1);
    assert.equal(filter.filterLexiconItems(items, {status: "pending"}).length, 1);
    assert.equal(filter.filterLexiconItems(items, {query: "gzfp"}).length, 1);
    assert.equal(filter.filterLexiconItems(items, {query: "会议模板"}).length, 1);
    assert.equal(filter.filterLexiconItems(items, {query: "储能"}).length, 1);
    assert.equal(filter.filterLexiconItems(items, {kind: "term", query: "会议"}).length, 0);
});

test("简码投影：文档真源保留前导冒号，展示/导出投影必须去掉", () => {
    assert.equal(contract.stripShortcodePrefix(":gzfp"), "gzfp");
    assert.equal(contract.stripShortcodePrefix("gzfp"), "gzfp");
    assert.equal(contract.stripShortcodePrefix("  ::GZFP  "), "GZFP");
    const section = {
        logicalId: "xlc-gzfp",
        headingBlockId: DOC,
        sectionBlockIds: [DOC],
        libraryDocId: DOC,
        title: "工作复盘",
        alias: "",
        shortcode: ":gzfp",
        tags: ["术语"],
        category: "词库/词条/工作方法",
        itemType: "term",
        bodyMarkdown: "对阶段目标、关键推进和后续改进做一次结构化梳理。",
        summary: "工作复盘",
        varCount: 0,
        updatedAt: 0,
    };
    const item = contract.buildLexiconItem(section);
    assert.ok(item);
    assert.equal(item.shortcode, ":gzfp", "文档真源仍使用 : 前缀");
    assert.equal(contract.stripShortcodePrefix(item.shortcode), "gzfp", "投影/导出不得带前导冒号");
});

test("统计、分组与排序", () => {
    const items = [
        makeItem({logicalId: "a", title: "B 词条", updatedAt: 2, kind: "term", subcategory: "客户"}),
        makeItem({logicalId: "b", title: "A 词条", updatedAt: 1, kind: "term", subcategory: "客户"}),
        makeItem({logicalId: "c", title: "C 短语", updatedAt: 3, kind: "phrase", subcategory: "会议", status: "pending"}),
    ];
    assert.deepEqual(filter.summarizeLexicon(items), {total: 3, terms: 2, phrases: 1, approved: 2, pending: 1});
    const groups = filter.groupLexiconItems(items);
    assert.equal(groups.length, 2);
    assert.deepEqual(groups.find((g) => g.category === "term:客户").items.map((i) => i.title), ["A 词条", "B 词条"]);
    assert.equal(filter.sortLexiconItems(items, "updated")[0].title, "C 短语");
    assert.equal(filter.sortLexiconItems(items, "title")[0].title, "A 词条");
});
