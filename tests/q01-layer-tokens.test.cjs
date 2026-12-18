// Q-01 小驴常用层级令牌统一：动态层上限 1349（低于确认框 1350）
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("Q-01 移动端菜单/迷你预览动态层级以 1349 为上限，不压过确认框 1350", () => {
    const entry = require("./.build/entry.cjs");
    const {resolveMiniPreviewZIndex, reserveMiniPreviewHostZIndex, resolveMobilePortalMenuZIndex} = entry.miniMode;
    assert.equal(resolveMiniPreviewZIndex(undefined), 1000);
    assert.equal(resolveMiniPreviewZIndex(0), 1000);
    assert.equal(resolveMiniPreviewZIndex(200), 1000);
    assert.equal(resolveMiniPreviewZIndex(1200), 1210);
    assert.equal(resolveMiniPreviewZIndex(5000), 1349, "预览浮层动态上限必须低于确认框 1350");

    const host = {zIndex: 5000};
    assert.equal(reserveMiniPreviewHostZIndex(host), 1349);
    assert.equal(host.zIndex, 1349, "宿主预留层级同样收敛到 1349");

    assert.equal(resolveMobilePortalMenuZIndex(undefined), 1300);
    assert.equal(resolveMobilePortalMenuZIndex(0), 1300);
    assert.equal(resolveMobilePortalMenuZIndex(200), 1300);
    assert.equal(resolveMobilePortalMenuZIndex(1210), 1330);
    assert.equal(resolveMobilePortalMenuZIndex(1250), 1349, "宿主 +120 超出确认框时收敛到 1349");
    assert.equal(resolveMobilePortalMenuZIndex(5000), 1349);
});

test("Q-01 常用静态守卫：portal 菜单/速览气泡/词库模态均走动态或令牌，无 1300 硬编码表达式", () => {
    const dialog = read("src/ui/dialog.ts");
    assert.match(dialog, /menu\.style\.zIndex = String\(resolveMobilePortalMenuZIndex\(hostZ\)\)/);
    assert.doesNotMatch(dialog, /Math\.max\(1300, hostZ \+ 120\)/);

    const searchModal = read("src/service/search-modal.ts");
    assert.match(searchModal, /const POPOVER_Z_MAX = 1349;/);
    assert.match(searchModal, /popover\.style\.zIndex = String\(Math\.min\(POPOVER_Z_MAX, z\)\)/);
    assert.doesNotMatch(searchModal, /popover\.style\.zIndex = "300"/);

    const lexicon = read("src/styles/_lexicon.scss");
    assert.match(lexicon, /z-index:\s*var\(--lv-z-modal,\s*1300\)/);
    assert.doesNotMatch(lexicon, /z-index:\s*4000\b/);
});
