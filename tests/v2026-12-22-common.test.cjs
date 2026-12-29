// v2026.12.22 · 小驴常用 A-CM-01 / A-CM-02 / A-CM-04 回归守卫。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {exportMarkdown, importMarkdown, capture} = require("./.build/entry.cjs");
const {buildMarkdownExport} = exportMarkdown;
const {parseMarkdownPack} = importMarkdown;
const {CaptureDialog} = capture;

const root = path.resolve(__dirname, "..");
const zhCn = JSON.parse(fs.readFileSync(path.join(root, "src", "i18n", "zh-CN.json"), "utf8"));
const enUs = JSON.parse(fs.readFileSync(path.join(root, "src", "i18n", "en.json"), "utf8"));

function mkItem(id, itemType, title, kramdown) {
    return {
        id, blockId: "20240101120000-abcdefg", libraryDocId: "20240101120001-hijklmn",
        itemType, title, alias: "", tags: [], category: "", summary: "",
        source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
        url: "", targetBlockId: "", createdAt: 0, updatedAt: 0, droppedFields: [],
    };
}

test("A-CM-04 · Markdown 导出对 code 条目同样转义 xlc-item/xlc-pack 注释边界，导入不被截断", async () => {
    const codeBody = "const a = 1;\n<!-- xlc-item\nid: xlc-fake000001\n-->\n<!-- xlc-pack\nname: evil\n-->\nconst b = 2;";
    const items = [
        mkItem("xlc-code000001", "code", "代码片段", codeBody),
        mkItem("xlc-text000001", "text", "后续条目", "完整正文"),
    ];
    const kramdownById = new Map(items.map((it) => [it.id, it.id === "xlc-code000001" ? codeBody : "完整正文"]));
    const result = await buildMarkdownExport(items, kramdownById, async () => null, {name: "测试包"});
    const md = new TextDecoder().decode(result.entries.find((e) => e.name === "items.md").data);
    // 仅保留真实元数据边界（2 条 xlc-item + 1 个包清单），正文内标记已转义
    assert.equal((md.match(/<!-- xlc-item/g) || []).length, 2);
    assert.equal((md.match(/<!-- xlc-pack/g) || []).length, 1);
    assert.ok(md.includes("< !-- xlc-item"));
    assert.ok(md.includes("< !-- xlc-pack"));
    const parsed = parseMarkdownPack(md);
    assert.equal(parsed.issues.length, 0);
    assert.equal(parsed.items.length, 2);
    assert.equal(parsed.items[0].id, "xlc-code000001");
    assert.ok(parsed.items[0].kramdown.includes("const a = 1;"));
    assert.ok(parsed.items[0].kramdown.includes("const b = 2;"));
    assert.equal(parsed.pack?.name, "测试包");
    assert.equal(parsed.items[1].kramdown, "完整正文");
});

test("A-CM-04 · Markdown 导入对超长正文显式记为 content-too-long，不静默截断", () => {
    const limit = 100_000;
    const mkMd = (body) => [
        "## 超长条目", "", "<!-- xlc-item", "id: xlc-long000001", "type: text", "-->", "", body,
    ].join("\n");
    const over = parseMarkdownPack(mkMd("A".repeat(limit + 1)));
    assert.equal(over.items.length, 0, "超限条目不得以截断形式进入导入列表");
    assert.deepEqual(over.issues.map((i) => i.reason), ["content-too-long"]);

    const exact = parseMarkdownPack(mkMd("B".repeat(limit)));
    assert.equal(exact.issues.length, 0);
    assert.equal(exact.items.length, 1);
    assert.equal(exact.items[0].kramdown.length, limit);
});

