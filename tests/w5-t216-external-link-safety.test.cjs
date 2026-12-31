"use strict";

/* T-W2-16 第二批：外链安全回归（noopener,noreferrer）。
   - action-menu 打开网页外链必须带 noopener,noreferrer；
   - commands.openExternal 必须同时阻断 opener 与 referrer；
   - 生产源码中所有 window.open(..., "_blank") 调用都必须显式携带 noopener。 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(relative) {
    return fs.readFileSync(path.join(root, relative), "utf8");
}

function walk(dir, out = []) {
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, out);
        else if (/\.(ts|svelte)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) out.push(full);
    }
    return out;
}

test("action-menu 外链打开带 noopener,noreferrer", () => {
    const source = read("src/ui/dialog-domains/action-menu.ts");
    assert.match(
        source,
        /window\.open\(targetUrl,\s*"_blank",\s*"noopener,noreferrer"\)/,
        "action-menu.ts 打开网页外链必须带 noopener,noreferrer",
    );
});

test("commands.openExternal 外链打开带 noopener,noreferrer", () => {
    const source = read("src/service/commands.ts");
    assert.match(
        source,
        /window\.open\(url,\s*"_blank",\s*"noopener,noreferrer"\)/,
        "commands.ts openExternal 必须带 noopener,noreferrer",
    );
});

test("src 中所有带 _blank 的 window.open 都声明 noopener", () => {
    const offenders = [];
    for (const file of walk(path.join(root, "src"))) {
        const source = fs.readFileSync(file, "utf8");
        const lines = source.split(/\r?\n/);
        lines.forEach((line, index) => {
            if (!/window\.open\(/.test(line)) return;
            if (!/["']_blank["']/.test(line)) return;
            // 允许单引号/双引号，但第三个参数必须存在且包含 noopener
            const match = line.match(/window\.open\(([\s\S]*)\)/);
            if (!match) return;
            const args = match[1];
            if (!/noopener/.test(args)) {
                offenders.push(`${path.relative(root, file)}:${index + 1}: ${line.trim()}`);
            }
        });
    }
    assert.deepEqual(offenders, [], `window.open 外链缺少 noopener:\n${offenders.join("\n")}`);
});
