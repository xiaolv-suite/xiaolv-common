// v2026.12.57 T-W1-04 回归守门：
// 1) discovery / lexicon / omni 懒分包配置、plugin.resources 与预算 JSON 清理；
// 2) HostBridge Range / rAF 卸载释放；
// 3) 片段展开深度硬上限、输出上限与无串替换碰撞；
// 4) Espanso YAML 尺寸上限；
// 5) axe-core harness 门禁接入 CI。
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const entry = require("./.build/entry.cjs");

test("W1-1257-LAZY-01 懒分包：webpack 命名缓存组、插件资源与入口动态加载 / 无静态重依赖", () => {
    const webpackSource = fs.readFileSync(path.join(root, "webpack.config.js"), "utf8");
    const plugin = JSON.parse(fs.readFileSync(path.join(root, "plugin.json"), "utf8"));
    const indexSource = fs.readFileSync(path.join(root, "src", "index.ts"), "utf8");
    const resources = new Set(plugin.publish.resources || []);

    for (const name of ["discovery", "lexicon", "omni"]) {
        assert.match(webpackSource, new RegExp(`${name}:\\s*\\{[\\s\\S]*?name:\\s*"${name}"[\\s\\S]*?enforce:\\s*true`), `webpack 必须提供命名异步分包 ${name}`);
        assert.ok(resources.has(`${name}.js`), `plugin.json.publish.resources 必须声明 ${name}.js`);
    }
    assert.doesNotMatch(indexSource, /^import\s+(?!type\b)[^;]*from\s+"\.\/service\/(?:discovery|lexicon-bridge|omni-search)"/m, "src/index.ts 不得静态 import 三个重型服务");
    assert.match(indexSource, /await import\("\.\/service\/discovery"\)/, "discovery 必须动态 import");
    assert.match(indexSource, /await import\("\.\/service\/lexicon-bridge"\)/, "lexicon 必须动态 import");
    assert.match(indexSource, /await import\("\.\/service\/omni-search"\)/, "omni 必须动态 import");
    assert.match(indexSource, /private async ensureLexiconBridge\(\)/, "lexicon 懒实例必须在打开搜索/设置前就绪");
    assert.match(indexSource, /private warmSearchDependencies\(\)/, "搜索打开前必须预热 lexicon/omni 懒依赖");

    const dist = path.join(root, "dist");
    if (fs.existsSync(path.join(dist, "index.js"))) {
        const raw = fs.statSync(path.join(dist, "index.js")).size;
        const budget = JSON.parse(fs.readFileSync(path.join(root, "bundle-budget.json"), "utf8"));
        const hard = budget.files["dist/index.js"].hardBytes;
        assert.ok(hard - raw > 80 * 1024, `dist/index.js raw 余量必须 > 80 KB，当前 ${hard - raw} B`);
        for (const name of ["discovery.js", "lexicon.js", "omni.js"]) {
            assert.ok(fs.existsSync(path.join(dist, name)), `构建产物必须包含 ${name}`);
        }
        assert.deepEqual(fs.readdirSync(dist).filter((name) => /^\d+\.js$/.test(name)), [], "dist 不得存在数字匿名 chunk");
    }
});

test("W1-1257-BUDGET-02 仓库清理：rel-024.zip 已删除，顶层过时 hardMaxBytes 已移除", () => {
    assert.equal(fs.existsSync(path.join(root, "rel-024.zip")), false, "误跟踪的 rel-024.zip 必须删除");
    const budget = JSON.parse(fs.readFileSync(path.join(root, "bundle-budget.json"), "utf8"));
    assert.equal(Object.prototype.hasOwnProperty.call(budget, "hardMaxBytes"), false, "过时顶层 hardMaxBytes 必须移除，单一事实源只保留 files.*.hardBytes");
    assert.ok(Number.isFinite(budget.files["dist/index.js"].hardBytes));
    assert.ok(Number.isFinite(budget.files["dist/index.js"].baselineBytes));
});

