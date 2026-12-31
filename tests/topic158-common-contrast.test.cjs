"use strict";

// topic#158 WP2：小驴常用 light 主题文本 token 对比度（WCAG 2.1 AA 普通文本 4.5:1）。
// 仅校验值/用法契约，不依赖构建产物；暗色与 Graphite Mist 显式覆盖保持不变。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const tokensScss = fs.readFileSync(path.join(root, "src", "styles", "tokens-r187.scss"), "utf8");
const indexScss = fs.readFileSync(path.join(root, "src", "styles", "index.scss"), "utf8");

function block(name, next) {
    const start = tokensScss.indexOf(name);
    assert.notEqual(start, -1, `缺少 ${name}`);
    const end = tokensScss.indexOf(next, start);
    assert.notEqual(end, -1, `缺少 ${next}`);
    return tokensScss.slice(start, end);
}

const light = block("@mixin light-palette", "@mixin dark-palette");
const dark = block("@mixin dark-palette", "// :is()");
const mistLight = block("@mixin graphite-mist-light", "@mixin graphite-mist-dark");
const mistDark = block("@mixin graphite-mist-dark", ":is(#{$roots}).xlc-gm-surface");

function token(src, name) {
    const m = new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{3,8})\\s*;`).exec(src);
    assert.ok(m, `缺少令牌 ${name}`);
    return m[1].toLowerCase();
}

function rgb(hex) {
    let h = hex.replace("#", "");
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}
function toHex(list) {
    return "#" + list.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
}
function channel(v) {
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
function luminance(hex) {
    const [r, g, b] = rgb(hex).map(channel);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(fg, bg) {
    const a = luminance(fg), b = luminance(bg);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function mix(fg, bg, alpha) {
    const F = rgb(fg), B = rgb(bg);
    return toHex(F.map((v, i) => v * alpha + B[i] * (1 - alpha)));
}

const LIGHT_BGS = {
    surface: "#ffffff",
    canvas: "#f6f6fb",
    soft: "#f0f0f8",
    lavender: "#eeecfb",
    listHover: mix("#5e59cb", "#ffffff", 0.08),
    successSoft: "#edf7f2",
    dataSoft: "#edf7f2",
    mistSoft: "#F1F3F7",
    mistLavender: "#EEF0FD",
};

test("topic#158 常用：light 文本 token 改为同色相最小加深值，暗色/Graphite Mist 显式值不动", () => {
    assert.equal(token(light, "--xlc-data-accent"), "#047b56");
    assert.equal(token(light, "--xlc-success"), "#047b56");
    assert.equal(token(light, "--xlc-tok-comment"), "#6c697e");
    assert.equal(token(light, "--xlc-mango"), "#945800");
    // 非文本星标图标（★ 字形）保留原色，作为非文本白名单不改。
    assert.equal(token(light, "--xlc-favorite"), "#e8a020");

    assert.equal(token(dark, "--xlc-data-accent"), "#34d399");
    assert.equal(token(dark, "--xlc-success"), "#34d399");
    assert.equal(token(dark, "--xlc-tok-comment"), "#8a869e");
    assert.equal(token(dark, "--xlc-mango"), "#ffa726");
    assert.equal(token(dark, "--xlc-favorite"), "#f4c78a");

    assert.equal(token(mistLight, "--xlc-data-accent"), "#2a7a56");
    assert.equal(token(mistLight, "--xlc-success"), "#2a7a56");
    assert.equal(token(mistDark, "--xlc-data-accent"), "#55bd8d");
    assert.equal(token(mistDark, "--xlc-success"), "#55bd8d");
});

test("topic#158 常用：data-accent / success 在全部浅底及 success-soft 实色底 ≥ 4.5:1", () => {
    for (const name of ["--xlc-data-accent", "--xlc-success"]) {
        const color = token(light, name);
        for (const [bgName, bg] of Object.entries(LIGHT_BGS)) {
            const ratio = contrast(color, bg);
            assert.ok(ratio >= 4.5, `${name} ${color} on ${bgName} ${bg} = ${ratio.toFixed(3)} < 4.5`);
        }
    }
    // success-soft / data-soft 在 light 下是实色 #edf7f2（非 alpha 合成）；
    // 若未来改成 color-mix 半透明合成底，需按加深后的 success 重新校验对比度。
    assert.equal(token(light, "--xlc-success-soft"), "#edf7f2");
    assert.equal(token(light, "--xlc-data-soft"), "#edf7f2");
    for (const name of ["--xlc-success-soft", "--xlc-data-soft"]) {
        assert.ok(contrast(token(light, "--xlc-success"), token(light, name)) >= 4.5);
        assert.ok(contrast(token(light, "--xlc-data-accent"), token(light, name)) >= 4.5);
    }
});

test("topic#158 常用：tok-comment 在代码块浅底（soft / mistSoft / canvas / surface）≥ 4.5:1", () => {
    const color = token(light, "--xlc-tok-comment");
    for (const [bgName, bg] of Object.entries(LIGHT_BGS)) {
        const ratio = contrast(color, bg);
        assert.ok(ratio >= 4.5, `tok-comment ${color} on ${bgName} ${bg} = ${ratio.toFixed(3)} < 4.5`);
    }
});

test("topic#158 常用：bento 芒果数值在其 mango-soft 合成底上 ≥ 4.5:1", () => {
    const color = token(light, "--xlc-mango");
    const softs = [
        ["default-soft", "#f0f0f8"],
        ["default-canvas", "#f6f6fb"],
        ["surface", "#ffffff"],
        ["mist-soft", "#F1F3F7"],
        ["mist-canvas", "#F7F8FA"],
    ];
    for (const [bgName, bg] of softs) {
        const composite = mix("#ff9800", bg, 0.14);
        const ratio = contrast(color, composite);
        assert.ok(ratio >= 4.5, `mango ${color} on ${bgName} composite ${composite} = ${ratio.toFixed(3)} < 4.5`);
    }
});

test("topic#158 常用：深色统计卡数值改用 mint 令牌，浅/暗模式深底均 ≥ 4.5:1", () => {
    assert.match(indexScss, /\.xlc-insights-val\s*\{[^}]*color:\s*var\(--lv-accent-mint\);/);
    // W2/WP2：深色卡数值自身声明与父卡同底色，供跨仓 wp2-gates 局部背景识别（零视觉变化）。
    assert.match(indexScss, /\.xlc-insights-val\s*\{[^}]*background-color:\s*var\(--xlc-dark-card\);/);
    assert.ok(!/\.xlc-insights-val\s*\{[^}]*color:\s*var\(--xlc-data-accent\);/.test(indexScss));
    const lightMint = token(light, "--lv-accent-mint");
    const darkMint = token(dark, "--lv-accent-mint");
    assert.ok(contrast(lightMint, token(light, "--xlc-dark-card")) >= 4.5);
    assert.ok(contrast(darkMint, token(dark, "--xlc-dark-card")) >= 4.5);
});
