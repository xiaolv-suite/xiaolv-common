// 个人词库 Phase 1 集成链路：读绑定文档 → 过滤 → 元信息受控改写 → AI 候选去重入库 → 8 目标导出。
// 直接运行：node --test --test-timeout=30000 tests/lexicon-integration.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const esbuild = require("esbuild");

function loadModules() {
    const outfile = path.join(__dirname, ".build", "lexicon-integration.cjs");
    fs.mkdirSync(path.dirname(outfile), {recursive: true});
    esbuild.buildSync({
        stdin: {
            contents: [
                'import * as bridge from "../src/service/lexicon-bridge";',
                'import * as ai from "../src/service/lexicon-ai";',
                'import * as filter from "../src/model/lexicon-filter";',
                'import * as contract from "../src/model/lexicon-contract";',
                'import * as storage from "../src/model/storage";',
                "export { bridge, ai, filter, contract, storage };",
            ].join("\n"),
            resolveDir: __dirname,
            sourcefile: "lexicon-integration-entry.ts",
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

const modules = loadModules();

const DOC = "20261206120000-doclex1";
const OTHER = "20261206120000-docoth1";
const H1 = "20261206120000-hd00001";
const B1 = "20261206120001-blk0001";
const M1 = "20261206120002-blk0002";
const H2 = "20261206120010-hd00002";
const B2 = "20261206120011-blk0002";
const M2 = "20261206120012-blk0012";
const H3 = "20261206120020-hd00003";
const B3 = "20261206120021-blk0003";
const M3 = "20261206120022-blk0022";

let idSeq = 0;
function nextId() {
    idSeq += 1;
    return `20261206130000-${String(idSeq).padStart(7, "0")}`;
}

function createKernel() {
    const children = [];
    const kramdown = {};
    const attrs = {};
    const calls = {append: 0, update: 0, childBlocks: 0, kramdownBatches: 0, kramdownSingle: 0};
    let tick = 120000;
    let exposeMarkdown = false;

    function touch(id) {
        tick += 1;
        attrs[id] = {...attrs[id], updated: `20261206${String(tick).padStart(6, "0")}`};
    }

    function add(id, type, subtype, body) {
        children.push({id, type, ...(subtype ? {subtype} : {})});
        kramdown[id] = body;
        attrs[id] = {updated: "20261206120000"};
        return id;
    }

    function appendMarkdown(markdown) {
        const lines = String(markdown).split("\n");
        const headingId = add(nextId(), "h", "h2", lines[0] || "## ");
        if (lines[1]) add(nextId(), "p", undefined, lines[1]);
        const body = lines.slice(2).join("\n").trim();
        if (body) add(nextId(), "p", undefined, body);
        return [{doOperations: [{action: "insert", id: headingId, parentID: DOC}]}];
    }

    return {
        children,
        kramdown,
        attrs,
        calls,
        add,
        get exposeMarkdown() { return exposeMarkdown; },
        set exposeMarkdown(value) { exposeMarkdown = Boolean(value); },
        async request(endpoint, payload = {}) {
            if (endpoint === "getChildBlocks") {
                calls.childBlocks += 1;
                return children.map((child) => (
                    exposeMarkdown && typeof kramdown[child.id] === "string"
                        ? {...child, markdown: kramdown[child.id]}
                        : {...child}
                ));
            }
            if (endpoint === "batchGetBlockAttrs") {
                const out = {};
                for (const id of payload.ids || []) out[id] = {...(attrs[id] || {})};
                return out;
            }
            if (endpoint === "getBlockKramdowns") {
                calls.kramdownBatches += 1;
                const out = {};
                for (const id of payload.ids || []) if (typeof kramdown[id] === "string") out[id] = kramdown[id];
                return out;
            }
            if (endpoint === "getBlockKramdown") {
                calls.kramdownSingle += 1;
                return {id: payload.id, kramdown: kramdown[payload.id] || ""};
            }
            if (endpoint === "appendBlock") {
                calls.append += 1;
                return appendMarkdown(payload.data);
            }
            if (endpoint === "updateBlock") {
                calls.update += 1;
                kramdown[payload.id] = payload.data;
                touch(payload.id);
                return {};
            }
            throw new Error(`unexpected endpoint ${endpoint}`);
        },
    };
}

function setup() {
    const kernel = createKernel();
    kernel.add(H1, "h", "h2", "## 工作复盘 :gzfp");
    kernel.add(B1, "p", undefined, "分类: 词库/词条/工作方法 · 别名: 复盘, GZFP · 标签: #术语# #客户#");
    kernel.add(M1, "p", undefined, "主营新能源与新材料投资。");

    kernel.add(H2, "h", "h2", "## 会议纪要开头 :hyjy");
    kernel.add(B2, "p", undefined, "分类: 词库/短语/会议 · 别名: 会议模板 · 标签: #常用语#");
    kernel.add(M2, "p", undefined, "会议主题：\n时间：\n参会人：");

    kernel.add(H3, "h", "h2", "## 普通片段");
    kernel.add(B3, "p", undefined, "分类: 工作/邮件");
    kernel.add(M3, "p", undefined, "普通片段正文，不应进入词库。");

    return kernel;
}

function setupBridge(kernel) {
    let docId = "";
    let baseline;
    const messages = [];
    let appended = 0;
    const library = {
        getDocPath: async (id) => id === DOC ? "/个人词库" : "",
        listNotebooks: async () => ({ok: true, data: []}),
        createIndependentLibrary: async () => ({ok: true, data: {notebookId: "20261206120000-nb00001", docId: DOC}}),
        createLibraryDoc: async () => ({ok: true, data: {docId: DOC}}),
        appendToDoc: async () => { appended += 1; return true; },
    };
    const bridge = new (modules.bridge.LexiconBridge)({
        kernel,
        library,
        getDocId: () => docId,
        setDocId: (id) => { docId = id || ""; },
        persist: () => {},
        getUsage: () => 4,
        getActiveDocId: () => DOC,
        getBaseline: () => baseline,
        setBaseline: (next) => { baseline = next; },
        openDoc: () => true,
        notify: (kind, message) => messages.push({kind, message}),
        now: () => 1765000000000,
    });
    return {bridge, library, messages, getDocId: () => docId, getBaseline: () => baseline, appended: () => appended};
}

test("未绑定/越界：只允许绑定有效且存在的文档", async () => {
    const kernel = setup();
    const {bridge} = setupBridge(kernel);
    await bridge.unbind();
    assert.equal(bridge.isBound(), false);
    const bad = await bridge.bindDoc(OTHER);
    assert.equal(bad.ok, false);
    assert.equal(bridge.isBound(), false);
});

test("词库大文档：refresh 走 getChildBlocks.markdown 快路径，并接纳只有标题+元信息的词条（topic#116）", async () => {
    const kernel = setup();
    kernel.exposeMarkdown = true;
    kernel.add("20261206120030-hd00004", "h", "h2", "## 只有元信息词条 :zwxx");
    kernel.add("20261206120031-blk0004", "p", undefined, "分类: 词库/词条/工作方法 · 别名: 无正文别名");
    const {bridge} = setupBridge(kernel);
    const bound = await bridge.bindDoc(DOC);
    assert.equal(bound.ok, true);
    assert.equal(kernel.calls.kramdownBatches, 0, "展示刷新不应整批/分批读取 kramdown");
    assert.equal(kernel.calls.kramdownSingle, 0, "展示刷新不应逐块读取 kramdown");
    const entries = bridge.getEntries();
    assert.equal(entries.length, 3);
    const shell = entries.find((entry) => entry.title === "只有元信息词条");
    assert.ok(shell, "标题+元信息的词库条目应出现在词库列表中");
    assert.equal(shell.shortcode, "zwxx");
    assert.equal(shell.alias, "无正文别名");
    assert.equal(shell.bodyPreview, "");
    assert.equal(shell.category, "工作方法");
});

test("新建标准文档：创建/写模板/绑定一次完成", async () => {
    const kernel = setup();
    const {bridge, appended, getDocId} = setupBridge(kernel);
    const result = await bridge.createDefaultDoc();
    assert.equal(result.ok, true);
    assert.equal(result.docId, DOC);
    assert.equal(appended(), 1);
    assert.equal(getDocId(), DOC);
    assert.equal(bridge.isBound(), true);
});

test("个人词库：生态本已有《个人词库》时直接复用，不建独立库/不写模板", async () => {
    const kernel = setup();
    const {bridge, library, appended, getDocId} = setupBridge(kernel);
    const ECO_NB = "20260922071742-nb00001";
    const ECO_DOC = "20260922071743-doc0001";
    let independentCalls = 0;
    let createDocCalls = 0;
    library.listNotebooks = async () => ({ok: true, data: [{id: ECO_NB, name: "🐴 小驴生态"}]});
    library.listNotebookDocs = async () => ({ok: true, data: [{id: ECO_DOC, name: "个人词库.sy"}]});
    library.getDocPath = async (id) => id === ECO_DOC ? "/🐴 小驴生态/个人词库" : "";
    library.createIndependentLibrary = async () => { independentCalls += 1; return {ok: false, message: "must not create"}; };
    library.createLibraryDoc = async () => { createDocCalls += 1; return {ok: false, message: "must not create"}; };
    const result = await bridge.createDefaultDoc();
    assert.equal(result.ok, true);
    assert.equal(result.docId, ECO_DOC);
    assert.equal(independentCalls, 0);
    assert.equal(createDocCalls, 0);
    assert.equal(appended(), 0);
    assert.equal(getDocId(), ECO_DOC);
    assert.equal(bridge.getDocPathLabel(), "🐴 小驴生态 / 个人词库");
});

test("个人词库：生态本存在但无文档时在生态本新建，不建独立库", async () => {
    const kernel = setup();
    const {bridge, library, appended} = setupBridge(kernel);
    const ECO_NB = "20260922071742-nb00001";
    const ECO_DOC = "20260922071743-doc0002";
    let independentCalls = 0;
    let createDocCalls = 0;
    library.listNotebooks = async () => ({ok: true, data: [{id: ECO_NB, name: "小驴生态"}]});
    library.listNotebookDocs = async () => ({ok: true, data: []});
    library.getDocPath = async (id) => id === ECO_DOC ? "/🐴 小驴生态/个人词库" : "";
    library.createIndependentLibrary = async () => { independentCalls += 1; return {ok: false, message: "must not create"}; };
    library.createLibraryDoc = async (notebookId, title) => {
        createDocCalls += 1;
        assert.equal(notebookId, ECO_NB);
        assert.equal(title, "个人词库");
        return {ok: true, data: {docId: ECO_DOC}};
    };
    const result = await bridge.createDefaultDoc();
    assert.equal(result.ok, true);
    assert.equal(result.docId, ECO_DOC);
    assert.equal(independentCalls, 0);
    assert.equal(createDocCalls, 1);
    assert.equal(appended(), 1);
});

test("个人词库：无生态本才回退独立库，并在提示中建议建生态本", async () => {
    const kernel = setup();
    const {bridge, library, appended} = setupBridge(kernel);
    let independentCalls = 0;
    const original = library.createIndependentLibrary.bind(library);
    library.createIndependentLibrary = async (...args) => { independentCalls += 1; return original(...args); };
    const result = await bridge.createDefaultDoc();
    assert.equal(result.ok, true);
    assert.equal(independentCalls, 1);
    assert.equal(appended(), 1);
    assert.match(result.message, /小驴生态/);
});

test("个人词库：已有绑定优先，不调用笔记本列表/不重复建", async () => {
    const kernel = setup();
    const {bridge, library} = setupBridge(kernel);
    await bridge.bindDoc(DOC);
    library.listNotebooks = async () => { throw new Error("must not list notebooks"); };
    const result = await bridge.createDefaultDoc();
    assert.equal(result.ok, true);
    assert.equal(result.docId, DOC);
    assert.equal(bridge.getDocPathLabel(), "个人词库");
});

test("个人词库：已有绑定但路径暂时读不到时直接失败，不新建第二份", async () => {
    const kernel = setup();
    const {bridge, library} = setupBridge(kernel);
    await bridge.bindDoc(DOC);
    let independentCalls = 0;
    let createDocCalls = 0;
    library.getDocPath = async () => "";
    library.listNotebooks = async () => { throw new Error("must not list notebooks"); };
    library.createIndependentLibrary = async () => { independentCalls += 1; return {ok: false, message: "must not create"}; };
    library.createLibraryDoc = async () => { createDocCalls += 1; return {ok: false, message: "must not create"}; };
    const result = await bridge.createDefaultDoc();
    assert.equal(result.ok, false);
    assert.match(result.message, /暂时不可读/);
    assert.equal(independentCalls, 0);
    assert.equal(createDocCalls, 0);
});

test("设置页词库状态行允许长路径换行", () => {
    const scss = fs.readFileSync(path.join(__dirname, "../src/styles/index.scss"), "utf8");
    assert.match(scss, /\.xlc-settings-lexicon-path\s*\{[^}]*overflow-wrap:\s*anywhere;/s);
});

test("读绑定文档：分类前缀过滤普通片段，展开简码/别名/更新", async () => {
    const kernel = setup();
    const {bridge} = setupBridge(kernel);
    const bound = await bridge.bindDoc(DOC);
    assert.equal(bound.ok, true);
    assert.equal(bridge.isBound(), true);
    const entries = bridge.getEntries();
    assert.equal(entries.length, 2);
    const term = entries.find((entry) => entry.title === "工作复盘");
    assert.ok(term);
    assert.equal(term.kind, "term");
    assert.equal(term.shortcode, "gzfp");
    assert.equal(term.alias, "复盘, GZFP");
    assert.equal(term.category, "工作方法");
    assert.equal(term.status, "approved");
    assert.equal(term.usageCount, 4);
    assert.ok(term.updatedAt > 0);
    assert.ok(term.blockId);
    const filter = modules.filter;
    assert.equal(filter.filterLexiconItems(bridge.getItems(), {query: "会议"}).length, 1);
    assert.equal(filter.summarizeLexicon(bridge.getItems()).terms, 1);
    assert.equal(filter.summarizeLexicon(bridge.getItems()).phrases, 1);
});

test("元信息改写：预览 token → 确认写回；只动元信息块，正文不变", async () => {
    const kernel = setup();
    const {bridge} = setupBridge(kernel);
    await bridge.bindDoc(DOC);
    const beforeBody = kernel.kramdown[M1];
    const term = bridge.getEntries().find((entry) => entry.title === "工作复盘");
    assert.ok(term);
    const diff = await bridge.previewMetaEdit(term, {alias: "复盘, GZFP, JY"});
    assert.ok(diff.token);
    assert.equal(diff.rows.length, 1);
    assert.equal(diff.rows[0].field, "别名");
    assert.equal(diff.rows[0].after, "复盘, GZFP, JY");
    const applied = await bridge.applyMetaEdit(term, {alias: "复盘, GZFP, JY"}, diff.token);
    assert.equal(applied.ok, true);
    assert.equal(kernel.calls.update, 1);
    assert.equal(kernel.kramdown[M1], beforeBody);
    const refreshed = bridge.getEntries().find((entry) => entry.title === "工作复盘");
    assert.equal(refreshed.alias, "复盘, GZFP, JY");
});

test("元信息改写：只有标题+元信息、没有正文的词条预览并真正写回（topic#116）", async () => {
    const kernel = setup();
    kernel.exposeMarkdown = true;
    kernel.add("20261206120030-hd00004", "h", "h2", "## 只有元信息词条");
    kernel.add("20261206120031-blk0004", "p", undefined, "分类: 词库/词条/工作方法 · 别名: 甲, 乙");
    const {bridge} = setupBridge(kernel);
    await bridge.bindDoc(DOC);
    const entry = bridge.getEntries().find((item) => item.title === "只有元信息词条");
    assert.ok(entry);
    assert.equal(entry.bodyPreview, "");
    const diff = await bridge.previewMetaEdit(entry, {alias: "甲, 乙改"});
    assert.equal(diff.rows.length, 1);
    assert.equal(diff.rows[0].field, "别名");
    const applied = await bridge.applyMetaEdit(entry, {alias: "甲, 乙改"}, diff.token);
    assert.equal(applied.ok, true);
    assert.equal(kernel.calls.update, 1);
    assert.match(kernel.kramdown["20261206120031-blk0004"], /别名: 甲, 乙改/);
    const refreshed = bridge.getEntries().find((item) => item.title === "只有元信息词条");
    assert.equal(refreshed.alias, "甲, 乙改");
});

test("元信息改写：写入器跳过（无元信息行）时 previewMetaEdit 必须报错，不生成假差异", async () => {
    const kernel = setup();
    kernel.exposeMarkdown = true;
    kernel.add("20261206120035-hd00006", "h", "h1", "# 词库/词条/工作方法");
    kernel.add("20261206120040-hd00005", "h", "h2", "## 没有元信息行的词条");
    kernel.add("20261206120041-blk0005", "p", undefined, "只有正文，没有元信息行。");
    const {bridge} = setupBridge(kernel);
    await bridge.bindDoc(DOC);
    const entry = bridge.getEntries().find((item) => item.title === "没有元信息行的词条");
    assert.ok(entry);
    await assert.rejects(() => bridge.previewMetaEdit(entry, {alias: "改不了"}), /元信息行/);
    assert.equal(kernel.calls.update, 0);
});

test("AI 候选：查重后只追加新词，重复候选跳过；取消/未确认不写", async () => {
    const kernel = setup();
    const {bridge} = setupBridge(kernel);
    await bridge.bindDoc(DOC);
    const service = new (modules.ai.LexiconAiService)(
        {enabled: true, shareContent: true},
        async () => JSON.stringify([
            {text: "绿电交易", kind: "term", shortcode: "ldjy", aliases: ["绿证"], category: "行业/新能源", tags: ["术语"], confidence: 0.9, reason: "p1", body: "绿色电力证书交易。"},
            {text: "工作复盘", kind: "term", shortcode: "gzfp", aliases: ["复盘"], category: "工作方法", tags: ["术语"], confidence: 0.99, reason: "p2", body: "重复项。"},
        ]),
    );
    const beforeAppend = kernel.calls.append;
    const result = await service.suggest({scope: "note", text: "绿电交易与工作复盘"}, {
        dedupe: (draft) => bridge.dedupeCandidate({title: draft.text, aliases: draft.aliases}),
    });
    // 仅调用 suggest 不写
    assert.equal(kernel.calls.append, beforeAppend);
    assert.equal(result.candidates[1].dedupe.status, "existing");
    const added = await bridge.addCandidates(result.candidates.filter((candidate) => candidate.dedupe.status === "new"));
    assert.equal(added.ok, true);
    assert.equal(added.added, 1);
    assert.equal(kernel.calls.append, beforeAppend + 1);
    const entries = bridge.getEntries();
    assert.ok(entries.some((entry) => entry.title === "绿电交易"));
    assert.equal(entries.filter((entry) => entry.title === "工作复盘").length, 1);
});

test("剪贴板自动读取默认开启，可显式关闭", () => {
    const storage = modules.storage;
    assert.equal(storage.normalizeState(null).clipboardAutoReadOnFocus, true);
    assert.equal(storage.normalizeState({}).clipboardAutoReadOnFocus, true);
    assert.equal(storage.normalizeState({clipboardAutoReadOnFocus: false}).clipboardAutoReadOnFocus, false);
});

test("侧车：只保存绑定 ID、导出时间与指纹，不保存词库正文", () => {
    const storage = modules.storage;
    const state = storage.normalizeState({
        lexiconDocId: DOC,
        lexiconExportBaseline: {exportedAt: "2026-12-06T12:00:00+08:00", fingerprints: {[DOC]: "abc123"}},
    });
    assert.equal(state.lexiconDocId, DOC);
    assert.equal(state.lexiconExportBaseline.exportedAt, "2026-12-06T12:00:00+08:00");
    assert.equal(state.lexiconExportBaseline.fingerprints[DOC], "abc123");
    const defaultState = storage.normalizeState(null);
    assert.equal(defaultState.lexiconDocId, undefined);
    assert.equal(defaultState.lexiconExportBaseline, undefined);
    const invalid = storage.normalizeState({lexiconDocId: "not-a-doc", lexiconExportBaseline: {fingerprints: {"x": 1}}});
    assert.equal(invalid.lexiconDocId, undefined);
});

test("导出：按当前筛选 ID 与简码策略过滤", async () => {
    const kernel = setup();
    const {bridge} = setupBridge(kernel);
    await bridge.bindDoc(DOC);
    const term = bridge.getEntries().find((entry) => entry.kind === "term");
    assert.ok(term);
    const onlyTerm = bridge.buildExport("rime", {includePhrases: true, entryIds: [term.id], shortcodeStrategy: "keep"});
    assert.equal(onlyTerm.count, 1);
    assert.match(onlyTerm.text, /工作复盘/);
    assert.doesNotMatch(onlyTerm.text, /会议纪要开头/);
});

test("导出：缺简码跳过时在结果里累计 skippedCount", async () => {
    const kernel = setup();
    const {bridge} = setupBridge(kernel);
    await bridge.bindDoc(DOC);
    const draft = {
        kind: "term",
        title: "无简码词",
        body: "用于验证缺简码跳过计数。",
        shortcode: "",
        aliases: [],
        category: "词库/词条/工作方法",
        tags: [],
        status: "approved",
    };
    const added = await bridge.addDrafts([draft]);
    assert.equal(added.ok, true);
    const entry = bridge.getEntries().find((item) => item.title === "无简码词");
    assert.ok(entry);
    const out = bridge.buildExport("rime", {includePhrases: true, entryIds: [entry.id], shortcodeStrategy: "skip"});
    assert.equal(out.count, 0);
    assert.equal(out.skippedCount, 1);
});

test("导出：增量基线只覆盖本次导出作用域，第二次不重复、子集导出不漏条目", async () => {
    const kernel = setup();
    const {bridge} = setupBridge(kernel);
    await bridge.bindDoc(DOC);

    // 首次增量：全部导出并记录基线
    const full = bridge.buildExport("delta", {includePhrases: true});
    assert.equal(full.count, 2, "首次增量应包含词条与短语");
    bridge.recordExportBaseline(full);

    // 同口径再导一次：必须收敛为 0，而不是因简码冒号/未导出条目而永远全量
    const second = bridge.buildExport("delta", {includePhrases: true});
    assert.equal(second.count, 0, "未改动时增量应为 0 条");

    // 只导出词条子集：未导出的短语必须保持“未同步”，下次仍出现
    const term = bridge.getEntries().find((entry) => entry.kind === "term");
    assert.ok(term);
    const subset = bridge.buildExport("delta", {includePhrases: true, entryIds: [term.id]});
    assert.equal(subset.count, 0, "子集中的词条未改动，不应重复导出");
    bridge.recordExportBaseline(subset);
    const third = bridge.buildExport("delta", {includePhrases: true});
    assert.equal(third.count, 1, "被过滤掉的短语应重新进入增量清单");
    assert.match(third.text, /会议纪要开头/);
});

test("元信息编辑：清空分类回到词条根分类，不把“未分类”写成真实子分类", async () => {
    const kernel = setup();
    const {bridge} = setupBridge(kernel);
    await bridge.bindDoc(DOC);
    const entry = bridge.getEntries().find((item) => item.title === "工作复盘");
    assert.ok(entry);
    assert.equal(entry.category, "工作方法");

    const diff = await bridge.previewMetaEdit(entry, {category: ""});
    assert.equal(diff.rows.some((row) => row.field === "分类"), true);
    const result = await bridge.applyMetaEdit(entry, {category: ""}, diff.token);
    assert.equal(result.ok, true);
    assert.match(kernel.kramdown[B1], /分类: 词库\/词条(?:\s|·|$)/);
    assert.doesNotMatch(kernel.kramdown[B1], /未分类/);
});

test("UI：编辑资料只提交实际改动字段，“未分类”占位不参与写回", async () => {
    const outfile = path.join(__dirname, ".build", "lexicon-meta-patch.cjs");
    esbuild.buildSync({
        entryPoints: [path.join(__dirname, "..", "src", "ui", "lexicon-view.ts")],
        outfile,
        bundle: true,
        format: "cjs",
        platform: "node",
        target: "node18",
        logLevel: "error",
    });
    const {buildMetaPatchFromForm} = require(outfile);
    const entry = {
        id: "xlc-1", kind: "term", title: "工作复盘", status: "approved",
        shortcode: "gzfp", alias: "复盘", category: "未分类", tags: ["术语", "客户"],
    };
    // 未改动的“未分类”和原值都不得进入 patch
    assert.deepEqual(buildMetaPatchFromForm(entry, {
        shortcode: "gzfp", alias: "复盘", category: "", tags: ["术语", "客户"],
    }), {});
    // 只改别名：只带 alias
    assert.deepEqual(buildMetaPatchFromForm(entry, {
        shortcode: "gzfp", alias: "复盘2", category: "", tags: ["客户", "术语"],
    }), {alias: "复盘2"});
    // 清空分类：带空串，由 bridge 归一为根分类
    const withSub = {...entry, category: "工作方法"};
    assert.deepEqual(buildMetaPatchFromForm(withSub, {
        shortcode: "gzfp", alias: "复盘", category: "", tags: ["术语", "客户"],
    }), {category: ""});
});

test("导出：8 个目标均可由绑定词库生成，快照含 SHA-256", async () => {
    const kernel = setup();
    const {bridge} = setupBridge(kernel);
    await bridge.bindDoc(DOC);
    const targets = ["rime", "sogou", "doubao", "apple", "typefree-android", "typefree-macos", "delta", "snapshot"];
    for (const target of targets) {
        const out = bridge.buildExport(target, {includePhrases: true, baseline: {exportedAt: "2026-12-01T00:00:00+08:00", fingerprints: {}}});
        assert.equal(out.target, target);
        assert.ok(typeof out.text === "string");
        assert.ok(out.text.length > 0, target);
        assert.ok(out.filename, target);
    }
    const snapshot = bridge.buildExport("snapshot", {includePhrases: true});
    assert.match(snapshot.text, /"schema": "xlc-lexicon\/1"/);
    assert.match(snapshot.text, /"checksum": "[0-9a-f]{64}"/);
    // 记录基线只改侧车，不写文档
    const before = kernel.calls.append + kernel.calls.update;
    bridge.recordExportBaseline(bridge.buildExport("delta", {includePhrases: true}));
    assert.equal(kernel.calls.append + kernel.calls.update, before);
});
test("新建标准文档：首次读取快照暂时失败时短重试绑定，避免首击无响应", async () => {
    const kernel = setup();
    const original = kernel.request.bind(kernel);
    let failures = 1;
    kernel.request = async (endpoint, payload = {}) => {
        if (endpoint === "getChildBlocks" && failures > 0) {
            failures -= 1;
            throw new Error("document metadata is not ready");
        }
        return original(endpoint, payload);
    };
    const {bridge, appended} = setupBridge(kernel);
    const result = await bridge.createDefaultDoc();
    assert.equal(result.ok, true);
    assert.equal(bridge.isBound(), true);
    assert.equal(appended(), 1);
});
test("新建标准文档：首次 createIndependentLibrary 瞬时失败后重试成功，不重复建库", async () => {
    const kernel = setup();
    const {bridge, library, appended} = setupBridge(kernel);
    const original = library.createIndependentLibrary.bind(library);
    const notebooks = [];
    let attempts = 0;
    library.listNotebooks = async () => ({ok: true, data: notebooks.map((nb) => ({id: nb.id, name: nb.name}))});
    library.listNotebookDocs = async () => ({ok: true, data: []});
    library.createIndependentLibrary = async (...args) => {
        attempts += 1;
        if (attempts === 1) return {ok: false, code: "kernel-error", message: "document metadata is not ready"};
        const created = await original(...args);
        if (created.ok) notebooks.push({id: created.data.notebookId, name: "小驴个人词库"});
        return created;
    };
    const result = await bridge.createDefaultDoc();
    assert.equal(result.ok, true);
    assert.equal(attempts, 2);
    assert.equal(notebooks.length, 1);
    assert.equal(bridge.isBound(), true);
    assert.equal(appended(), 1, "只在新建成功时写一次模板");
});

test("新建标准文档：建本报错但笔记本已落地时，重试只补建文档不重复建本", async () => {
    const kernel = setup();
    const {bridge, library, appended} = setupBridge(kernel);
    const notebooks = [];
    let listCalls = 0;
    let createIndependentCalls = 0;
    let createDocCalls = 0;
    library.listNotebooks = async () => {
        listCalls += 1;
        return {ok: true, data: notebooks.map((nb) => ({id: nb.id, name: nb.name}))};
    };
    library.listNotebookDocs = async () => ({ok: true, data: []});
    library.createIndependentLibrary = async () => {
        createIndependentCalls += 1;
        // 模拟内核实际已建本却返回失败：同名笔记本出现在下一次 listNotebooks 中。
        notebooks.push({id: "20261206120000-nb00001", name: "小驴个人词库"});
        return {ok: false, code: "kernel-error", message: "createNotebook returned no valid notebook id"};
    };
    library.createLibraryDoc = async () => {
        createDocCalls += 1;
        return {ok: true, data: {docId: DOC}};
    };
    const result = await bridge.createDefaultDoc();
    assert.equal(result.ok, true);
    assert.ok(listCalls >= 2, "重试前应重新列出笔记本");
    assert.equal(createIndependentCalls, 1, "报错后重试不得再次建本");
    assert.equal(createDocCalls, 1, "只补建一次《个人词库》文档");
    assert.equal(notebooks.length, 1, "不得出现两个同名笔记本");
    assert.equal(bridge.isBound(), true);
    assert.equal(appended(), 1);
});

test("新建标准文档：持续建本失败时返回真实错误，不吞错", async () => {
    const kernel = setup();
    const {bridge, library} = setupBridge(kernel);
    let attempts = 0;
    library.createIndependentLibrary = async () => {
        attempts += 1;
        return {ok: false, code: "kernel-error", message: "document metadata is not ready"};
    };
    const result = await bridge.createDefaultDoc();
    assert.equal(result.ok, false);
    assert.match(result.message, /metadata is not ready/);
    assert.equal(attempts, 4, "首次 + 3 次重试");
    assert.equal(bridge.isBound(), false);
});

test("手动新建：addDrafts 追加待审核词条并即时刷新，重复标题被拦截", async () => {
    const kernel = setup();
    const {bridge} = setupBridge(kernel);
    await bridge.bindDoc(DOC);
    const draft = {
        kind: "term",
        title: "客户拜访",
        body: "拜访前确认目标、参会人和后续动作。",
        shortcode: "khbf",
        aliases: ["拜访"],
        category: "词库/词条/客户",
        tags: ["客户"],
        status: "pending",
    };
    const result = await bridge.addDrafts([draft]);
    assert.equal(result.ok, true);
    assert.equal(result.added, 1);
    assert.equal(kernel.calls.append, 1);
    const entry = bridge.getEntries().find((item) => item.title === "客户拜访");
    assert.ok(entry);
    assert.equal(entry.status, "pending");
    assert.equal(entry.shortcode, "khbf");

    const duplicate = await bridge.addDrafts([{...draft, shortcode: "khbf2"}]);
    assert.equal(duplicate.ok, false);
    assert.equal(duplicate.added, 0);
    assert.equal(kernel.calls.append, 1, "冲突时不得再次 append");
});

function buildBrowserViewBundle() {
    const outfile = path.join(__dirname, ".build", "lexicon-view-browser.js");
    esbuild.buildSync({
        stdin: {
            contents: 'import {LexiconView} from "../src/ui/lexicon-view"; import {LexiconEntryDialog} from "../src/ui/lexicon-entry-dialog"; window.__LexiconView = LexiconView; window.__LexiconEntryDialog = LexiconEntryDialog;',
            resolveDir: __dirname,
            sourcefile: "lexicon-view-browser-entry.ts",
            loader: "ts",
        },
        outfile,
        bundle: true,
        format: "iife",
        platform: "browser",
        target: "chrome120",
        sourcemap: false,
        logLevel: "warning",
    });
    return fs.readFileSync(outfile, "utf8");
}

test("DOM：空态点击「新建标准文档」触发 onCreateDoc 并刷新列表", async (t) => {
    let chromium;
    try {
        ({chromium} = require("playwright"));
    } catch {
        t.skip("playwright unavailable");
        return;
    }
    let browser = null;
    try {
        browser = await chromium.launch({channel: "chrome", headless: true});
    } catch (error) {
        t.skip(`chrome unavailable: ${error.message}`);
        return;
    }
    try {
        const page = await browser.newPage();
        await page.setContent("<!doctype html><html><body><div id=lexicon-host></div></body></html>");
        await page.addScriptTag({content: buildBrowserViewBundle()});
        const result = await page.evaluate(async () => {
            const host = document.getElementById("lexicon-host");
            let entries = [];
            let calls = 0;
            const view = new window.__LexiconView(host, {
                getEntries: () => entries,
                onCreateDoc: async () => {
                    calls += 1;
                    entries = [{id: "dom-create-1", kind: "term", title: "新建词条", status: "approved"}];
                },
                onBindDoc: async () => {},
                onNotify: () => {},
                t: (_key, fallback) => fallback,
            });
            const button = Array.from(host.querySelectorAll("button")).find((node) => node.textContent.includes("新建标准文档"));
            if (!button) return {found: false, calls, rows: 0};
            button.click();
            await new Promise((resolve) => setTimeout(resolve, 80));
            view.refresh();
            return {found: true, calls, rows: host.querySelectorAll(".xlc-lexicon-row").length};
        });
        assert.equal(result.found, true);
        assert.equal(result.calls, 1, "点击空态按钮应调用 onCreateDoc 一次");
        assert.ok(result.rows >= 1, "onCreateDoc 后列表应刷新出词条");
    } finally {
        await browser.close().catch(() => undefined);
    }
});

test("DOM：词库头部显示「当前位置：🐴 小驴生态 / 个人词库」", async (t) => {
    let chromium;
    try {
        ({chromium} = require("playwright"));
    } catch {
        t.skip("playwright unavailable");
        return;
    }
    let browser = null;
    try {
        browser = await chromium.launch({channel: "chrome", headless: true});
    } catch (error) {
        t.skip(`chrome unavailable: ${error.message}`);
        return;
    }
    try {
        const page = await browser.newPage();
        await page.setContent("<!doctype html><html><body><div id=lexicon-host></div></body></html>");
        await page.addScriptTag({content: buildBrowserViewBundle()});
        const result = await page.evaluate(() => {
            const host = document.getElementById("lexicon-host");
            new window.__LexiconView(host, {
                getEntries: () => [],
                getDocPath: () => "/🐴 小驴生态/个人词库",
                t: (_key, fallback) => fallback,
            });
            const location = host.querySelector(".xlc-lexicon-location");
            return {text: location?.textContent ?? "", hidden: location?.hidden ?? null};
        });
        assert.equal(result.text, "当前位置：🐴 小驴生态 / 个人词库");
        assert.equal(result.hidden, false);
    } finally {
        await browser.close().catch(() => undefined);
    }
});

test("DOM：新建词条弹窗把标题/正文/分类交给 addDrafts 回调", async (t) => {
    let chromium;
    try {
        ({chromium} = require("playwright"));
    } catch {
        t.skip("playwright unavailable");
        return;
    }
    let browser = null;
    try {
        browser = await chromium.launch({channel: "chrome", headless: true});
    } catch (error) {
        t.skip(`chrome unavailable: ${error.message}`);
        return;
    }
    try {
        const page = await browser.newPage();
        await page.setContent("<!doctype html><html><body></body></html>");
        await page.addScriptTag({content: buildBrowserViewBundle()});
        const result = await page.evaluate(async () => {
            let captured = null;
            const dialog = new window.__LexiconEntryDialog({
                onSave: async (draft) => { captured = draft; return {ok: true, added: 1, skipped: 0}; },
                t: (_key, fallback) => fallback,
            });
            dialog.open({kind: "term", title: "客户拜访", body: "拜访前确认目标、参会人和后续动作。"});
            const save = [...document.querySelectorAll("button")].find((node) => node.textContent.includes("追加到词库"));
            save?.click();
            await new Promise((resolve) => setTimeout(resolve, 80));
            return {captured, closed: document.querySelectorAll(".xlc-lexicon-modal").length === 0};
        });
        assert.ok(result.captured, "应调用 onSave");
        assert.equal(result.captured.kind, "term");
        assert.equal(result.captured.title, "客户拜访");
        assert.equal(result.captured.body, "拜访前确认目标、参会人和后续动作。");
        assert.ok(result.captured.category.startsWith("词库/词条/"));
        assert.equal(result.captured.status, "approved");
        assert.equal(result.closed, true);
    } finally {
        await browser.close().catch(() => undefined);
    }
});

test("DOM：新建标准文档失败时触发错误通知，未挂载时回退内联提示", async (t) => {
    let chromium;
    try {
        ({chromium} = require("playwright"));
    } catch {
        t.skip("playwright unavailable");
        return;
    }
    let browser = null;
    try {
        browser = await chromium.launch({channel: "chrome", headless: true});
    } catch (error) {
        t.skip(`chrome unavailable: ${error.message}`);
        return;
    }
    try {
        const page = await browser.newPage();
        await page.setContent("<!doctype html><html><body></body></html>");
        await page.addScriptTag({content: buildBrowserViewBundle()});
        const result = await page.evaluate(async () => {
            const makeView = (id, withNotify) => {
                const host = document.createElement("div");
                host.id = id;
                document.body.appendChild(host);
                const events = [];
                new window.__LexiconView(host, {
                    getEntries: () => [],
                    onCreateDoc: async () => {
                        throw new Error("建库失败：内核未就绪");
                    },
                    onBindDoc: async () => {},
                    ...(withNotify ? {onNotify: (message, kind) => events.push({message, kind})} : {}),
                    t: (_key, fallback) => fallback,
                });
                const button = Array.from(host.querySelectorAll("button")).find((node) => node.textContent.includes("新建标准文档"));
                return {host, events, button};
            };
            const first = makeView("notify-host", true);
            first.button?.click();
            await new Promise((resolve) => setTimeout(resolve, 100));
            const second = makeView("inline-host", false);
            second.button?.click();
            await new Promise((resolve) => setTimeout(resolve, 100));
            const toast = second.host.querySelector(".xlc-lexicon-inline-toast");
            return {
                firstFound: Boolean(first.button),
                events: first.events,
                secondFound: Boolean(second.button),
                toastText: toast?.textContent || "",
                toastError: toast?.classList.contains("is-error") || false,
                toastVisible: toast?.classList.contains("is-visible") || false,
            };
        });
        assert.equal(result.firstFound, true);
        assert.equal(result.events.length, 1, "失败应触发一次错误通知");
        assert.equal(result.events[0].kind, "error");
        assert.match(result.events[0].message, /建库失败/);
        assert.equal(result.secondFound, true);
        assert.match(result.toastText, /建库失败/, "未挂载 onNotify 时仍应显示内联错误");
        assert.equal(result.toastError, true);
        assert.equal(result.toastVisible, true);
    } finally {
        await browser.close().catch(() => undefined);
    }
});

test("DOM：个人词库桌面右上角提供关闭按钮并回调 onClose", async (t) => {
    let chromium;
    try {
        ({chromium} = require("playwright"));
    } catch {
        t.skip("playwright unavailable");
        return;
    }
    let browser = null;
    try {
        browser = await chromium.launch({channel: "chrome", headless: true});
    } catch (error) {
        t.skip(`chrome unavailable: ${error.message}`);
        return;
    }
    try {
        const page = await browser.newPage();
        await page.setContent("<!doctype html><html><body><div id=lexicon-host></div></body></html>");
        await page.addScriptTag({content: buildBrowserViewBundle()});
        const result = await page.evaluate(async () => {
            const host = document.getElementById("lexicon-host");
            let closeCalls = 0;
            const view = new window.__LexiconView(host, {
                getEntries: () => [{id: "dom-close-1", kind: "term", title: "工作复盘", shortcode: "gzfp", status: "approved"}],
                onClose: () => { closeCalls += 1; },
                onNotify: () => {},
                t: (_key, fallback) => fallback,
            });
            const close = host.querySelector(".xlc-lexicon-close-btn");
            if (!close) return {found: false, closeCalls};
            close.click();
            view.refresh();
            return {found: true, closeCalls, label: close.getAttribute("aria-label"), tag: close.tagName};
        });
        assert.equal(result.found, true, "桌面词库头部必须渲染关闭按钮");
        assert.equal(result.tag, "BUTTON");
        assert.equal(result.label, "关闭");
        assert.equal(result.closeCalls, 1, "点击关闭必须回调 onClose 一次");
    } finally {
        await browser.close().catch(() => undefined);
    }
});
