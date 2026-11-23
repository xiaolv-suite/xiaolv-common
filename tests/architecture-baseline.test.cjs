"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {spawnSync} = require("node:child_process");

const root = path.resolve(__dirname, "..");

function* walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (fs.statSync(full).isDirectory()) yield* walk(full);
        else yield full;
    }
}

test("架构硬门禁 · src/ 循环依赖数恒为 0 环 (切断全部循环依赖)", () => {
    const cmd = process.platform === "win32" ? "cmd.exe" : "npx";
    const args = process.platform === "win32"
        ? ["/c", "npx", "madge", "--circular", "--extensions", "ts,js,svelte", "--json", "src/"]
        : ["madge", "--circular", "--extensions", "ts,js,svelte", "--json", "src/"];

    const res = spawnSync(cmd, args, {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
    });

    let cycles = [];
    try {
        cycles = JSON.parse(res.stdout || "[]");
    } catch (err) {
        assert.fail(`解析 madge 输出失败: ${err.message}\nstdout: ${res.stdout}\nstderr: ${res.stderr}`);
    }

    assert.equal(
        cycles.length,
        0,
        `发现循环依赖残留！预期为 0 环，当前检测到 ${cycles.length} 环:\n${JSON.stringify(cycles, null, 2)}`
    );
});

test("架构分层守卫 · src/model/ 是纯领域层，禁止反向 import ui/ 或 index.ts", () => {
    const modelDir = path.join(root, "src", "model");
    const modelFiles = [...walk(modelDir)].filter((f) => f.endsWith(".ts"));
    assert.ok(modelFiles.length > 0, "src/model 下应存在源文件");

    const violations = [];
    for (const file of modelFiles) {
        const content = fs.readFileSync(file, "utf8");
        if (/import\s+(?:.+from\s+)?["'](\.\.\/ui|\.\.\/index)/.test(content)) {
            violations.push(path.relative(root, file));
        }
    }

    assert.deepEqual(violations, [], `发现纯领域层反向依赖上层 UI/入口:\n${violations.join("\n")}`);
});

test("架构分层守卫 · src/kernel/ 是底层基础设施层，禁止反向 import ui/ 或 index.ts", () => {
    const kernelDir = path.join(root, "src", "kernel");
    const kernelFiles = [...walk(kernelDir)].filter((f) => f.endsWith(".ts"));
    assert.ok(kernelFiles.length > 0, "src/kernel 下应存在源文件");

    const violations = [];
    for (const file of kernelFiles) {
        const content = fs.readFileSync(file, "utf8");
        if (/import\s+(?:.+from\s+)?["'](\.\.\/ui|\.\.\/index)/.test(content)) {
            violations.push(path.relative(root, file));
        }
    }

    assert.deepEqual(violations, [], `发现底层基础设施反向依赖上层 UI/入口:\n${violations.join("\n")}`);
});

test("架构分层守卫 · src/model/ 是纯领域层，禁止直接依赖 siyuan 宿主 SDK", () => {
    const modelDir = path.join(root, "src", "model");
    const modelFiles = [...walk(modelDir)].filter((f) => f.endsWith(".ts"));

    const violations = [];
    for (const file of modelFiles) {
        const content = fs.readFileSync(file, "utf8");
        if (/from\s+["']siyuan["']/.test(content)) {
            violations.push(path.relative(root, file));
        }
    }

    assert.deepEqual(violations, [], `发现领域模型直接依赖 siyuan SDK:\n${violations.join("\n")}`);
});

test("生态基建守护 · lv-kit 投射文件 (lv-notice-kit.ts / lv-ui.ts) 必须完整存在且不得私自删除", () => {
    const noticeKit = path.join(root, "src", "libs", "lv-notice-kit.ts");
    const uiKit = path.join(root, "src", "libs", "ui", "lv-ui.ts");

    assert.ok(fs.existsSync(noticeKit), "src/libs/lv-notice-kit.ts 必须存在");
    assert.ok(fs.existsSync(uiKit), "src/libs/ui/lv-ui.ts 必须存在");
    assert.ok(fs.statSync(noticeKit).size > 1000, "lv-notice-kit.ts 文件内容异常偏小");
    assert.ok(fs.statSync(uiKit).size > 1000, "lv-ui.ts 文件内容异常偏小");
});

test("入口微内核契约 · src/index.ts 导出默认插件类，并声明完整生命周期 (onload / onunload)", () => {
    const indexPath = path.join(root, "src", "index.ts");
    assert.ok(fs.existsSync(indexPath), "src/index.ts 必须存在");

    const content = fs.readFileSync(indexPath, "utf8");
    assert.ok(/export\s+default\s+class\s+XiaolvCommonPlugin\s+extends\s+Plugin/.test(content), "入口必须导出 XiaolvCommonPlugin");
    assert.ok(/onload\s*\(\s*\)/.test(content), "插件类必须实现 onload 生命周期");
    assert.ok(/onunload\s*\(\s*\)/.test(content), "插件类必须实现 onunload 生命周期");
});