test("W1-1257-COMMANDS-03 HostBridge dispose 释放最后选区 Range 并取消待执行 rAF", () => {
    const {HostBridge} = entry.commands;
    const bridge = new HostBridge({}, {});
    bridge.lastSelectionRange = {commonAncestorContainer: {}};
    bridge.lastSelectionDocId = "20240101120000-aaaaaaa";
    bridge.dispose();
    assert.equal(bridge.isDisposed(), true);
    assert.equal(bridge.lastSelectionRange, null, "dispose 必须释放滞留的 DOM Range 引用");
    assert.equal(bridge.lastSelectionDocId, null);
    assert.equal(bridge.recordSelectionFromDOM(), false, "已 dispose 后不得再记录选区");
    assert.equal(bridge.insertMarkdown("x"), false, "已 dispose 后不得再插入");
    assert.deepEqual(bridge.captureInsertTarget(), {editor: null, handle: null, docId: null});

    const prevWindow = global.window;
    const prevDocument = global.document;
    const prevRaf = global.requestAnimationFrame;
    const prevCancel = global.cancelAnimationFrame;
    const scheduled = [];
    const cancelled = [];
    global.window = {getSelection: () => null};
    global.document = {};
    global.requestAnimationFrame = (fn) => {
        const id = 700 + scheduled.length;
        scheduled.push({id, fn});
        return id;
    };
    global.cancelAnimationFrame = (id) => cancelled.push(id);
    try {
        const bridge2 = new HostBridge({}, {});
        bridge2.positionCursorAtOffset({protyle: {}}, 0);
        assert.equal(scheduled.length, 1, "光标投送应调度一次 rAF");
        bridge2.dispose();
        assert.deepEqual(cancelled, [scheduled[0].id], "dispose 必须 cancelAnimationFrame 取消待执行光标投递");
        scheduled[0].fn();
        assert.equal(bridge2.isDisposed(), true);
    } finally {
        global.window = prevWindow;
        global.document = prevDocument;
        global.requestAnimationFrame = prevRaf;
        global.cancelAnimationFrame = prevCancel;
    }
});

function makeLibrary(defs) {
    const blocks = defs.map((item, index) => ({
        id: `2024010112000${String(index % 10)}-${String(index).padStart(7, "a")}`.replace(/-[^a-z0-9]+$/, "").slice(0, 22).padEnd(22, "a"),
        xlcId: item.xlcId || `xlc-w1257${String(index).padStart(5, "0")}`,
        title: item.title,
        kramdown: item.kramdown,
    }));
    // 规范化为合法块 ID（14 位时间戳 + 7 位小写字母数字）
    blocks.forEach((block, index) => {
        block.id = `20240101120000-${(String(index).padStart(7, "a")).slice(0, 7)}`;
        assert.match(block.id, /^\d{14}-[0-9a-z]{7}$/);
    });
    const byId = new Map(blocks.map((block) => [block.id, block]));
    const kernel = {
        request(endpoint, payload = {}) {
            if (endpoint === "getChildBlocks") return Promise.resolve(blocks.map((b) => ({id: b.id, type: "p"})));
            if (endpoint === "batchGetBlockAttrs") {
                const attrs = {};
                for (const b of blocks) attrs[b.id] = {"custom-xlc-id": b.xlcId, "custom-xlc-type": "text", "custom-xlc-title": b.title};
                return Promise.resolve(attrs);
            }
            if (endpoint === "getBlockKramdown") {
                const b = byId.get(payload.id);
                return Promise.resolve(b ? {id: payload.id, kramdown: b.kramdown} : {id: payload.id, kramdown: ""});
            }
            if (endpoint === "checkBlocksExist") return Promise.resolve({"20240101120001-hijklmn": true});
            if (endpoint === "getBlockAttrs") {
                const b = byId.get(payload.id);
                return Promise.resolve(b ? {"custom-xlc-id": b.xlcId, "custom-xlc-type": "text", "custom-xlc-title": b.title} : {});
            }
            return Promise.resolve(null);
        },
    };
    const lib = new entry.library.LibraryService(kernel);
    lib.setConfig({configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: ["20240101120001-hijklmn"], createdDocIds: [], configuredAt: 1});
    return lib;
}

