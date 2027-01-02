"use strict";
// Wave 2 T-W2-11 / 12.60 候选回归：热键收敛、空库直达新建、en 残中清零、CI changelog 门禁。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("T-W2-11: en.json 英文词典不残留中文字面量，标签名通过 %s 参数注入", () => {
    const en = JSON.parse(read("src/i18n/en.json"));
    const zh = JSON.parse(read("src/i18n/zh-CN.json"));
    const han = /[\u3400-\u4dbf\u4e00-\u9fff]/;
    const residual = Object.entries(en).filter(([, value]) => typeof value === "string" && han.test(value));
    assert.deepEqual(residual, [], "en.json 不得残留中文（真实标签名走 %s 占位符）");
    for (const key of ["tagProjectionToggle", "tagProjectionToggleSub", "badgeTagProjectionTip", "tagProjectionDeleteTip"]) {
        assert.match(en[key], /%s/, `${key} 必须保留标签名占位符`);
        assert.equal((zh[key].match(/%s/g) || []).length, (en[key].match(/%s/g) || []).length);
    }
    assert.match(read("src/constants.ts"), /COMMON_TAG_NAME\s*=\s*"常用语"/);
    assert.match(read("src/ui/settings-dialog.ts"), /t\("tagProjectionToggle", COMMON_TAG_NAME\)/);
    assert.match(read("src/service/search-modal.ts"), /tagProjectionDeleteTip", COMMON_TAG_NAME/);
});

test("T-W2-11: 笔记本模式空库打开库文档时提供直达新建动作按钮", () => {
    const src = read("src/index.ts");
    const start = src.indexOf("public openLibraryDocument(");
    const end = src.indexOf("private registerCommands()", start);
    assert.ok(start > 0 && end > start);
    const fn = src.slice(start, end);
    assert.match(fn, /lvNotify\.capsule\(\{/);
    assert.match(fn, /action:\s*\{/);
    assert.match(fn, /label:\s*this\.i18nFn\(\)\("newItemAction"\)/);
    assert.match(fn, /newManual\(\)/);
    assert.equal(fn.includes("this.notify(\"info\""), false, "空库场景不能只弹无按钮提示");
});

test("T-W2-11: CI 显式执行 check:changelog，CONTRIBUTING.md 已补齐", () => {
    const ci = read(".github/workflows/ci.yml");
    assert.match(ci, /pnpm run check:changelog/);
    const contributing = read("CONTRIBUTING.md");
    assert.match(contributing, /pnpm test/);
    assert.match(contributing, /pnpm check/);
    assert.match(contributing, /docs\/design/);
});

test("T-W2-11: 命令默认热键单一真源仅保留 3 个高频键，提示无静态旧键帽", () => {
    const commands = read("src/service/commands-setup.ts");
    assert.equal((commands.match(/^\s*hotkey:\s*/gm) || []).length, 3, "commands-setup 只能保留 3 个默认热键");
    assert.equal((commands.match(/hotkey:\s*DEFAULT_COMMAND_HOTKEYS\./g) || []).length, 3, "open/quickCapture/captureBlock 均来自单一真源");
    const dialog = read("src/ui/dialog.ts");
    assert.equal(dialog.includes("⌥⇧Q"), false, "dialog 不得写死已移除的队列热键");
    const slash = read("src/service/dock-and-slash.ts");
    assert.equal(/⌥⇧/.test(slash), false, "slash 菜单应动态读取绑定");
    const guide = read("src/ui/guide-dialog.ts");
    assert.equal(guide.includes("Alt + Shift + M"), false, "引导页不得宣传已移除的迷你条热键");
});