test("A-CM-02 · 一步收藏与从剪贴板预填命名区分且快捷键可见（中英一致）", () => {
    assert.notEqual(zhCn.saveClipboard, zhCn.quickCapture);
    assert.match(zhCn.saveClipboard, /从剪贴板/);
    assert.match(zhCn.quickCapture, /一步收藏剪贴板/);
    assert.equal(/⌥⇧|Alt\s*\+?\s*Shift/i.test(zhCn.quickCapture), false, "快捷键提示不得写死在词典中，应由命令真实绑定动态提供");
    assert.notEqual(enUs.saveClipboard, enUs.quickCapture);
    assert.equal(/⌥⇧|Alt\s*\+?\s*Shift/i.test(enUs.quickCapture), false, "en 词典不得写死快捷键提示");
    for (const key of ["quickCaptureSavedTitle", "quickCaptureView", "quickCaptureUndo", "quickCaptureUndone", "quickCaptureUndoFailed"]) {
        assert.ok(zhCn[key], `zh-CN 缺少 ${key}`);
        assert.ok(enUs[key], `en 缺少 ${key}`);
    }
});

test("A-CM-02 · 一步收藏成功回执走专用回调且包装层不重复弹已保存", async () => {
    let createOptions = null;
    const receipts = [];
    const notices = [];
    const deps = {
        t: (key, ...args) => {
            let text = key;
            args.forEach((a) => { text = text.replace("%s", a); });
            return text;
        },
        getSelectionText: () => ({text: "", blockId: null}),
        currentDocId: () => null,
        readClipboardText: async () => "收藏内容",
        createItem: async (input, options) => {
            createOptions = options;
            return {ok: true, message: "收藏内容", itemId: "xlc-new000000001"};
        },
        onQuickCaptureSaved: (title, itemId) => receipts.push({title, itemId}),
        notify: (kind, message) => notices.push({kind, message}),
        getBlockKramdown: async () => null,
        exportDocContent: async () => null,
        aiEnabled: () => false,
        findDuplicate: async () => null,
    };
    const dialog = new CaptureDialog(deps);
    await dialog.quickCaptureFromClipboard();
    assert.equal(createOptions?.notify, false, "一步收藏应由专用回执接管，避免通用已保存胶囊覆盖");
    assert.ok(createOptions?.idempotencyKey, "仍须透传幂等键");
    assert.deepEqual(receipts, [{title: "收藏内容", itemId: "xlc-new000000001"}]);
    assert.equal(notices.length, 0);
});

test("A-CM-02 · 生产回执接线：lvNotify 卡片 8 秒 + 真实查看与真实删除撤销", () => {
    const src = fs.readFileSync(path.join(root, "src", "service", "capture-deps.ts"), "utf8");
    assert.match(src, /lvNotify\.card\(\{/);
    assert.match(src, /duration:\s*8000/);
    assert.match(src, /plugin\.openSearch\(undefined,\s*title\)/);
    assert.match(src, /plugin\.library\.removeItem\(itemId\)/);
    assert.match(src, /t\("quickCaptureView"\)/);
    assert.match(src, /t\("quickCaptureUndo"\)/);
});

test("A-CM-01 · 移动/粗指针发现页与采集表单 44px 目标、生态说明 12px 守卫", () => {
    const indexScss = fs.readFileSync(path.join(root, "src", "styles", "index.scss"), "utf8");
    assert.match(indexScss, /\.xlc-eco-desc\s*\{[\s\S]*?font-size:\s*var\(--xlc-font-xs\);/);
    assert.match(indexScss, /\.xlc-discovery-check\s*\{\s*display:\s*contents;\s*\}/);
    assert.match(indexScss, /@media \(max-width: 680px\), \(pointer: coarse\)\s*\{[\s\S]*?\.xlc-discovery \.b3-button,[\s\S]*?min-height:\s*44px !important;/);
    assert.match(indexScss, /\.xlc-capture\.xlc-gm-surface \.b3-text-field[\s\S]*?min-height:\s*44px !important;/);
    assert.match(indexScss, /\.xlc-discovery-force\s*\{\s*min-height:\s*44px;\s*\}/);
    assert.match(indexScss, /\.xlc-discovery input\[type="checkbox"\]\s*\{\s*appearance:\s*none;/);
    const discoveryTs = fs.readFileSync(path.join(root, "src", "ui", "discovery-dialog.ts"), "utf8");
    assert.match(discoveryTs, /checkHit\.className = "xlc-discovery-check";/);
    assert.match(discoveryTs, /target\.closest\("button, input, label"\)/);
});
