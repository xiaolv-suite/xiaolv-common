/*
 * T-W3-03 尾项：common repack-package 确定性回归。
 * - 输入 zip 的 local/central 时间戳即使不同/随构建时刻变化，repack 后 local 与 central 均写 releaseDos；
 * - 同一版本/同一 SOURCE_DATE_EPOCH 下两次 repack 输出逐字节同 SHA；
 * - SOURCE_DATE_EPOCH 优先，且 DOS 时间按 UTC 解析（跨时区一致）；
 * - 条目清单/顺序/解压内容保持不变。
 */
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {spawnSync} = require("node:child_process");
const {listZipEntries} = require("../scripts/zip-entries.cjs");
const {resolveReleaseZipMtime, dosDateTime} = require("../scripts/release-zip-mtime.cjs");
const pluginManifest = require("../plugin.json");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "scripts", "repack-package.cjs");

function makeStoredZip(entries, dateTime) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const {name, data, localDateTime, centralDateTime} of entries) {
        const nameBuf = Buffer.from(name, "utf8");
        const buf = Buffer.from(data);
        const ld = localDateTime || dateTime;
        const cd = centralDateTime || dateTime;
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0x800, 6);
        local.writeUInt16LE(0, 8);
        local.writeUInt16LE(ld.dosTime, 10);
        local.writeUInt16LE(ld.dosDate, 12);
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
        central.writeUInt16LE(cd.dosTime, 12);
        central.writeUInt16LE(cd.dosDate, 14);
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

function inspectZip(buffer) {
    let eocd = -1;
    for (let i = buffer.length - 22; i >= 0; i -= 1) {
        if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    assert.ok(eocd >= 0, "EOCD present");
    const total = buffer.readUInt16LE(eocd + 10);
    let p = buffer.readUInt32LE(eocd + 16);
    const entries = [];
    for (let i = 0; i < total; i += 1) {
        assert.equal(buffer.readUInt32LE(p), 0x02014b50, "central signature");
        const time = buffer.readUInt16LE(p + 12);
        const date = buffer.readUInt16LE(p + 14);
        const nameLen = buffer.readUInt16LE(p + 28);
        const extraLen = buffer.readUInt16LE(p + 30);
        const commentLen = buffer.readUInt16LE(p + 32);
        const localOffset = buffer.readUInt32LE(p + 42);
        const name = buffer.toString("utf8", p + 46, p + 46 + nameLen);
        assert.equal(buffer.readUInt32LE(localOffset), 0x04034b50, `local signature ${name}`);
        entries.push({
            name,
            centralTime: time,
            centralDate: date,
            localTime: buffer.readUInt16LE(localOffset + 10),
            localDate: buffer.readUInt16LE(localOffset + 12),
        });
        p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
}

const samples = [
    {name: "index.js", data: "console.log('repack-determinism');\n".repeat(60)},
    {name: "README.md", data: "# readme\n".repeat(40)},
    {name: "i18n/zh-CN.json", data: JSON.stringify({title: "常用".repeat(20)})},
];

function runRepack(inputBuffer, env = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xlc-repack-det-"));
    const zipPath = path.join(dir, "package.zip");
    fs.writeFileSync(zipPath, inputBuffer);
    const cleanEnv = {...process.env};
    delete cleanEnv.SOURCE_DATE_EPOCH;
    Object.assign(cleanEnv, env);
    const result = spawnSync(process.execPath, [script, zipPath], {encoding: "utf8", env: cleanEnv});
    assert.equal(result.status, 0, result.stderr);
    const out = fs.readFileSync(zipPath);
    fs.rmSync(dir, {recursive: true, force: true});
    return out;
}

test("repack-package：异时间戳输入两次 repack 输出逐字节同 SHA，local/central 均写 releaseDos", () => {
    const t1 = {dosTime: 0x1234, dosDate: 0x5678};
    const t2 = {dosTime: 0x4321, dosDate: 0x7abc};
    const t3 = {dosTime: 0x2222, dosDate: 0x5555};
    const inputA = makeStoredZip(samples.map((s) => ({...s, localDateTime: t1, centralDateTime: t2})), t1);
    const inputB = makeStoredZip(samples.map((s) => ({...s, localDateTime: t3, centralDateTime: t3})), t3);
    const outA = runRepack(inputA);
    const outB = runRepack(inputB);
    const shaA = crypto.createHash("sha256").update(outA).digest("hex");
    const shaB = crypto.createHash("sha256").update(outB).digest("hex");
    assert.equal(shaA, shaB, "不同输入时间戳的两次 repack 必须输出相同 SHA-256");
    assert.deepEqual(listZipEntries(outA), samples.map((s) => s.name), "条目清单与顺序保持不变");

    const expected = dosDateTime(resolveReleaseZipMtime(pluginManifest.version, ""));
    for (const entry of inspectZip(outA)) {
        assert.equal(entry.localTime, expected.dosTime, `${entry.name} local dosTime`);
        assert.equal(entry.localDate, expected.dosDate, `${entry.name} local dosDate`);
        assert.equal(entry.centralTime, expected.dosTime, `${entry.name} central dosTime`);
        assert.equal(entry.centralDate, expected.dosDate, `${entry.name} central dosDate`);
    }
});

test("repack-package：SOURCE_DATE_EPOCH 优先生效且按 UTC 写入 DOS 时间（与 TZ 无关）", () => {
    const input = makeStoredZip(samples, {dosTime: 0x1111, dosDate: 0x2222});
    const epochOut = runRepack(input, {SOURCE_DATE_EPOCH: "1700000000", TZ: "Asia/Shanghai"});
    const epochOutUtc = runRepack(input, {SOURCE_DATE_EPOCH: "1700000000", TZ: "UTC"});
    const epochOutNY = runRepack(input, {SOURCE_DATE_EPOCH: "1700000000", TZ: "America/New_York"});
    assert.deepEqual(epochOut, epochOutUtc, "不同 TZ 下 SOURCE_DATE_EPOCH 输出必须逐字节一致");
    assert.deepEqual(epochOut, epochOutNY, "不同 TZ 下 SOURCE_DATE_EPOCH 输出必须逐字节一致");
    const expected = {dosTime: (22 << 11) | (13 << 5) | 10, dosDate: ((2023 - 1980) << 9) | (11 << 5) | 14};
    for (const entry of inspectZip(epochOut)) {
        assert.equal(entry.centralTime, expected.dosTime, `${entry.name} central epoch dosTime`);
        assert.equal(entry.localTime, expected.dosTime, `${entry.name} local epoch dosTime`);
        assert.equal(entry.centralDate, expected.dosDate, `${entry.name} central epoch dosDate`);
        assert.equal(entry.localDate, expected.dosDate, `${entry.name} local epoch dosDate`);
    }
    const defaultOut = runRepack(input, {});
    assert.notEqual(
        crypto.createHash("sha256").update(defaultOut).digest("hex"),
        crypto.createHash("sha256").update(epochOut).digest("hex"),
        "SOURCE_DATE_EPOCH 必须改变归档时间戳（非默认构建）",
    );
});
