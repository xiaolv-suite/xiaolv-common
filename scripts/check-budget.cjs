// 产物预算门禁（OPT-08 / OPT-01b）：主包与发布 zip 只准下降。
// 1) hardBytes：超过即失败（硬上限，发版红线）；
// 2) baselineBytes：超过基线 +2% 即失败（棘轮只降不升）；
// 3) 顺手校验：dist 不得出现数字匿名 chunk；plugin.json.publish.resources 必须真实存在。
// 用法：node scripts/check-budget.cjs [--json]（需先 pnpm run build）
"use strict";

const path = require("node:path");
const fs = require("node:fs");
const zlib = require("node:zlib");

const ROOT = path.resolve(__dirname, "..");
const BUDGET_FILE = path.join(ROOT, "bundle-budget.json");
const DIST = path.join(ROOT, "dist");
const json = process.argv.includes("--json");
const failures = [];
const warnings = [];

if (!fs.existsSync(BUDGET_FILE)) {
    console.error("check-budget 失败：缺少 bundle-budget.json");
    process.exit(1);
}
const budget = JSON.parse(fs.readFileSync(BUDGET_FILE, "utf8"));
if (!fs.existsSync(DIST)) {
    console.error("check-budget 失败：缺少 dist/（先 pnpm run build）");
    process.exit(1);
}

const rows = [];
const ratchetPercent = Number(budget.ratchetPercent ?? 2);
for (const [rel, limit] of Object.entries(budget.files ?? {})) {
    const file = path.join(ROOT, rel);
    const exists = fs.existsSync(file);
    if (!exists) {
        failures.push(`缺少受检产物：${rel}`);
        rows.push({rel, exists: false});
        continue;
    }
    const bytes = fs.statSync(file).size;
    const gzipBytes = /\.(js|css)$/.test(rel) ? zlib.gzipSync(fs.readFileSync(file), {level: 9}).length : null;
    const hard = Number(limit.hardBytes ?? Number.POSITIVE_INFINITY);
    const baseline = Number(limit.baselineBytes ?? hard);
    const ratchetMax = Math.round(baseline * (1 + ratchetPercent / 100));
    const status = bytes > hard ? "fail" : bytes > ratchetMax ? "fail" : bytes > Math.round(baseline * 1.01) ? "warn" : "ok";
    if (status === "fail") {
        failures.push(`${rel} 体积 ${bytes} B 超阈值（hard ${hard} B / 棘轮 ${ratchetMax} B，基线 ${baseline} B）`);
    } else if (status === "warn") {
        warnings.push(`${rel} 体积 ${bytes} B 接近棘轮上限 ${ratchetMax} B`);
    }
    rows.push({rel, bytes, gzipBytes, baseline, ratchetMax, hard, status});
}

// dist 禁止数字匿名 chunk：无法写进 publish.resources，也无法在发版审阅里定位来源。
const numericChunks = fs.existsSync(DIST)
    ? fs.readdirSync(DIST).filter((name) => /^\d+\.js$/.test(name))
    : [];
if (numericChunks.length > 0) {
    failures.push(`dist 出现数字匿名 chunk：${numericChunks.join(", ")}（必须在 webpack.config.js 命名）`);
}

// publish.resources 必须与真实产物一致（缺文件 = 发布端 404）。
const pluginManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "plugin.json"), "utf8"));
const resources = pluginManifest?.publish?.resources ?? [];
const missingResources = resources.filter((rel) => !fs.existsSync(path.join(DIST, rel)));
if (missingResources.length > 0) {
    failures.push(`publish.resources 指向不存在的产物：${missingResources.join(", ")}`);
}

const payload = {rows, numericChunks, missingResources, warnings, failures};
if (json) {
    console.log(JSON.stringify(payload, null, 2));
} else {
    for (const row of rows) {
        if (!row.exists) continue;
        const gz = row.gzipBytes === null ? "" : `（gzip ${row.gzipBytes} B）`;
        console.log(`  ${row.status.toUpperCase().padEnd(4)} ${row.rel}：${row.bytes} B${gz} / hard ${row.hard} B / 棘轮 ${row.ratchetMax} B`);
    }
    for (const w of warnings) console.warn("  警告：" + w);
}
if (failures.length > 0) {
    console.error("check-budget 失败：");
    for (const f of failures) console.error("  - " + f);
    process.exit(1);
}
if (!json) console.log(`check-budget ✓：${rows.length} 个产物在预算内，0 数字匿名 chunk，publish.resources ${resources.length} 项齐全`);
