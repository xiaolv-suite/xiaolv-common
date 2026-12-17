"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {spawnSync} = require("node:child_process");
const {listZipEntries} = require("../scripts/zip-entries.cjs");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "scripts", "repack-package.cjs");

function makeStoredZip(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const {name, data} of entries) {
        const nameBuf = Buffer.from(name, "utf8");
        const buf = Buffer.from(data);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0x800, 6);
        local.writeUInt16LE(0, 8);
        local.writeUInt32LE(buf.length, 18);
        local.writeUInt32LE(buf.length, 22);
        local.writeUInt16LE(nameBuf.length, 26);
        locals.push(local, nameBuf, buf);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(0x800, 8);
        central.writeUInt16LE(0, 10);
        central.writeUInt32LE(buf.length, 20);
        central.writeUInt32LE(buf.length, 24);
        central.writeUInt16LE(nameBuf.length, 28);
        central.writeUInt32LE(offset, 42);
        centrals.push(central, nameBuf);
        offset += local.length + nameBuf.length + buf.length;
    }
    const cd = Buffer.concat(centrals);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(cd.length, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, cd, eocd]);
}

test("repack-package: 无损重压保留条目清单/顺序并写出有效 zip", (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xlc-repack-"));
    t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
    const zipPath = path.join(dir, "package.zip");
    const names = ["index.js", "README.md", "i18n/zh-CN.json"];
    fs.writeFileSync(zipPath, makeStoredZip([
        {name: names[0], data: "console.log('xlc-repack');\n".repeat(80)},
        {name: names[1], data: "# readme\n".repeat(60)},
        {name: names[2], data: JSON.stringify({a: "中文重复".repeat(50)})},
    ]));
    const before = fs.statSync(zipPath).size;
    const result = spawnSync(process.execPath, [script, zipPath], {encoding: "utf8"});
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /无损重压/);
    const out = fs.readFileSync(zipPath);
    assert.equal(out[0], 0x50);
    assert.equal(out[1], 0x4b);
    assert.deepEqual(listZipEntries(out), names);
    assert.ok(out.length <= before, `重压不应变大（before=${before} after=${out.length}）`);
});

test("repack-package: 缺少 zip 时失败退出", () => {
    const missing = path.join(os.tmpdir(), `xlc-repack-missing-${process.pid}.zip`);
    fs.rmSync(missing, {force: true});
    const result = spawnSync(process.execPath, [script, missing], {encoding: "utf8"});
    assert.equal(result.status, 1);
    assert.match(result.stderr, /未找到/);
});