test("W1-1257-SNIPPET-04 片段展开：maxDepth 硬上限、输出上限截断、位置替换无碰撞", async () => {
    const chain = Array.from({length: 13}, (_, i) => ({
        title: `链${i}`,
        kramdown: i === 12 ? "END" : `L${i} {{xlc:snippet:链${i + 1}}}`,
    }));
    const chainLib = makeLibrary(chain);
    const clamped = await chainLib.expandSnippetRefsDetailed("{{xlc:snippet:链0}}", {maxDepth: 9999});
    assert.equal(clamped.maxDepthReached, entry.library.SNIPPET_HARD_MAX_DEPTH, "用户传入超大 maxDepth 必须钳制到硬上限 8");
    assert.ok(clamped.text.includes("__片段：链8__"), "超过硬上限的层级必须落可见标记，不得继续展开");
    assert.equal(clamped.exceededMaxDepth, true);

    const wideDefs = Array.from({length: 8}, (_, i) => ({
        title: `宽${i}`,
        kramdown: i === 7 ? "x".repeat(1000) : `{{xlc:snippet:宽${i + 1}}}{{xlc:snippet:宽${i + 1}}}`,
    }));
    const wideLib = makeLibrary(wideDefs);
    const capped = await wideLib.expandSnippetRefsDetailed("{{xlc:snippet:宽0}}", {maxDepth: entry.library.SNIPPET_HARD_MAX_DEPTH});
    assert.equal(capped.truncated, true, "指数级片段展开必须触发字符上限截断");
    assert.ok(capped.text.length <= entry.library.SNIPPET_MAX_EXPANSION_CHARS, `展开输出不得超过字符上限，当前 ${capped.text.length}`);
    assert.ok(capped.maxDepthReached <= entry.library.SNIPPET_HARD_MAX_DEPTH);

    const collisionLib = makeLibrary([
        {title: "外层", kramdown: "O[{{xlc:snippet:内层}}]"},
        {title: "内层", kramdown: "I"},
    ]);
    assert.equal(await collisionLib.expandSnippetRefs("{{xlc:snippet:外层}} | {{xlc:snippet:内层}}"), "O[I] | I");
    const librarySource = fs.readFileSync(path.join(root, "src", "service", "library.ts"), "utf8");
    assert.doesNotMatch(librarySource, /out\s*=\s*out\.split\(token\)\.join\(replacement\)/, "禁止按字符串 split/join 全局替换 token（会碰撞已替换文本）");
    assert.match(librarySource, /input\.slice\(lastIndex,\s*index\)/, "必须按原始匹配位置顺序拼接输出");
});

test("W1-1257-ESPANSO-05 Espanso YAML 导入尺寸上限拒绝超大输入", () => {
    const espanso = entry.espanso;
    assert.ok(espanso.ESPANSO_MAX_YAML_BYTES > 0);
    const huge = "matches:\n  - trigger: \":x\"\n    replace: \"" + "a".repeat(espanso.ESPANSO_MAX_YAML_BYTES + 1) + "\"";
    const rejected = espanso.parseEspansoYaml(huge);
    assert.equal(rejected.items.length, 0);
    assert.ok(rejected.issues.some((issue) => issue.includes("size limit") && issue.includes("MB")), "超限 YAML 必须显式报尺寸上限 issue");
    const localized = espanso.parseEspansoYaml(huge, 1000, (key, limit) => key === "espansoYamlTooLarge" ? `YAML 内容过大（上限 ${limit} MB）` : key);
    assert.ok(localized.issues.some((issue) => issue.includes("过大") && issue.includes("上限")), "UI 翻译器必须拿到本地化超限提示");
    const normal = espanso.parseEspansoYaml("matches:\n  - trigger: \":ok\"\n    replace: \"ok\"");
    assert.equal(normal.items.length, 1);
    assert.equal(normal.issues.length, 0);
});

test("W1-1257-AXE-06 axe-core harness 门禁接入 CI 且仅允许 0 critical/serious", () => {
    const ci = fs.readFileSync(path.join(root, ".github", "workflows", "ci.yml"), "utf8");
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    const axe = fs.readFileSync(path.join(root, "scripts", "diag-axe.cjs"), "utf8");
    assert.equal(pkg.scripts["test:a11y"], "node scripts/diag-axe.cjs --harness");
    assert.match(ci, /pnpm run test:a11y/, "ci.yml post-test-commands 必须执行 test:a11y");
    assert.match(axe, /--harness/);
    assert.match(axe, /const SERIOUS_IMPACTS = new Set\(\["critical", "serious"\]\)/);
    assert.match(axe, /if \(totalBlocking > 0\) process\.exitCode = 1;/);
});

test("W1-1257-MENU-07 menu-handlers 解绑已对称（v11 勘误跳过，不改源码）", () => {
    const source = fs.readFileSync(path.join(root, "src", "service", "menu-handlers.ts"), "utf8");
    assert.match(source, /plugin\.eventBus\.on\(eventName as any, handler as any\);/);
    assert.match(source, /plugin\.eventBus\?\.off\(eventName as any, handler as any\);/);
});
