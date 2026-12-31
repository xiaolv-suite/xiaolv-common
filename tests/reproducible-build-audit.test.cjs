/*
 * T-W3-03 尾项：common 双构建审计与发布/预检接线守卫。
 * - repro:audit 脚本存在且连续两次 build 比较 dist/index.js + dist/index.css + package.zip；
 * - CI post-test 执行 repro:audit；
 * - release.yml 保持 zip-from-dist: false（不让 Info-ZIP 按 wall-clock mtime 覆盖确定性包）；
 * - linux-zip-preflight.yml 不自建 zip 覆盖 package.zip。
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("common repro:audit 双构建审计脚本与 CI/发布接线", () => {
    const pkg = JSON.parse(read("package.json"));
    assert.equal(pkg.scripts["repro:audit"], "node scripts/reproducible-build-audit.cjs");
    const script = read("scripts/reproducible-build-audit.cjs");
    assert.match(script, /for \(let round = 1; round <= 2; round \+= 1\)/);
    assert.match(script, /dist\/index\.js/);
    assert.match(script, /dist\/index\.css/);
    assert.match(script, /package\.zip/);
    assert.match(script, /createHash\(['"]sha256['"]\)/);
    const ci = read(".github/workflows/ci.yml");
    assert.match(ci, /post-test-commands:[\s\S]*pnpm run repro:audit/);
    const release = read(".github/workflows/release.yml");
    assert.match(release, /zip-from-dist:\s*false/);
    const preflight = read(".github/workflows/linux-zip-preflight.yml");
    assert.doesNotMatch(preflight, /\bzip\s+-r\b/, "预检不得用 Info-ZIP 按文件 mtime 覆盖 package.zip");
    assert.match(preflight, /pnpm run build/);
});
