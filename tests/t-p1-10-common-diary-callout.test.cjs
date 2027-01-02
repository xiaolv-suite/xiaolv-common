"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {buildSync} = require("esbuild");

const ROOT = path.resolve(__dirname, "..");

function loadModule(relative) {
    const sourcePath = path.join(ROOT, relative);
    const built = buildSync({
        stdin: {contents: fs.readFileSync(sourcePath, "utf8"), resolveDir: path.dirname(sourcePath), sourcefile: sourcePath, loader: "ts"},
        bundle: true, platform: "node", format: "cjs", write: false, external: ["siyuan"],
        alias: {"@": path.join(ROOT, "src")}, loader: {".scss": "empty"}, logLevel: "silent",
    });
    const mod = {exports: {}};
    new Function("module", "exports", "require", built.outputFiles[0].text)(mod, mod.exports, (id) => id === "siyuan" ? require("./stub-siyuan.cjs") : require(id));
    return mod.exports;
}

test("T-P1-10 common 投影原语：同日跨仓聚合 1 个折叠 Callout、模板头零覆写、手改 fail-closed", async () => {
    const mod = loadModule("src/libs/core/lv-diary-callout.ts");
    const {LV_FOOTPRINT_ATTR, LV_FOOTPRINT_DATE_ATTR, LV_FOOTPRINT_HASH_ATTR, parseFootprintCalloutMarkdown, hashFootprintManagedLines, upsertDiaryFootprint, materializeLegacyBodyMarkdown} = mod;
    const docs = new Map();
    let seq = 0;
    const find = (id) => { for (const blocks of docs.values()) { const hit = blocks.find((b) => b.id === id); if (hit) return hit; } return null; };
    const transport = {
        async getChildBlocks(docId) { return (docs.get(docId) || []).map((b) => ({id: b.id, type: "b", markdown: b.markdown, ial: ""})); },
        async getBlockAttrs(id) { const b = find(id); return b ? {...b.attrs} : null; },
        async setBlockAttrs(id, attrs) { const b = find(id); for (const [k, v] of Object.entries(attrs)) { if (v === null) delete b.attrs[k]; else b.attrs[k] = String(v); } },
        async getBlockKramdown(id) { return find(id)?.markdown ?? null; },
        async appendBlock(parentID, data) { const id = `blk-${++seq}`; docs.get(parentID).push({id, markdown: data, attrs: {}}); return [{doOperations: [{id}]}]; },
        async updateBlock(id, data) { find(id).markdown = data; return {ok: true}; },
    };
    docs.set("doc-diary", [{id: "tpl-head", markdown: "# 2027-01-02 模板头", attrs: {}}]);
    const e1 = {eventId: "home-1", date: "2027-01-02", time: "08:30", source: "siyuan-home", sourceLabel: "管家", icon: "🏠", text: "水电费"};
    const r1 = await upsertDiaryFootprint(transport, {docId: "doc-diary", date: "2027-01-02", entries: [e1]});
    assert.equal(r1.ok, true);
    assert.equal(r1.created, true);
    const doc = docs.get("doc-diary");
    assert.equal(doc.length, 2);
    assert.equal(doc[0].markdown, "# 2027-01-02 模板头");
    const callout = doc[1];
    assert.equal(callout.attrs[LV_FOOTPRINT_ATTR], "1");
    assert.equal(callout.attrs[LV_FOOTPRINT_DATE_ATTR], "2027-01-02");
    assert.equal(callout.attrs.fold, "1");
    assert.equal((callout.markdown.match(/\[!info\]/g) || []).length, 1);
    assert.ok(callout.markdown.includes("水电费") && callout.markdown.includes("08:30"));

    const r2 = await upsertDiaryFootprint(transport, {docId: "doc-diary", date: "2027-01-02", entries: [e1, {eventId: "c-1", date: "2027-01-02", time: "09:00", source: "xiaolv-common", sourceLabel: "常用", icon: "⚡", text: "复制了模板"}]});
    assert.equal(r2.updated, true);
    assert.equal(doc.length, 2);
    assert.equal(doc[0].markdown, "# 2027-01-02 模板头");
    const parsed = parseFootprintCalloutMarkdown(callout.markdown);
    assert.equal(parsed.managedLines.length, 2);
    assert.equal(callout.attrs[LV_FOOTPRINT_HASH_ATTR], hashFootprintManagedLines(parsed.managedLines));

    callout.markdown = callout.markdown.replace("水电费", "水电费（手改）");
    const r3 = await upsertDiaryFootprint(transport, {docId: "doc-diary", date: "2027-01-02", entries: [{eventId: "c-2", date: "2027-01-02", time: "10:00", source: "xiaolv-common", text: "新条目"}]});
    assert.equal(r3.skippedUserEdited, true);
    assert.ok(callout.markdown.includes("水电费（手改）"));
    assert.equal(callout.markdown.includes("新条目"), false);

    const mat = materializeLegacyBodyMarkdown("原正文", {"custom-card-memo": "助记 <script>x</script>", "custom-clip-hl-replies": JSON.stringify([{text: "追评"}])});
    assert.ok(mat.markdown.includes("助记") && mat.markdown.includes("追评"));
    assert.equal(mat.markdown.includes("<"), false);
    assert.equal(materializeLegacyBodyMarkdown("", {"custom-card-memo": "助记"}).appendedFields.length, 1);
});

test("T-P1-10 common 业务接线：启动聚合服务仅走既有内核入口，不改预算/锁", () => {
    const service = fs.readFileSync(path.join(ROOT, "src/service/diary-footprint-service.ts"), "utf8");
    assert.ok(service.includes('from "../libs/core/lv-diary-callout"'));
    assert.ok(service.includes("createLvDiaryCalloutPostTransport(postFn)"));
    assert.ok(service.includes("upsertDiaryFootprint(transport"));
    assert.ok(service.includes("buildFootprintEntriesFromLifeLogRows"));
    const index = fs.readFileSync(path.join(ROOT, "src/index.ts"), "utf8");
    assert.ok(index.includes('import(/* webpackChunkName: "diary-footprint" */ "./service/diary-footprint-service")'));
    assert.ok(index.includes("m.aggregateTodayDiaryFootprint()"));
    const budget = JSON.parse(fs.readFileSync(path.join(ROOT, "bundle-budget.json"), "utf8"));
    assert.equal(budget.files["dist/index.js"].hardBytes, 708640);
});
