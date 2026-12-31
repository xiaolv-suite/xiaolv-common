// 发布包最终无损重压（Fix A，2026.12.21）：
// ZipPlugin 默认用 zlib 默认压缩档生成 package.zip；此脚本在 build 末尾对 package.zip
// 中每个条目按解压后原始字节重新用最高压缩档（level 9 / memLevel 9-7 / 各 deflate strategy）
// 取最小结果，并保留原条目顺序、名称、时间戳、属性与 UTF-8 标志；不增删条目、不改任何文件内容。
// 同时写回根 package.zip（webpack ZipPlugin 输出位置），不触碰 dist/。
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const zopfli = require("@gfx/zopfli");

const ROOT = path.resolve(__dirname, "..");
const zipPath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, "package.zip");
const {resolveReleaseZipMtime, dosDateTime} = require("./release-zip-mtime.cjs");
// T-W3-03：重压阶段统一写回确定性 DOS 时间戳，不信任输入 zip 的条目时间。
const pluginManifest = require("../plugin.json");
const releaseDos = dosDateTime(resolveReleaseZipMtime(pluginManifest.version));

const STRATEGIES = [
    zlib.constants.Z_DEFAULT_STRATEGY,
    zlib.constants.Z_FILTERED,
    zlib.constants.Z_RLE,
    zlib.constants.Z_HUFFMAN_ONLY,
    zlib.constants.Z_FIXED,
];

