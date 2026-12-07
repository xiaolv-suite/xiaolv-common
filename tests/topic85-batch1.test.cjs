"use strict";
// topic#85 批次 1：词库新建入口、常用加入词库、剪贴板常驻按钮/自动读取、390 窄窗走手机布局。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), "utf8");

test("词库页有「＋ 新建」菜单与新建词条/短语/剪贴板入口", () => {
    const view = read("src", "ui", "lexicon-view.ts");
    assert.match(view, /onCreateEntry|onCreateFromClipboard/);
    assert.match(view, /xlc-lexicon-new-menu/);
    assert.match(view, /新建词条/);
    assert.match(view, /新建短语/);
    assert.match(view, /从剪贴板新建/);
    const types = read("src", "ui", "lexicon-types.ts");
    assert.match(types, /onCreateEntry\?: \(kind: "term" \| "phrase"\) => void/);
    assert.match(types, /onCreateFromClipboard\?: \(\) => void/);
});

test("常用行菜单有「加入词库」，并复用 bridge.addDrafts", () => {
    const dialog = read("src", "ui", "dialog.ts");
    assert.match(dialog, /加入词库/);
    assert.match(dialog, /lexiconBridge\.addDrafts\(\[draft\]\)/);
    assert.match(dialog, /category: "词库\/短语\/来自常用"/);
});

test("主界面有常驻「读取剪贴板」，设置可关自动读取", () => {
    const dialog = read("src", "ui", "dialog.ts");
    assert.match(dialog, /search\.gm-read-clipboard/);
    assert.match(dialog, /syncClipboardFromHeader/);
    const settings = read("src", "ui", "settings-dialog.ts");
    assert.match(settings, /clipboardAutoReadOnFocus/);
    assert.match(settings, /settings\.prefs\.clipboardAutoReadOnFocus/);
    const index = read("src", "index.ts");
    assert.match(index, /shouldReadOnFocus: \(\) => this\.state\.clipboardAutoReadOnFocus !== false/);
});

test("桌面窄窗 ≤720 复用手机布局（顶栏/无左栏），真移动宿主不变", () => {
    const dialog = read("src", "ui", "dialog.ts");
    assert.match(dialog, /const isMobile = this\.deps\.isMobile\(\) \|\| \(typeof window !== "undefined" && window\.innerWidth <= 720\)/);
    assert.match(dialog, /if \(!isMobile\) \{\s*const rail = this\.buildGmRail\(\)/s);
});
