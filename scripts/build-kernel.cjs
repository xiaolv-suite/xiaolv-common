// 构建内核插件产物 kernel.js（IIFE，供思源内核插件运行时加载）。
// 先落到 .kernel-build/，由 webpack CopyPlugin 复制进 dist/ 并随 package.zip 发布；
// kernel.js 不写入 plugin.json 的 publish.resources（对齐共享 lv-kernel-mcp 契约）。
const fs = require("node:fs");
const path = require("node:path");
const {buildSync} = require("esbuild");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, ".kernel-build");
const outfile = path.join(outDir, "kernel.js");

fs.mkdirSync(outDir, {recursive: true});
buildSync({
    entryPoints: [path.join(root, "src/kernel.ts")],
    outfile,
    bundle: true,
    format: "iife",
    platform: "neutral",
    target: "es2019",
    minify: true,
    legalComments: "none",
    logLevel: "warning",
});
const size = fs.statSync(outfile).size;
console.log(`build-kernel ✓：src/kernel.ts -> .kernel-build/kernel.js（${size} B）`);
