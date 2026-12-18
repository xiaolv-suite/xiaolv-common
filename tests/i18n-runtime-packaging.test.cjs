"use strict";

/**
 * 0.1 常用 i18n 无损去重回归：
 * - 源目录 / 构建配置 / 产物仅保留思源 3.9 内核优先读取的 zh-CN.json 与 en.json；
 * - dist/i18n 与 package.zip（若已构建）只含 2 份词典且与源逐字节一致；
 * - 中英词典切换、%s 占位替换与缺键回退冒烟。
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const zlib = require("node:zlib");

const root = path.resolve(__dirname, "..");
const i18nDir = path.join(root, "src", "i18n");
const zhBytes = fs.readFileSync(path.join(i18nDir, "zh-CN.json"));
const enBytes = fs.readFileSync(path.join(i18nDir, "en.json"));

function readZipEntries(buffer) {
    let eocd = -1;
    for (let i = Math.max(0, buffer.length - 22 - 0xffff); i <= buffer.length - 22; i += 1) {
        if (buffer.readUInt32LE(i) === 0x06054b50) eocd = i;
    }
    assert.ok(eocd >= 0, "package.zip 缺少 EOCD");
    const total = buffer.readUInt16LE(eocd + 10);
    let p = buffer.readUInt32LE(eocd + 16);
    const entries = [];
    for (let i = 0; i < total; i += 1) {
        assert.equal(buffer.readUInt32LE(p), 0x02014b50, "package.zip 中央目录损坏");
        const method = buffer.readUInt16LE(p + 10);
        const csize = buffer.readUInt32LE(p + 20);
        const nameLen = buffer.readUInt16LE(p + 28);
        const extraLen = buffer.readUInt16LE(p + 30);
        const commentLen = buffer.readUInt16LE(p + 32);
        const localOffset = buffer.readUInt32LE(p + 42);
        const name = buffer.subarray(p + 46, p + 46 + nameLen).toString("utf8");
        assert.equal(buffer.readUInt32LE(localOffset), 0x04034b50, `package.zip 本地头损坏：${name}`);
        const lNameLen = buffer.readUInt16LE(localOffset + 26);
        const lExtraLen = buffer.readUInt16LE(localOffset + 28);
        const dataStart = localOffset + 30 + lNameLen + lExtraLen;
        const raw = buffer.subarray(dataStart, dataStart + csize);
        let data;
        if (method === 0) data = Buffer.from(raw);
        else if (method === 8) data = zlib.inflateRawSync(raw);
        else throw new Error(`package.zip 不支持的压缩方式 ${method}：${name}`);
        entries.push({name, data});
        p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
}

function translate(dict, key, ...args) {
    let text = dict[key] ?? key;
    for (const arg of args) text = text.replace("%s", arg);
    return text;
}

test("i18n 源目录 / 构建配置仅保留 zh-CN.json 与 en.json 权威词典", () => {
    assert.deepEqual(fs.readdirSync(i18nDir).sort(), ["en.json", "zh-CN.json"], "源目录不得出现 zh_CN/en_US 等别名副本");
    const webpackText = fs.readFileSync(path.join(root, "webpack.config.js"), "utf8");
    assert.match(webpackText, /\{from:\s*"src\/i18n",\s*to:\s*"\.\/i18n"\}/, "构建应直接复制 src/i18n");
    assert.doesNotMatch(webpackText, /i18n\/(?:zh_CN|en_US)\.json/, "构建不得再复制 zh_CN.json / en_US.json 别名副本");
    const pkgText = fs.readFileSync(path.join(root, "scripts", "check-package.cjs"), "utf8");
    assert.match(pkgText, /i18n\/zh-CN\.json/);
    assert.match(pkgText, /i18n\/en\.json/);
    assert.match(pkgText, /禁止别名副本/);
});

test("i18n 中英切换、占位替换与缺键回退冒烟", () => {
    const zh = JSON.parse(zhBytes.toString("utf8"));
    const en = JSON.parse(enBytes.toString("utf8"));
    assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort(), "中英词典键集必须一致");
    assert.equal(zh.pluginName, "小驴常用");
    assert.notEqual(en.pluginName, zh.pluginName, "英文词典应切换到英文插件名");
    assert.equal(zh.saved, "已保存：%s");
    assert.equal(en.saved, "Saved: %s");
    assert.equal(translate(zh, "saved", "示例"), "已保存：示例");
    assert.equal(translate(en, "saved", "Sample"), "Saved: Sample");
    assert.equal(translate(zh, "__xlc_missing_key__"), "__xlc_missing_key__");
    assert.equal(translate(en, "__xlc_missing_key__"), "__xlc_missing_key__");
});

test("已构建的 dist/i18n 与 package.zip 仅 2 份词典且与源逐字节一致", () => {
    const distI18n = path.join(root, "dist", "i18n");
    if (fs.existsSync(distI18n)) {
        const names = fs.readdirSync(distI18n).sort();
        assert.deepEqual(names, ["en.json", "zh-CN.json"], "dist/i18n 只应包含 2 份权威词典");
        assert.ok(fs.readFileSync(path.join(distI18n, "zh-CN.json")).equals(zhBytes), "dist zh-CN.json 必须与源逐字节一致");
        assert.ok(fs.readFileSync(path.join(distI18n, "en.json")).equals(enBytes), "dist en.json 必须与源逐字节一致");
    }
    const zipPath = path.join(root, "package.zip");
    if (fs.existsSync(zipPath)) {
        const entries = readZipEntries(fs.readFileSync(zipPath));
        const i18nEntries = entries.filter((entry) => entry.name.startsWith("i18n/"));
        assert.deepEqual(i18nEntries.map((entry) => entry.name).sort(), ["i18n/en.json", "i18n/zh-CN.json"], "package.zip 的 i18n 只应包含 2 份权威词典");
        assert.ok(i18nEntries.find((entry) => entry.name === "i18n/zh-CN.json").data.equals(zhBytes), "zip zh-CN.json 必须与源逐字节一致");
        assert.ok(i18nEntries.find((entry) => entry.name === "i18n/en.json").data.equals(enBytes), "zip en.json 必须与源逐字节一致");
    }
});
