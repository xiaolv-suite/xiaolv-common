"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const readFile = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const entry = require("./.build/entry.cjs");

test("doc#68 小驴常用 (1-4): commands-setup / settings-dialog 导航、取消与导入关闭闭环", () => {
    const cmdSrc = readFile("src/service/commands-setup.ts");
    assert.match(cmdSrc, /langKey:\s*"open",\s*\r?\n\s*langText:\s*plugin\.i18nFn\(\)\("openSearch"\)/);
    const zhJson = JSON.parse(readFile("src/i18n/zh-CN.json"));
    const enJson = JSON.parse(readFile("src/i18n/en.json"));
    assert.equal(zhJson.open, zhJson.openSearch);
    assert.equal(enJson.open, enJson.openSearch);
    assert.ok(zhJson.importCompleteClose && enJson.importCompleteClose);

    const settingsSrc = readFile("src/ui/settings-dialog.ts");
    assert.match(settingsSrc, /cancelBtn\.dataset\.xlcControl\s*=\s*"settings\.pack-export\.cancel"[\s\S]*?cancelBtn\.addEventListener\("click",\s*\(\)\s*=>\s*dialog\.destroy\(\)\)/);
    assert.match(settingsSrc, /id:\s*"xlc-settings-saved-views",\s*label:\s*t\("settingsTabSavedViews"\)/);
    assert.match(settingsSrc, /id:\s*"xlc-settings-providers",\s*label:\s*t\("settingsTabProviders"\)/);
    assert.match(settingsSrc, /sec\.id\s*=\s*"xlc-settings-saved-views"/);
    assert.match(settingsSrc, /provSec\.id\s*=\s*"xlc-settings-providers"/);
    assert.match(settingsSrc, /doneBtn\.dataset\.xlcControl\s*=\s*"settings\.import\.done"[\s\S]*?doneBtn\.addEventListener\("click",\s*\(\)\s*=>\s*dialog\.destroy\(\)\)/);
    assert.match(settingsSrc, /doneBtn\.focus\(\)/);
});

test("doc#68 小驴常用 (5-8): 真实分类树空态、8 类型对齐、CaptureDialog 可见类型与迷你模式去重", () => {
    const dialogSrc = readFile("src/ui/dialog.ts");
    assert.doesNotMatch(dialogSrc, /DEFAULT_PRESET_CATEGORIES/);
    assert.doesNotMatch(dialogSrc, /countsMap\.set\("问候礼貌"/);
    assert.match(dialogSrc, /\{value:\s*"structure",\s*label:\s*"块结构"\}/);
    assert.match(dialogSrc, /private\s+miniViewTab:\s*"home"\s*\|\s*"clipboard"\s*\|\s*"favorites"\s*=\s*"home"/);
    assert.doesNotMatch(dialogSrc, /search\.mini\.tab\.common/);

    const gmIconsSrc = readFile("src/ui/gm-icons.ts");
    assert.match(gmIconsSrc, /case\s*"structure":\s*return\s*"块结构"/);

    const captureSrc = readFile("src/ui/capture-dialog.ts");
    assert.doesNotMatch(captureSrc, /xlc-gm-type-select-hidden/);
    assert.doesNotMatch(captureSrc, /typeSelect\.setAttribute\("aria-hidden",\s*"true"\)/);
    assert.match(captureSrc, /overrides\?\.targetBlockId\s*\?\s*"blockref"\s*:\s*"structure"/);
});

test("doc#68 小驴常用 (9): README 与 README.en-US 对齐真实库名、8 形态与真实设置键", () => {
    const zh = readFile("README.md");
    const en = readFile("README.en-US.md");
    assert.match(zh, /常用内容库/);
    assert.doesNotMatch(zh, /小驴常用库/);
    assert.match(zh, /8 种全形态支持/);
    assert.doesNotMatch(zh, /defaultScope|clipboardCapacity|viewMode|tabExactAlias|panguSpacingOnInsert/);
    assert.match(zh, /clipboardHistoryLimit/);
    assert.match(zh, /insert\.promptVariables/);
    assert.match(zh, /search\.pinyin/);
    assert.match(en, /8 content forms/);
    assert.match(en, /clipboardHistoryLimit/);
});

test("P0 竖排文字挤压守卫: .xlc-row-action-wrap 非激活态不占位，.xlc-row 允许换行且 .xlc-row-main 保留最小宽度", () => {
    const indexScss = readFile("src/styles/index.scss");
    const tokensScss = readFile("src/styles/tokens-r187.scss");

    const rowActionIdx = indexScss.indexOf(".xlc-row-action-wrap {");
    assert.ok(rowActionIdx > 0);
    const baseActionBlock = indexScss.slice(rowActionIdx, rowActionIdx + 320);
    assert.match(baseActionBlock, /display:\s*none;/, "桌面端非激活行 .xlc-row-action-wrap 必须 display: none 退出流式占位");
    assert.doesNotMatch(baseActionBlock, /display:\s*inline-flex;[\s\S]*?opacity:\s*0;/);

    assert.match(tokensScss, /\.xlc-row\s*\{\s*flex-wrap:\s*wrap;/);
    assert.match(tokensScss, /\.xlc-row-main\s*\{\s*flex:\s*1 1 160px;\s*min-width:\s*min\(160px,\s*100%\);/);
    assert.match(tokensScss, /\.xlc-row-action-wrap\s*\{\s*display:\s*none;/);
    assert.match(indexScss, /\.xlc-dialog\.xlc-gm-surface \.xlc-row\s*\{\s*flex-wrap:\s*wrap;/);

    assert.ok(entry);
});
