// 个人词库受控写入器（Batch 1B）：预览、指纹、幂等追加、元信息改写与越界拒绝。
// 直接运行：node --test --test-timeout=30000 tests/lexicon-writer.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const esbuild = require("esbuild");

function loadModules() {
    const outfile = path.join(__dirname, ".build", "lexicon-writer.cjs");
    fs.mkdirSync(path.dirname(outfile), {recursive: true});
    esbuild.buildSync({
        stdin: {
            contents: [
                'import * as contract from "../src/model/lexicon-contract";',
                'import * as writer from "../src/model/lexicon-writer";',
                "export { contract, writer };",
            ].join("\n"),
            resolveDir: __dirname,
            sourcefile: "lexicon-writer-entry.ts",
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

const {contract, writer} = loadModules();
const DOC = "20261206120000-doclex1";
const OTHER = "20261206120000-docoth1";
const H1 = "20261206120000-hd00001";
const B1 = "20261206120001-blk0001";
const H2 = "20261206120010-hd00002";
const B2 = "20261206120011-blk0002";
const H3 = "20261206120020-hd00003";
const B3 = "20261206120021-blk0003";
const H4 = "20261206120030-hd00004";
const B4 = "20261206120031-blk0004";
const H5 = "20261206120040-hd00005";
const B5 = "20261206120041-blk0005";
const H6 = "20261206120050-hd00006";
const BM1 = "20261206120002-blk0002";
const BM2 = "20261206120012-blk0012";
const BM3 = "20261206120022-blk0022";
const BM4 = "20261206120032-blk0032";
const BM6 = "20261206120052-blk0052";
const H0 = "20261206120060-hd00007";

let idSeq = 0;
function nextId() {
    idSeq += 1;
    return `20261206130000-${String(idSeq).padStart(7, "0")}`;
}

function createKernel() {
    const children = [];
    const kramdown = {};
    const attrs = {};
    const calls = {append: 0, update: 0, appendPayloads: [], updatePayloads: [], childBlocks: 0, kramdownBatches: 0, kramdownSingle: 0};
    let tick = 120000;
    let exposeMarkdown = false;
    const omittedMarkdownIds = new Set();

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
        const heading = lines[0] || "## ";
        const headingId = add(nextId(), "h", "h2", heading);
        const meta = lines[1] || "";
        if (meta) add(nextId(), "p", undefined, meta);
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
        touch,
        get exposeMarkdown() { return exposeMarkdown; },
        set exposeMarkdown(value) { exposeMarkdown = Boolean(value); },
        omitMarkdown(id) { omittedMarkdownIds.add(id); },
        async request(endpoint, payload = {}) {
            if (endpoint === "getChildBlocks") {
                calls.childBlocks += 1;
                return children.map((child) => (
                    exposeMarkdown && !omittedMarkdownIds.has(child.id) && typeof kramdown[child.id] === "string"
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
                calls.appendPayloads.push({...payload});
                return appendMarkdown(payload.data);
            }
            if (endpoint === "updateBlock") {
                calls.update += 1;
                calls.updatePayloads.push({...payload});
                kramdown[payload.id] = payload.data;
                touch(payload.id);
                return {};
            }
            throw new Error(`unexpected endpoint ${endpoint}`);
        },
    };
}

function buildKernel() {
    const k = createKernel();
    k.add(H1, "h", "h2", "## 工作复盘 :gzfp");
    k.add(B1, "p", undefined, "分类: 词库/词条/工作方法 · 别名: 复盘, GZFP · 标签: #术语#");
    k.add(BM1, "p", undefined, "主营新能源与新材料投资；内部常简称“复盘”。");

    k.add(H2, "h", "h2", "## 会议纪要开头 :hyjy");
    k.add(B2, "p", undefined, "分类: 词库/短语/会议 · 别名: 会议模板 · 标签: #常用语#");
    k.add(BM2, "p", undefined, "会议主题：\n时间：\n参会人：");

    k.add(H3, "h", "h2", "## 普通片段");
    k.add(B3, "p", undefined, "分类: 工作/邮件");
    k.add(BM3, "p", undefined, "这是普通片段正文，不应进入词库。");

    k.add(H4, "h", "h2", "## 待定术语");
    k.add(B4, "p", undefined, "分类: 词库/词条 · 标签: #待审核#");
    k.add(BM4, "p", undefined, "待确认的释义。");

    k.add(H5, "h", "h2", "## 只有元信息的空壳");
    k.add(B5, "p", undefined, "分类: 词库/词条 · 别名: 空壳");

    k.add(H0, "h", "h1", "# 词库/词条");
    k.add(H6, "h", "h2", "## 没有元信息行的条目");
    k.add(BM6, "p", undefined, "只有正文，没有元信息行。");
    return k;
}

function makeWriter(kernel) {
    return writer.createLexiconWriter({kernel, boundDocId: DOC, now: () => 1765000000000});
}

test("readSnapshot：kramdown 读取不完整时 fail-closed，preview/append 零写入", async () => {
    const k = buildKernel();
    const original = k.request.bind(k);
    k.request = async (endpoint, payload = {}) => {
        if (endpoint === "getBlockKramdowns" || endpoint === "getBlockKramdown") {
            throw new Error("temporary read failure");
        }
        return original(endpoint, payload);
    };
    const w = makeWriter(k);
    await assert.rejects(
        () => w.previewAdd([{title: "源网荷储", kind: "term", body: "新词", category: "词库/词条/行业"}]),
        /incomplete/,
    );
    await assert.rejects(
        () => w.append({docId: DOC, batchId: "20261206130000-batch01", fingerprint: "fp", entries: []}),
        /incomplete/,
    );
    assert.equal(k.calls.append, 0);
});

test("readSnapshot：词库条目过滤、无正文元信息条目仍入库、updated 可读", async () => {
    const k = buildKernel();
    const w = makeWriter(k);
    const snapshot = await w.readSnapshot();
    assert.equal(snapshot.docId, DOC);
    assert.ok(snapshot.fingerprint);
    assert.equal(snapshot.sections.length, 6); // H5 保留在共享 sections 中（向后兼容）
    const shell = snapshot.sections.find((section) => section.headingBlockId === H5);
    assert.ok(shell);
    assert.equal(shell.metaOnly, true);
    const items = snapshot.sections.map(contract.buildLexiconItem).filter(Boolean);
    assert.equal(items.length, 5);
    assert.deepEqual(items.map((item) => item.title).sort(), ["会议纪要开头", "待定术语", "没有元信息行的条目", "只有元信息的空壳", "工作复盘"].sort());
    const shellItem = items.find((item) => item.title === "只有元信息的空壳");
    assert.equal(shellItem.bodyMarkdown, "");
    assert.equal(shellItem.category, "词库/词条");
    assert.deepEqual(shellItem.aliases, ["空壳"]);
    assert.equal(snapshot.updatedByBlockId[H1], "20261206120000");
});

test("readDisplaySnapshot：优先使用 getChildBlocks.markdown，不逐块取 kramdown；缺字段回退完整快照", async () => {
    const k = buildKernel();
    k.exposeMarkdown = true;
    const w = makeWriter(k);
    const display = await w.readDisplaySnapshot();
    assert.equal(k.calls.kramdownBatches, 0, "展示快照不得整批/分批转换 kramdown");
    assert.equal(k.calls.kramdownSingle, 0, "展示快照不得逐块兜底 kramdown");
    const items = display.sections.map(contract.buildLexiconItem).filter(Boolean);
    assert.equal(items.length, 5);
    assert.ok(items.some((item) => item.title === "只有元信息的空壳" && item.bodyMarkdown === ""));

    const k2 = buildKernel();
    const w2 = makeWriter(k2);
    const fallback = await w2.readDisplaySnapshot();
    assert.ok(k2.calls.kramdownBatches > 0, "旧内核缺 markdown 字段时必须回退完整 kramdown 快照");
    assert.equal(fallback.sections.length, 6);
});

test("readDisplaySnapshot：个别空块缺 markdown（真机空段落）只逐块补取，不回退整篇 kramdown 慢路径", async () => {
    const k = buildKernel();
    k.exposeMarkdown = true;
    const EMPTY = "20261206130000-emptyp1";
    k.add(EMPTY, "p", undefined, "");
    k.omitMarkdown(EMPTY);
    const w = makeWriter(k);
    const display = await w.readDisplaySnapshot();
    assert.equal(k.calls.kramdownBatches, 0, "不得因单个空块回退整批 kramdown");
    assert.equal(k.calls.kramdownSingle, 1, "只对缺 markdown 的空块逐块补取");
    const items = display.sections.map(contract.buildLexiconItem).filter(Boolean);
    assert.equal(items.length, 5);
    assert.ok(items.some((item) => item.title === "只有元信息的空壳" && item.bodyMarkdown === ""));
});

test("readSnapshot：超过 100 块时分批读取 kramdown，仍保持顺序与 fail-closed", async () => {
    const k = createKernel();
    for (let index = 1; index <= 205; index += 1) {
        const suffix = `c${String(index).padStart(4, "0")}00`;
        k.add(`20261206130000-${suffix}`, "h", "h2", `## 大词库词条 ${index}`);
        k.add(`20261206130001-${suffix}`, "p", undefined, `分类: 词库/词条/批量 · 别名: 别名${index}`);
    }
    const w = makeWriter(k);
    const snapshot = await w.readSnapshot();
    assert.equal(snapshot.sections.length, 205);
    assert.equal(snapshot.sections.filter((section) => section.metaOnly).length, 205);
    const items = snapshot.sections.map(contract.buildLexiconItem).filter(Boolean);
    assert.equal(items.length, 205);
    assert.equal(k.calls.kramdownBatches, 5, "410 块应按 100 块一批拆成 5 批");
    assert.equal(k.calls.kramdownSingle, 0);
});

test("previewAdd：标题重复、别名重复、批次内重复与非法分类", async () => {
    const k = buildKernel();
    const w = makeWriter(k);
    const preview = await w.previewAdd([
        {title: "源网荷储", kind: "term", shortcode: ":ywhc", category: "词库/词条/行业/储能", aliases: ["源网荷储一体化"], body: "电源、电网、负荷、储能协同运行。"},
        {title: "工作复盘", kind: "term", body: "标题重复"},
        {title: "复盘", kind: "term", body: "别名重复"},
        {title: "客户跟进回复", kind: "phrase", category: "词库/短语/客户", body: "已收到，我们内部先核对一版。"},
        {title: "错误分类", kind: "term", category: "工作", body: "不应入库"},
        {title: "", kind: "term", body: "空标题"},
    ]);
    assert.equal(preview.ok, false);
    assert.equal(preview.additions.length, 2);
    assert.deepEqual(preview.additions.map((draft) => draft.title), ["源网荷储", "客户跟进回复"]);
    assert.equal(preview.skipped.filter((entry) => entry.reason === "duplicate").length, 2);
    assert.equal(preview.conflicts.length, 2);
    assert.equal(preview.plan, undefined);
});

test("previewAdd：同一批次内标题/别名冲突", async () => {
    const k = buildKernel();
    const w = makeWriter(k);
    const preview = await w.previewAdd([
        {title: "新词 A", kind: "term", aliases: ["共享别名"], body: "正文 A"},
        {title: "新词 B", kind: "term", aliases: ["共享别名"], body: "正文 B"},
    ]);
    assert.equal(preview.additions.length, 1);
    assert.equal(preview.skipped[0].reason, "duplicate-in-batch");
});

test("previewAdd：>50 条批次直接拦截", async () => {
    const k = buildKernel();
    const w = makeWriter(k);
    const drafts = Array.from({length: 51}, (_, index) => ({title: `新词${index}`, kind: "term", body: "释义"}));
    const preview = await w.previewAdd(drafts);
    assert.equal(preview.ok, false);
    assert.equal(preview.reason, "batch-limit");
    assert.equal(preview.conflicts[0].reason, "batch-limit");
    assert.equal(k.calls.append, 0);
});

test("previewAdd/append：越界文档直接拒绝", async () => {
    const k = buildKernel();
    const w = makeWriter(k);
    const preview = await w.previewAdd([{title: "新词", kind: "term", body: "释义"}], {docId: OTHER});
    assert.equal(preview.reason, "doc-mismatch");
    const result = await w.append({docId: OTHER, batchId: "b1", fingerprint: "x", entries: []});
    assert.equal(result.reason, "doc-mismatch");
    assert.equal(k.calls.append, 0);
});

test("append：写 3 条、正文零改动、同 batchId 重试 0 新增", async () => {
    const k = buildKernel();
    const w = makeWriter(k);
    const beforeHeading = k.kramdown[H1];
    const beforeBody = k.kramdown[BM1];
    const preview = await w.previewAdd([
        {title: "源网荷储", kind: "term", shortcode: ":ywhc", category: "词库/词条/行业/储能", body: "电源、电网、负荷、储能协同运行。"},
        {title: "客户跟进回复", kind: "phrase", category: "词库/短语/客户", body: "已收到，我们内部先核对一版。"},
        {title: "会议纪要开头", kind: "phrase", category: "词库/短语/会议", body: "这是重复标题，应跳过"},
    ]);
    assert.equal(preview.ok, true);
    assert.equal(preview.additions.length, 2); // 第三条与现有 H2 标题重复
    const first = await w.append(preview.plan);
    assert.equal(first.status, "appended");
    assert.equal(first.added.length, 2);
    assert.ok(first.added.every((entry) => entry.blockId));
    assert.equal(k.calls.append, 2);
    assert.equal(k.kramdown[H1], beforeHeading);
    assert.equal(k.kramdown[BM1], beforeBody);

    const callsAfter = k.calls.append;
    const second = await w.append(preview.plan);
    assert.equal(second.status, "replayed");
    assert.equal(second.added.length, 0);
    assert.equal(k.calls.append, callsAfter);
});

test("append：文档指纹变化时中止，不写入", async () => {
    const k = buildKernel();
    const w = makeWriter(k);
    const preview = await w.previewAdd([{title: "源网荷储", kind: "term", body: "释义"}]);
    assert.equal(preview.ok, true);
    k.kramdown[BM1] += "（外部修改）";
    const result = await w.append(preview.plan);
    assert.equal(result.status, "stale");
    assert.equal(result.reason, "stale");
    assert.equal(k.calls.append, 0);
});

test("previewMeta：只生成元信息差异，正文/标题不动", async () => {
    const k = buildKernel();
    const w = makeWriter(k);
    const snapshot = await w.readSnapshot();
    const preview = await w.previewMeta([{
        headingBlockId: H1,
        expectedUpdated: snapshot.updatedByBlockId[H1],
        aliases: ["复盘股份", "GZFP"],
        category: "词库/词条/工作方法/投资",
        tags: ["术语", "客户"],
        status: "approved",
    }]);
    assert.equal(preview.ok, true);
    assert.equal(preview.changes.length, 1);
    assert.match(preview.changes[0].after, /分类: 词库\/词条\/工作方法\/投资/);
    assert.match(preview.changes[0].after, /别名: 复盘股份, GZFP/);
    assert.match(preview.changes[0].after, /标签: #术语# #客户#/);
    assert.ok(preview.changes[0].metaBlockId);
    assert.equal(k.calls.update, 0);
});

test("updateMeta：只 updateBlock 元信息块，标题与正文保持原样", async () => {
    const k = buildKernel();
    const w = makeWriter(k);
    const snapshot = await w.readSnapshot();
    const preview = await w.previewMeta([{
        headingBlockId: H1,
        expectedUpdated: snapshot.updatedByBlockId[H1],
        aliases: ["复盘股份", "GZFP"],
        category: "词库/词条/工作方法/投资",
        tags: ["术语", "客户"],
        status: "approved",
    }]);
    assert.equal(preview.ok, true);
    const beforeHeading = k.kramdown[H1];
    const beforeBody = k.kramdown[BM1];
    const result = await w.updateMeta(preview.plan);
    assert.equal(result.status, "updated");
    assert.deepEqual(result.updated, [preview.changes[0].metaBlockId]);
    assert.equal(k.calls.update, 1);
    assert.equal(k.calls.updatePayloads[0].id, preview.changes[0].metaBlockId);
    assert.equal(k.kramdown[H1], beforeHeading);
    assert.equal(k.kramdown[BM1], beforeBody);
    assert.match(k.kramdown[preview.changes[0].metaBlockId], /分类: 词库\/词条\/工作方法\/投资/);

    const callsAfter = k.calls.update;
    const replay = await w.updateMeta(preview.plan);
    assert.equal(replay.status, "replayed");
    assert.equal(k.calls.update, callsAfter);
});

test("previewMeta：标题自带简码时拒绝改简码", async () => {
    const k = buildKernel();
    const w = makeWriter(k);
    const preview = await w.previewMeta([{headingBlockId: H1, shortcode: ":newcode"}]);
    assert.equal(preview.ok, false);
    assert.equal(preview.conflicts[0].reason, "shortcode-in-title");
});

test("previewMeta：无元信息行跳过、分类与类型不符拒绝、updated 不符拒绝", async () => {
    const k = buildKernel();
    const w = makeWriter(k);
    const noMeta = await w.previewMeta([{headingBlockId: H6, shortcode: ":nometa"}]);
    assert.equal(noMeta.skipped.some((entry) => entry.reason === "no-meta-line"), true);

    const invalidCategory = await w.previewMeta([{headingBlockId: H1, category: "词库/短语/客户"}]);
    assert.equal(invalidCategory.conflicts[0].reason, "invalid-category");

    const stale = await w.previewMeta([{headingBlockId: H1, expectedUpdated: "20200101000000", aliases: ["x"]}]);
    assert.equal(stale.conflicts[0].reason, "stale");
});

test("previewMeta/updateMeta：只有标题+元信息、没有正文的词条也能预览并只改写元信息行（topic#116）", async () => {
    const k = createKernel();
    const HM = "20261206130000-meta001";
    const MM = "20261206130001-meta002";
    k.add(HM, "h", "h2", "## 只有元信息词条");
    k.add(MM, "p", undefined, "分类: 词库/词条/工作方法 · 别名: 甲, 乙");
    const w = makeWriter(k);
    const snapshot = await w.readSnapshot();
    const item = contract.buildLexiconItem(snapshot.sections[0]);
    assert.ok(item);
    assert.equal(item.bodyMarkdown, "");
    const preview = await w.previewMeta([{
        headingBlockId: HM,
        expectedUpdated: snapshot.updatedByBlockId[HM],
        aliases: ["甲", "乙改"],
    }]);
    assert.equal(preview.ok, true);
    assert.equal(preview.changes.length, 1);
    assert.equal(preview.changes[0].metaBlockId, MM);
    assert.match(preview.changes[0].after, /别名: 甲, 乙改/);
    const result = await w.updateMeta(preview.plan);
    assert.equal(result.status, "updated");
    assert.equal(result.updated[0], MM);
    assert.equal(k.kramdown[HM], "## 只有元信息词条");
    assert.match(k.kramdown[MM], /别名: 甲, 乙改/);
});

test("updateMeta：预览后文档变化则 stale，不写入", async () => {
    const k = buildKernel();
    const w = makeWriter(k);
    const snapshot = await w.readSnapshot();
    const preview = await w.previewMeta([{
        headingBlockId: H1,
        expectedUpdated: snapshot.updatedByBlockId[H1],
        aliases: ["复盘股份"],
    }]);
    assert.equal(preview.ok, true);
    k.touch(H1);
    const result = await w.updateMeta(preview.plan);
    assert.equal(result.status, "stale");
    assert.equal(k.calls.update, 0);
});

test("readSnapshot: getChildBlocks null fails closed; previewAdd/append/previewMeta write nothing", async () => {
    const k = buildKernel();
    const original = k.request.bind(k);
    k.request = async (endpoint, payload = {}) => {
        if (endpoint === "getChildBlocks") return null;
        return original(endpoint, payload);
    };
    const w = makeWriter(k);
    await assert.rejects(
        () => w.previewAdd([{title: "Broken response", kind: "term", body: "body"}], {docId: DOC}),
        /incomplete/,
    );
    await assert.rejects(
        () => w.append({docId: DOC, batchId: "20261206130000-batch01", fingerprint: "fp", entries: []}),
        /incomplete/,
    );
    await assert.rejects(() => w.previewMeta([]), /incomplete/);
    assert.equal(k.calls.append, 0);
    assert.equal(k.calls.update, 0);
});

test("readSnapshot: partially invalid getChildBlocks fails closed instead of appearing empty", async () => {
    const k = buildKernel();
    const original = k.request.bind(k);
    k.request = async (endpoint, payload = {}) => {
        if (endpoint === "getChildBlocks") return [{id: H1, type: "h", subtype: "h2"}, {id: "bad", type: "p"}];
        return original(endpoint, payload);
    };
    const w = makeWriter(k);
    await assert.rejects(
        () => w.previewAdd([{title: "Broken response", kind: "term", body: "body"}], {docId: DOC}),
        /incomplete/,
    );
    await assert.rejects(
        () => w.append({docId: DOC, batchId: "20261206130000-batch01", fingerprint: "fp", entries: []}),
        /incomplete/,
    );
    await assert.rejects(() => w.previewMeta([]), /incomplete/);
    assert.equal(k.calls.append, 0);
    assert.equal(k.calls.update, 0);
});

test("readSnapshot: batchGetBlockAttrs null/non-string entries fail closed; previewAdd/append/previewMeta write nothing", async () => {
    const invalidEntries = [
        null,
        {updated: 123},
        [],
        "not-an-object",
    ];
    for (const invalid of invalidEntries) {
        const k = buildKernel();
        const original = k.request.bind(k);
        k.request = async (endpoint, payload = {}) => {
            if (endpoint === "batchGetBlockAttrs") {
                const good = await original(endpoint, payload);
                return {...good, [H1]: invalid};
            }
            return original(endpoint, payload);
        };
        const w = makeWriter(k);
        await assert.rejects(
            () => w.previewAdd([{title: "Broken attrs", kind: "term", body: "body"}]),
            /incomplete/,
        );
        await assert.rejects(
            () => w.append({docId: DOC, batchId: "20261206130000-batch01", fingerprint: "fp", entries: []}),
            /incomplete/,
        );
        await assert.rejects(() => w.previewMeta([]), /incomplete/);
        assert.equal(k.calls.append, 0, `append must stay at zero for ${JSON.stringify(invalid)}`);
        assert.equal(k.calls.update, 0, `update must stay at zero for ${JSON.stringify(invalid)}`);
    }
});

test("CM-01 append/updateMeta：行首 {{ 变量行经 guardEmbedLines 垫片，避免写成语义被改写的嵌入查询块", async () => {
    // 1) appendBlock 入口：正文含行首 {{xlc:ask:姓名}}
    const k = buildKernel();
    const w = makeWriter(k);
    const preview = await w.previewAdd([
        {title: "默认变量片段", kind: "phrase", category: "词库/短语/测试", body: "{{xlc:ask:姓名}}"},
    ]);
    assert.equal(preview.ok, true);
    const appended = await w.append(preview.plan);
    assert.equal(appended.status, "appended");
    const appendData = k.calls.appendPayloads[k.calls.appendPayloads.length - 1].data;
    assert.ok(appendData.includes("\u200b{{xlc:ask:姓名}}"), "appendBlock 写入串必须包含垫片后的 ZWSP+{{");
    assert.ok(!/(^|\n)\{\{xlc:ask:姓名\}\}/.test(appendData), "appendBlock 写入串不得残留行首未垫的裸 {{");

    // 2) updateBlock 入口：元信息行同样过 guardEmbedLines
    const k2 = buildKernel();
    const w2 = makeWriter(k2);
    const snapshot = await w2.readSnapshot();
    const metaPlan = {
        docId: DOC,
        batchId: "20261206130000-meta001",
        fingerprint: snapshot.fingerprint,
        changes: [{
            headingBlockId: H1,
            metaBlockId: BM1,
            expectedUpdated: snapshot.updatedByBlockId[H1],
            before: k2.kramdown[BM1].trim(),
            after: "{{xlc:ask:姓名}}",
        }],
    };
    const updated = await w2.updateMeta(metaPlan);
    assert.equal(updated.status, "updated");
    const updatePayload = k2.calls.updatePayloads[k2.calls.updatePayloads.length - 1];
    assert.equal(updatePayload.id, BM1);
    assert.equal(updatePayload.data, "\u200b{{xlc:ask:姓名}}", "updateMeta 写入串必须为行首 {{ 垫 ZWSP 后的 kramdown");
});
