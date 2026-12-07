"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");

const outfile = path.join(__dirname, ".build", "clipboard-policy.cjs");
fs.mkdirSync(path.dirname(outfile), {recursive: true});
esbuild.buildSync({
    entryPoints: [path.join(__dirname, "..", "src", "model", "clipboard-policy.ts")],
    outfile,
    bundle: true,
    format: "cjs",
    platform: "node",
    target: "node18",
    logLevel: "error",
});
const {shouldAutoReadClipboardOnOpen} = require(outfile);

test("自动读取关闭时 open() 不读剪贴板；开启/未设置时读取", () => {
    assert.equal(shouldAutoReadClipboardOnOpen(false), false);
    assert.equal(shouldAutoReadClipboardOnOpen(true), true);
    assert.equal(shouldAutoReadClipboardOnOpen(undefined), true);
});

test("open() 只在自动读取门禁通过时调用 syncSystemClipboard，手动按钮不受门禁", () => {
    const dialog = fs.readFileSync(path.join(__dirname, "..", "src", "ui", "dialog.ts"), "utf8");
    assert.match(dialog, /if \(shouldAutoReadClipboardOnOpen\(this\.deps\.shouldAutoReadClipboard\?\.\(\)\)\) \{\s*void this\.deps\.syncSystemClipboard/s);
    const manual = dialog.slice(dialog.indexOf("private async syncClipboardFromHeader"), dialog.indexOf("private async showLexiconView"));
    assert.match(manual, /await this\.deps\.syncSystemClipboard/);
    assert.doesNotMatch(manual, /shouldAutoReadClipboardOnOpen/);
    const modal = fs.readFileSync(path.join(__dirname, "..", "src", "service", "search-modal.ts"), "utf8");
    assert.match(modal, /shouldAutoReadClipboard: \(\) => plugin\.state\.clipboardAutoReadOnFocus !== false/);
});

test("focus 自动读取只由开关决定，不再用搜索弹窗/Dock 例外", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const index = fs.readFileSync(path.join(__dirname, "..", "src", "index.ts"), "utf8");
    assert.match(index, /shouldReadOnFocus: \(\) => this\.state\.clipboardAutoReadOnFocus !== false,/);
    assert.doesNotMatch(index, /shouldReadOnFocus:.*searchDialog/);
});