function crc32(buffer) {
    if (typeof zlib.crc32 === "function") return zlib.crc32(buffer) >>> 0;
    let table = crc32.table;
    if (!table) {
        table = new Uint32Array(256);
        for (let n = 0; n < 256; n += 1) {
            let c = n;
            for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            table[n] = c >>> 0;
        }
        crc32.table = table;
    }
    let c = 0xffffffff;
    for (let i = 0; i < buffer.length; i += 1) c = table[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function bestDeflate(data) {
    let best = null;
    for (const strategy of STRATEGIES) {
        for (const memLevel of [9, 8, 7]) {
            const compressed = zlib.deflateRawSync(data, {level: 9, memLevel, strategy});
            if (!best || compressed.length < best.length) best = compressed;
        }
    }
    return best;
}

/**
 * 无损重压首选 Zopfli（原始 deflate，level 9 的 3–6% 更小，语义零变化）；
 * 对已压不动/接近原始体积的二进制（PNG 等）跳过 Zopfli，避免无意义耗时；异常回退 zlib best。
 */
async function bestDeflateLossless(data) {
    const zlibBest = bestDeflate(data);
    if (zlibBest.length >= data.length) return zlibBest;
    try {
        const zopfliBest = Buffer.from(await zopfli.deflateAsync(data, {numiterations: 15}));
        return zopfliBest.length < zlibBest.length ? zopfliBest : zlibBest;
    } catch {
        return zlibBest;
    }
}

function readZip(buffer) {
    let eocd = -1;
    for (let i = Math.max(0, buffer.length - 22 - 0xffff); i <= buffer.length - 22; i += 1) {
        if (buffer.readUInt32LE(i) === 0x06054b50) eocd = i;
    }
    if (eocd < 0) throw new Error("repack-package: 找不到 ZIP EOCD");
    const total = buffer.readUInt16LE(eocd + 10);
    const cdOffset = buffer.readUInt32LE(eocd + 16);
    const commentLen = buffer.readUInt16LE(eocd + 20);
    const comment = buffer.subarray(eocd + 22, eocd + 22 + commentLen);
    const entries = [];
    let p = cdOffset;
    for (let i = 0; i < total; i += 1) {
        if (buffer.readUInt32LE(p) !== 0x02014b50) throw new Error("repack-package: 中央目录损坏");
        const central = Buffer.from(buffer.subarray(p, p + 46));
        const nameLen = buffer.readUInt16LE(p + 28);
        const extraLen = buffer.readUInt16LE(p + 30);
        const entryCommentLen = buffer.readUInt16LE(p + 32);
        const name = Buffer.from(buffer.subarray(p + 46, p + 46 + nameLen));
        const centralExtra = Buffer.from(buffer.subarray(p + 46 + nameLen, p + 46 + nameLen + extraLen));
        const entryComment = Buffer.from(buffer.subarray(p + 46 + nameLen + extraLen, p + 46 + nameLen + extraLen + entryCommentLen));
        const method = buffer.readUInt16LE(p + 10);
        const csize = buffer.readUInt32LE(p + 20);
        const localOffset = buffer.readUInt32LE(p + 42);
        if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`repack-package: 本地头损坏 ${name.toString("utf8")}`);
        const lNameLen = buffer.readUInt16LE(localOffset + 26);
        const lExtraLen = buffer.readUInt16LE(localOffset + 28);
        const dataStart = localOffset + 30 + lNameLen + lExtraLen;
        const localExtra = Buffer.from(buffer.subarray(localOffset + 30 + lNameLen, dataStart));
        const compressed = buffer.subarray(dataStart, dataStart + csize);
        let data;
        if (method === 0) data = Buffer.from(compressed);
        else if (method === 8) data = zlib.inflateRawSync(compressed);
        else throw new Error(`repack-package: 不支持的压缩方法 ${method} (${name.toString("utf8")})`);
        entries.push({central, name, centralExtra, entryComment, localExtra, data});
        p += 46 + nameLen + extraLen + entryCommentLen;
    }
    return {entries, comment};
}

async function repack() {
    if (!fs.existsSync(zipPath)) throw new Error(`repack-package: 未找到 ${zipPath}（先 webpack 产出 package.zip）`);
    const before = fs.readFileSync(zipPath);
    const parsed = readZip(before);
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const entry of parsed.entries) {
        const deflated = await bestDeflateLossless(entry.data);
        const stored = entry.data.length <= deflated.length;
        const method = stored ? 0 : 8;
        const payload = stored ? entry.data : deflated;
        const crc = crc32(entry.data);
        const flags = entry.central.readUInt16LE(8) & ~0x0008; // 已知大小，不写 data descriptor
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(entry.central.readUInt16LE(6), 4);
        local.writeUInt16LE(flags, 6);
        local.writeUInt16LE(method, 8);
        /* T-W3-03：local header 与 central header 同写确定性 releaseDos，不保留输入 zip 的条目时间。 */
        local.writeUInt16LE(releaseDos.dosTime, 10);
        local.writeUInt16LE(releaseDos.dosDate, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(payload.length, 18);
        local.writeUInt32LE(entry.data.length, 22);
        local.writeUInt16LE(entry.name.length, 26);
        local.writeUInt16LE(entry.localExtra.length, 28);
        locals.push(local, entry.name, entry.localExtra, payload);

        const central = Buffer.from(entry.central);
        central.writeUInt16LE(releaseDos.dosTime, 12);
        central.writeUInt16LE(releaseDos.dosDate, 14);
        central.writeUInt16LE(flags, 8);
        central.writeUInt16LE(method, 10);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(payload.length, 20);
        central.writeUInt32LE(entry.data.length, 24);
        central.writeUInt32LE(offset, 42);
        centrals.push(central, entry.name, entry.centralExtra, entry.entryComment);
        offset += local.length + entry.name.length + entry.localExtra.length + payload.length;
    }
    const centralBuf = Buffer.concat(centrals);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(parsed.entries.length, 8);
    eocd.writeUInt16LE(parsed.entries.length, 10);
    eocd.writeUInt32LE(centralBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(parsed.comment.length, 20);
    const after = Buffer.concat([...locals, centralBuf, eocd, parsed.comment]);
    const tempPath = `${zipPath}.repack.tmp`;
    fs.writeFileSync(tempPath, after);
    fs.renameSync(tempPath, zipPath);
    console.log(`repack-package ✓：${parsed.entries.length} 条目无损重压（zlib best + Zopfli），${before.length} B -> ${after.length} B（-${before.length - after.length} B）`);
}

repack().catch((err) => {
    console.error(String(err && err.stack || err));
    process.exit(1);
});
