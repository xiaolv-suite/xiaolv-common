// 发布自检：全仓密钥字面量扫描（CI 与本地共用）。
// 覆盖 ts/js/cjs/mjs/json/md/scss/html/txt；跳过 node_modules/.git/dist/构建产物。
// 命中即输出文件与规则并退出 1；干净则输出通过。
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", ".github"]);
const SKIP_FILES = new Set(["docs/design/harness-bundle.js", "package.zip"]);
const TEXT_RE = /\.(ts|js|cjs|mjs|json|md|scss|html|txt)$/;
// 只读跨仓同步测试夹具内的固定无害占位符，仅对该文件内精确字面量定向豁免，不跳过整文件。
const FILE_LITERAL_ALLOWLIST = new Map([
    ["tests/ecosystem-reliability/ai-theme-ui.cjs", ["sk-" + "abcdef123456789012345678"]],
]);

function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripAllowlistedLiterals(rel, text) {
    const literals = FILE_LITERAL_ALLOWLIST.get(rel);
    if (!literals?.length) return text;
    let masked = text;
    for (const literal of literals) {
        const exactTokenRe = new RegExp(`(?<![A-Za-z0-9-])${escapeRegExp(literal)}(?![A-Za-z0-9])`, "g");
        masked = masked.replace(exactTokenRe, " ");
    }
    return masked;
}

const PATTERNS = [
    [/api-[\w]{20,}/, "api-key-like"],
    [/token\s*[:=]\s*['"][A-Za-z0-9]{16,}['"]/, "token-literal"],
    [/(sk|pk)-[A-Za-z0-9]{20,}/, "secret-key-like"],
    [/AIza[A-Za-z0-9_-]{30,}/, "google-api-key"],
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private-key-block"],
];

function scanText(rel, rawText) {
    const text = stripAllowlistedLiterals(rel, rawText);
    const matched = [];
    for (const [re, label] of PATTERNS) {
        if (re.test(text)) matched.push(`${rel} :: ${label}`);
    }
    return matched;
}

function scanDirectory(rootDir = ROOT) {
    const hits = [];
    function walk(dir) {
        for (const name of fs.readdirSync(dir)) {
            const p = path.join(dir, name);
            const rel = path.relative(rootDir, p).split(path.sep).join("/");
            const st = fs.statSync(p);
            if (st.isDirectory()) {
                if (!SKIP_DIRS.has(name)) walk(p);
                continue;
            }
            if (SKIP_FILES.has(rel) || !TEXT_RE.test(name)) continue;
            hits.push(...scanText(rel, fs.readFileSync(p, "utf8")));
        }
    }
    walk(rootDir);
    return hits;
}

module.exports = {
    FILE_LITERAL_ALLOWLIST,
    PATTERNS,
    stripAllowlistedLiterals,
    scanText,
    scanDirectory,
};

if (require.main === module) {
    const hits = scanDirectory(ROOT);
    if (hits.length > 0) {
        console.error("密钥扫描命中：");
        console.error(hits.join("\n"));
        process.exit(1);
    }
    console.log("密钥扫描：未发现可疑字面量");
}
