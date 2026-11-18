"use strict";

// R424 · 易歪歪 (YiWaiWai) 风格常用语多级分类树与双核货架布局契约验证：
// 1. 桌面端双核并立：进入后同时呈现剪贴板即时流与易歪歪常用语话术中心；
// 2. 话术多级分类树导航（.xlc-cat-tree）：支持系统置顶分类与层级业务文件夹树；
// 3. 分类节点（.xlc-cat-node）与激活态（.xlc-cat-node--active）及条目计数角标；
// 4. 新建分类动作（.xlc-cat-add-btn）调用原生非阻塞 prompt 弹窗；
// 5. 搜索自适应：有输入词时隐藏分类树给聚合搜索列表让位，无输入时展示完整分组树。

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const dialogTs = fs.readFileSync(path.join(root, "src", "ui", "dialog.ts"), "utf8");
const indexScss = fs.readFileSync(path.join(root, "src", "styles", "index.scss"), "utf8");
const tokensScss = fs.readFileSync(path.join(root, "src", "styles", "tokens-r187.scss"), "utf8");

test("R424 · 易歪歪多级分类树方法与 DOM 契约", () => {
    // 检查 buildCategoryTreePanel 方法声明
    assert.match(dialogTs, /private\s+buildCategoryTreePanel\(\):\s*HTMLElement/, "必须声明 buildCategoryTreePanel 方法");
    // 检查 renderCategoryTree 方法声明
    assert.match(dialogTs, /private\s+renderCategoryTree\(/, "必须声明 renderCategoryTree 方法");
    // 检查 syncCategoryTreeActive 方法声明
    assert.match(dialogTs, /private\s+syncCategoryTreeActive\(\):\s*void/, "必须声明 syncCategoryTreeActive 方法");

    // 检查桌面端在 bodyWrap 中同时挂载剪贴板与分类树
    assert.match(dialogTs, /bodyWrap\.appendChild\(this\.buildCategoryTreePanel\(\)\)/, "主体区域必须挂载易歪歪分类树面板");

    // 检查核心分类树选择器存在性
    assert.ok(dialogTs.includes("xlc-cat-tree"), "必须包含 xlc-cat-tree 容器类");
    assert.ok(dialogTs.includes("xlc-cat-node"), "必须包含 xlc-cat-node 节点类");
    assert.ok(dialogTs.includes("xlc-cat-add-btn"), "必须包含新建分类按钮");
    assert.ok(dialogTs.includes("xlc-cat-system-group"), "必须包含系统置顶分类组");
});

test("R424 · 分类树样式与视觉基座契约", () => {
    // index.scss 必须声明 .xlc-cat-tree 及其子元素样式
    assert.ok(indexScss.includes(".xlc-cat-tree"), "index.scss 必须声明 .xlc-cat-tree 样式");
    assert.ok(indexScss.includes(".xlc-cat-node"), "index.scss 必须声明 .xlc-cat-node 样式");
    assert.ok(indexScss.includes("&--active"), "index.scss 必须声明分类节点激活态样式");

    // tokens-r187.scss 必须包含 .xlc-cat-tree 尺寸与阴影定义
    assert.ok(tokensScss.includes(".xlc-cat-tree"), "tokens-r187.scss 必须声明 .xlc-cat-tree 尺寸定义");
});

test("R424 · 搜索自适应展开与折叠契约", () => {
    // 检查搜索态对分类树的让位处理
    assert.match(dialogTs, /isSearching\s*\?\s*"none"\s*:\s*""/, "搜索态有输入词时必须隐藏分类树给搜索列表让位");
});

test("R424 · 开箱预置示范分组与话术模板注入契约", () => {
    const promptPackTs = fs.readFileSync(path.join(root, "src", "service", "prompt-pack.ts"), "utf8");
    assert.ok(promptPackTs.includes("DEFAULT_PRESET_CATEGORIES"), "必须导出 DEFAULT_PRESET_CATEGORIES 常用分类");
    assert.ok(promptPackTs.includes("getDefaultPresetEntries"), "必须导出 getDefaultPresetEntries 示范条目获取函数");
    assert.ok(promptPackTs.includes("YIWAIWAI_DEFAULT_PRESET_PACK_MD"), "必须定义 YIWAIWAI_DEFAULT_PRESET_PACK_MD 预置文本包");

    // dialog.ts 必须引入并消费开箱示范库
    assert.match(dialogTs, /getDefaultPresetEntries\(\)/, "dialog.ts 空库态必须调用 getDefaultPresetEntries 注入示范条目");
    assert.ok(dialogTs.includes("xlc-sample-banner"), "列表顶部必须包含示范条目提示横幅");
    assert.ok(dialogTs.includes("xlc-install-samples-btn"), "示范横幅必须包含一键装入按钮");
});

test("R424 · 精选示范系统分类（老用户可见性）契约", () => {
    // 老用户（库非空）也能通过系统置顶「✨ 精选示范」分类查看开箱模板
    assert.ok(dialogTs.includes("__featured__"), "分类树必须包含 __featured__ 系统精选示范节点");
    assert.ok(dialogTs.includes("精选示范"), "系统分类必须包含「精选示范」文案");
    assert.match(dialogTs, /private featuredViewActive = false;/, "必须维护 featuredViewActive 精选视图状态位");
    assert.match(
        dialogTs,
        /this\.featuredViewActive && !trimmedQuery && this\.currentScope === "all"/,
        "精选视图激活且无搜索词时必须注入示范条目（老用户可见性核心契约）"
    );
    // 搜索态自动退出精选视图，避免污染真实检索
    assert.match(dialogTs, /this\.featuredViewActive = false;\s*\n\s*}\s*\n\s*if \(this\.featuredViewActive && !trimmedQuery/, "有搜索词时必须自动退出精选示范视图");
});

test("R424 · 分组树编辑（重命名/删除）契约", () => {
    // 悬停 ⋯ 编辑入口与菜单
    assert.ok(dialogTs.includes("xlc-cat-edit-btn"), "分组节点必须包含悬停编辑按钮 xlc-cat-edit-btn");
    assert.match(dialogTs, /private openCategoryNodeMenu\(node: HierarchyNode, anchorEl: HTMLElement\): void/, "必须声明 openCategoryNodeMenu 分组操作菜单方法");
    assert.match(dialogTs, /private async renameCategoryNode\(node: HierarchyNode\): Promise<void>/, "必须声明 renameCategoryNode 分组重命名方法");
    assert.match(dialogTs, /private async deleteCategoryNode\(node: HierarchyNode\): Promise<void>/, "必须声明 deleteCategoryNode 分组删除方法");

    // 重命名级联与删除零数据丢失语义
    assert.match(dialogTs, /renameCategoryPrefix: \{from: node\.path, to: nextPath\}/, "重命名必须走 renameCategoryPrefix 级联补丁（子层级同步更新）");
    assert.match(dialogTs, /\{setCategory: ""\}/, "删除分组必须走 setCategory 空串补丁（条目移入未分类而非物理删除）");
    assert.match(dialogTs, /不能将分组重命名到其自身的子层级下/, "必须阻止把分组重命名进自身子层级");
    assert.match(dialogTs, /已存在，请换一个名称/, "必须阻止重命名到已存在的分组名（防误合并）");

    // index.ts 必须提供分类条目 ID 查询依赖（含子层级）
    const indexTs = fs.readFileSync(path.join(root, "src", "index.ts"), "utf8");
    assert.match(dialogTs, /getCategoryEntryIds\?: \(path: string\) => Promise<string\[\]>/, "dialog deps 必须声明 getCategoryEntryIds 可选依赖");
    assert.match(indexTs, /getCategoryEntryIds: async \(path: string\) =>/, "index.ts 必须接线 getCategoryEntryIds 依赖");
    assert.match(indexTs, /e\.category\.startsWith\(path \+ "\/"\)/, "分类条目查询必须覆盖子层级路径前缀");
});
