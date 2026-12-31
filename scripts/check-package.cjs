// 发布包结构门禁（R133）：SiYuan 安装按 zip 根相对路径找 index.js，
// 任何目录嵌套前缀（如 dist/）都会导致安装失败；本检查在构建后强制校验。
// 用法：node scripts/check-package.cjs（需先 pnpm run build 产出 dist/package.zip）
"use strict";

const path = require("node:path");
const fs = require("node:fs");
const {listZipEntries} = require("./zip-entries.cjs");

const ROOT = path.resolve(__dirname, "..");
const zipPath = process.argv[2]
    ? path.resolve(process.argv[2])
    : (fs.existsSync(path.join(ROOT, "package.zip"))
        ? path.join(ROOT, "package.zip")
        : path.join(ROOT, "dist", "package.zip"));
const pluginManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "plugin.json"), "utf8"));
const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

if (!fs.existsSync(zipPath)) {
    console.error("check-package 失败：未找到 package.zip（先 pnpm run build）");
    process.exit(1);
}

let entries;
try {
    entries = listZipEntries(fs.readFileSync(zipPath));
} catch (err) {
    console.error(`check-package 失败：无法读取 ZIP 目录（${err.message}）`);
    process.exit(1);
}

const failures = [];

// 1) 根相对：仅允许 i18n/ 与公共资产 asset/ 目录前缀，其余目录前缀会导致安装/读取异常
for (const name of entries) {
    if (name.includes("/")) {
        const top = name.split("/")[0];
        if (top !== "i18n" && top !== "asset") failures.push(`条目存在非预期嵌套前缀「${top}/」：${name}`);
    }
}

// 2) 必需文件齐全
const required = [
    "index.js",
    "index.css",
    "plugin.json",
    "README.md",
    "LICENSE",
    "icon.png",
    "preview.png",
    "i18n/zh-CN.json",
    "i18n/en.json",
    "asset/pinyin-dict.json",
];
for (const req of required) {
    if (!entries.includes(req)) failures.push(`缺少必需文件：${req}`);
}

// 2b) i18n 仅允许 loader 优先读取的权威词典，禁止 zh_CN.json / en_US.json 等别名副本
const allowedI18n = new Set(["i18n/zh-CN.json", "i18n/en.json"]);
const unexpectedI18n = entries.filter((name) => name.startsWith("i18n/") && !allowedI18n.has(name));
if (unexpectedI18n.length > 0) {
    failures.push(`i18n 目录只允许 zh-CN.json 与 en.json（禁止别名副本）：${unexpectedI18n.join(", ")}`);
}
if (!process.argv[2]) {
    for (const kitChunk of ["lv-kit-compass.js", "lv-kit-compass-daily.js", "lv-kit-compass-dock.js", "lv-kit-compass-settings.js", "lv-kit-runtime.js"]) {
        if (!entries.includes(kitChunk)) failures.push(`缺少必需分包：${kitChunk}`);
    }
}

// 3) 不允许把 package.zip 自己打进去
if (entries.some((name) => name.endsWith("package.zip"))) {
    failures.push("包内嵌套了 package.zip（自包含错误）");
}

// 4) 版本一致性
if (pluginManifest.version !== packageJson.version) {
    failures.push(`版本不一致：plugin.json ${pluginManifest.version} vs package.json ${packageJson.version}`);
}

// 5) 构建样式产物零 :has() 硬门禁（仅在默认打包校验或显式传入 XLC_CHECK_CSS_PATH 时强制校验，兼容无 dist 的独立 zip 单测）
const cssPath = process.env.XLC_CHECK_CSS_PATH
    ? path.resolve(process.env.XLC_CHECK_CSS_PATH)
    : (!process.argv[2] ? path.join(ROOT, "dist", "index.css") : null);
let cssChecked = false;
if (cssPath) {
    cssChecked = true;
    if (!fs.existsSync(cssPath)) {
        failures.push(`缺少构建样式文件：${path.relative(ROOT, cssPath) || cssPath}`);
    } else {
        const cssText = fs.readFileSync(cssPath, "utf8");
        const hasMatches = cssText.match(/:has\(/g) || [];
        if (hasMatches.length > 0) {
            failures.push(`样式产物禁止包含 :has() 选择器（${path.basename(cssPath)} 命中 ${hasMatches.length} 处）`);
        }
    }
}

if (failures.length > 0) {
    console.error("check-package 失败：");
    for (const f of failures) console.error("  - " + f);
    console.error(`包内条目（${entries.length}）：\n  ` + entries.join("\n  "));
    process.exit(1);
}
console.log(`check-package ✓：${entries.length} 个条目全部根相对且必需文件齐全，版本 ${pluginManifest.version}${cssChecked ? "，CSS 零 :has()" : ""}`);
