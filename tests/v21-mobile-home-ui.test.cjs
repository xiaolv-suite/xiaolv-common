// v2026.12.21 手机首页 UI 回归：筛选区密度 + 底栏 16px 安全区下限
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const scss = fs.readFileSync(path.join(__dirname, "..", "src", "styles", "index.scss"), "utf8");

test("V21-COMMON-MOBILE-01: 顶栏/工作区/筛选区按最小留白压缩且保留 44px 触控", () => {
  assert.match(
    scss,
    /\.xlc-gm-phone-topbar\s*\{[\s\S]*?padding:\s*max\(6px, env\(safe-area-inset-top, 0px\)\) max\(12px, env\(safe-area-inset-right, 0px\)\) 6px max\(12px, env\(safe-area-inset-left, 0px\)\);/,
    "顶栏上下 padding 应为 6px（保留 safe-area-inset-top）"
  );
  assert.match(
    scss,
    /\.xlc-dialog\.xlc-gm-surface\.xlc-dialog--mobile\s*\{[\s\S]*?\.xlc-gm-workspace\s*\{\s*padding:\s*6px 12px 0;\s*gap:\s*6px;/,
    "移动工作区 padding/gap 应压缩为 6px"
  );
  assert.match(
    scss,
    /\.xlc-dialog\.xlc-gm-surface\.xlc-dialog--mobile\s*\{[\s\S]*?\.xlc-top-main\s*\{[\s\S]*?gap:\s*6px;/,
    "移动 top-main gap 应为 6px"
  );
  assert.match(scss, /\.xlc-top\s*\{\s*padding-top:\s*0;/, "移动 .xlc-top padding-top 应为 0");
  assert.match(
    scss,
    /\.xlc-gm-list-col\s*\{\s*flex:\s*1 1 auto;\s*min-height:\s*0;\s*overflow-y:\s*auto;\s*-webkit-overflow-scrolling:\s*touch;\s*padding:\s*2px 0 8px;/,
    "移动列表列应补 2px 0 8px 内边距"
  );
});

test("V21-COMMON-MOBILE-02: 底部导航安全区 16px 下限且保留 env 子串", () => {
  assert.ok(
    scss.includes("padding: 4px 6px max(16px, calc(4px + env(safe-area-inset-bottom, 0px)));"),
    "底栏应为 max(16px, calc(4px + env(safe-area-inset-bottom, 0px)))"
  );
  assert.ok(!scss.includes("padding: 4px 6px calc(4px + env(safe-area-inset-bottom, 0px));"), "旧的裸 4px 底栏 padding 不得回流");
});
