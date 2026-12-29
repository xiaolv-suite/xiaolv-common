/* v2026.12.57 追单守门：
   1) uninstall 只清理运行时，保留 config.json / state.json（卸载零丢数铁律）；
   2) 补齐 .github/ISSUE_TEMPLATE/ 与 PULL_REQUEST_TEMPLATE.md 规范模板。 */
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {buildSync} = require("esbuild");

const root = path.resolve(__dirname, "..");

function loadPluginClass() {
    const sourcePath = path.join(root, "src", "index.ts");
    const built = buildSync({
        entryPoints: [sourcePath],
        bundle: true,
        platform: "node",
        format: "cjs",
        write: false,
        external: ["siyuan"],
        alias: {"@": path.join(root, "src")},
        loader: {".scss": "empty"},
        logLevel: "silent",
    });
    const Module = require("node:module");
    const shim = new Module(sourcePath);
    shim.filename = sourcePath;
    shim.paths = Module._nodeModulePaths(path.dirname(sourcePath));
    const originalRequire = shim.require.bind(shim);
    shim.require = (id) => id === "siyuan"
        ? {...require("./stub-siyuan.cjs"), Plugin: class {}}
        : originalRequire(id);
    shim._compile(built.outputFiles[0].text, sourcePath);
    return shim.exports.default;
}

test("W1-1257-COMMON-UNINSTALL 卸载零丢数：uninstall 仅 onunload，绝不删除 config.json / state.json", async () => {
    const Plugin = loadPluginClass();
    const plugin = new Plugin();
    let unloadCalls = 0;
    const removedKeys = [];
    plugin.onunload = async () => { unloadCalls += 1; };
    plugin.removeData = async (key) => { removedKeys.push(key); return true; };
    await plugin.uninstall();
    assert.equal(unloadCalls, 1, "uninstall 必须执行 onunload 释放运行时资源");
    assert.deepEqual(removedKeys, [], "uninstall 不得调用 removeData 删除任何用户业务文件");
    const indexSource = fs.readFileSync(path.join(root, "src", "index.ts"), "utf8");
    assert.doesNotMatch(indexSource, /async uninstall\(\): Promise<void>[\s\S]*?removeData\s*\(/, "uninstall 源码不得残留 removeData 删除调用");
});

test("W1-1257-COMMON-TEMPLATES 补齐 Issue/PR 模板并遵循兄弟仓规范", () => {
    const required = [
        ".github/ISSUE_TEMPLATE/bug_report.yml",
        ".github/ISSUE_TEMPLATE/feature_request.yml",
        ".github/ISSUE_TEMPLATE/config.yml",
        ".github/PULL_REQUEST_TEMPLATE.md",
    ];
    for (const rel of required) {
        const full = path.join(root, rel);
        assert.ok(fs.existsSync(full), `必须补齐 ${rel}`);
        assert.ok(fs.statSync(full).size > 40, `${rel} 不得为空模板`);
    }
    const bug = fs.readFileSync(path.join(root, ".github/ISSUE_TEMPLATE/bug_report.yml"), "utf8");
    const config = fs.readFileSync(path.join(root, ".github/ISSUE_TEMPLATE/config.yml"), "utf8");
    const pr = fs.readFileSync(path.join(root, ".github/PULL_REQUEST_TEMPLATE.md"), "utf8");
    assert.match(bug, /name:\s*缺陷报告/);
    assert.match(bug, /隐私|脱敏/);
    assert.match(bug, /plugin-version|插件版本/);
    assert.match(config, /blank_issues_enabled:\s*false/);
    assert.match(config, /xiaolv-suite\/xiaolv-common\/security\/advisories\/new/);
    assert.match(pr, /pnpm test/);
    assert.match(pr, /pnpm run check/);
    assert.match(pr, /安全|隐私/);
});
