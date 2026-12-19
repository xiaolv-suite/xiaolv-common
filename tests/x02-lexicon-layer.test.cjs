// X-02 词库模态层级：移除固定 4000，接动态层级 + lvSurfaceStack；静态守卫 + 真实浏览器行为
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");

const root = path.resolve(__dirname, "..");

test("X-02 resolveLexiconModalZIndex：按宿主 zIndex 动态取值且永不达到确认框 1350", () => {
    const {resolveLexiconModalZIndex, LEXICON_MODAL_Z_BASE, LEXICON_MODAL_Z_MAX} = require("./.build/entry.cjs").lexiconModalLayer;
    assert.equal(LEXICON_MODAL_Z_BASE, 1300);
    assert.equal(LEXICON_MODAL_Z_MAX, 1349);
    assert.equal(resolveLexiconModalZIndex(undefined), 1300);
    assert.equal(resolveLexiconModalZIndex(0), 1300);
    assert.equal(resolveLexiconModalZIndex(NaN), 1300);
    assert.equal(resolveLexiconModalZIndex(100), 1300);
    assert.equal(resolveLexiconModalZIndex(1305), 1306, "宿主层级更高时应跟随 +1");
    assert.equal(resolveLexiconModalZIndex(5000), 1349, "动态层级上限必须低于系统确认框 1350");
});

test("X-02 静态守卫：_lexicon.scss 无 4000 硬编码，四个词库模态全部接入动态层级与浮层栈", () => {
    const scss = fs.readFileSync(path.join(root, "src", "styles", "_lexicon.scss"), "utf8");
    assert.doesNotMatch(scss, /z-index:\s*4000\b/, "词库模态不得保留 z-index 4000");
    assert.match(scss, /z-index:\s*var\(--lv-z-modal,\s*1300\)/);

    const files = [
        "src/ui/lexicon-entry-dialog.ts",
        "src/ui/lexicon-ai-dialog.ts",
        "src/ui/lexicon-export-dialog.ts",
        "src/ui/lexicon-import-dialog.ts",
    ];
    for (const rel of files) {
        const src = fs.readFileSync(path.join(root, rel), "utf8");
        assert.match(src, /applyLexiconModalLayer\(overlay,\s*\{[^}]*onDismiss:\s*\(\)\s*=>\s*this\.close\(\)/, `${rel} 必须接入动态层级与 lvSurfaceStack`);
        assert.match(src, /this\.surfaceUnregister\?\.\(\)/, `${rel} 关闭时必须释放浮层栈注册`);
        assert.doesNotMatch(src, /addEventListener\("keydown",\s*this\.(?:onDocumentKeydown|onKeydown)/, `${rel} Esc 应由 lvSurfaceStack 仲裁，避免重复监听`);
    }
    const layer = fs.readFileSync(path.join(root, "src", "ui", "lexicon-modal-layer.ts"), "utf8");
    assert.match(layer, /lvSurfaceStack\.push\(\{/);
    assert.match(layer, /layer:\s*"modal"/);
    assert.match(layer, /overlay\.style\.zIndex\s*=\s*String\(z\)/);
});

test("X-02 浏览器行为：动态层级、Esc 仅关栈顶、关闭释放栈注册并归还焦点", {timeout: 60_000}, async (t) => {
    let chromium;
    try {
        ({chromium} = require("playwright"));
    } catch {
        t.skip("playwright unavailable");
        return;
    }
    let browser = null;
    try {
        browser = await chromium.launch({headless: true});
    } catch (error) {
        t.skip(`chrome unavailable: ${error.message}`);
        return;
    }
    try {
        const outfile = path.join(__dirname, ".build", "x02-lexicon-browser.js");
        esbuild.buildSync({
            stdin: {
                contents: [
                    'import {LexiconEntryDialog} from "../src/ui/lexicon-entry-dialog";',
                    'import {lvSurfaceStack} from "../src/libs/lv-notice-kit";',
                    "window.__LexiconEntryDialog = LexiconEntryDialog;",
                    "window.__lvSurfaceStack = lvSurfaceStack;",
                ].join("\n"),
                resolveDir: __dirname,
                sourcefile: "x02-lexicon-browser-entry.ts",
                loader: "ts",
            },
            outfile,
            bundle: true,
            format: "iife",
            platform: "browser",
            target: "chrome120",
            logLevel: "error",
        });
        const page = await browser.newPage({viewport: {width: 390, height: 844}});
        await page.setContent("<!doctype html><html><body><button id='trigger'>open</button></body></html>");
        await page.addScriptTag({content: fs.readFileSync(outfile, "utf8")});
        const result = await page.evaluate(() => {
            window.siyuan = {zIndex: 1305};
            let parentDismissed = 0;
            const popParent = window.__lvSurfaceStack.push({
                id: "x02-parent-panel",
                type: "dialog",
                dismiss: () => { parentDismissed++; popParent(); return true; },
            });
            const trigger = document.getElementById("trigger");
            trigger.focus();
            let closed = 0;
            const dialog = new window.__LexiconEntryDialog({
                onSave: async () => ({ok: true, added: 1, skipped: 0}),
                onClose: () => { closed++; },
                t: (_key, fallback) => fallback,
            });
            dialog.open({kind: "term", title: "层级验收", body: "正文"});
            const overlay = document.querySelector(".xlc-lexicon-modal");
            const z = overlay ? overlay.style.zIndex : "";
            const hostZ = window.siyuan.zIndex;
            const stackSnapshot = () => (Array.isArray(window.__LV_SURFACE_STACK__) ? window.__LV_SURFACE_STACK__.map((s) => s.id) : []);
            const stackAfterOpen = stackSnapshot();
            window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
            const closedAfterEsc = document.querySelectorAll(".xlc-lexicon-modal").length === 0;
            const stackAfterClose = stackSnapshot();
            const hostZAfterClose = window.siyuan.zIndex;
            const focusBack = document.activeElement === trigger;
            window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
            return {z, hostZ, hostZAfterClose, stackAfterOpen, closed, closedAfterEsc, stackAfterClose, focusBack, parentDismissed, closedCount: closed};
        });
        assert.equal(result.z, "1306", "overlay 必须按宿主 zIndex 动态写入 1306");
        assert.equal(result.hostZ, 1306, "打开词库模态时应预留宿主 zIndex 给后续原生对话框");
        assert.equal(result.hostZAfterClose, 1305, "关闭词库模态后必须把宿主 zIndex 恢复为打开前值 1305（常用-2）");
        assert.equal(result.stackAfterOpen.includes("x02-parent-panel"), true);
        assert.equal(result.closedAfterEsc, true, "Esc 应关闭词库模态");
        assert.equal(result.closedCount, 1, "关闭回调只触发一次");
        assert.deepEqual(result.stackAfterClose, ["x02-parent-panel"], "关闭后必须从 lvSurfaceStack 释放，只留下底层父面板");
        assert.equal(result.focusBack, true, "关闭后焦点应归还触发按钮");
        assert.equal(result.parentDismissed, 1, "第二次 Esc 才关闭底层父面板，未穿透");
    } finally {
        await browser.close().catch(() => undefined);
    }
});
