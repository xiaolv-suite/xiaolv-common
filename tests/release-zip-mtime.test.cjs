/*
 * Wave 4（topic#202）common CalVer 确定性 zip mtime 单调公式回归：
 * 31/32/60/61/100+、短月、跨年、SOURCE_DATE_EPOCH 优先，dosDateTime 本地时间字段稳定。
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {resolveReleaseZipMtime, dosDateTime} = require("../scripts/release-zip-mtime.cjs");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(path.join(root, "scripts", "release-zip-mtime.cjs"), "utf8");

const iso = (version, epoch = "") => resolveReleaseZipMtime(version, epoch).toISOString();
assert.equal(iso("2026.12.31"), "2026-12-31T12:00:00.000Z", "patch <= lastDay lands on that day 12:00Z");
assert.equal(iso("2026.12.32"), "2026-12-31T12:00:02.000Z", "overflow steps +2s from last day");
assert.equal(iso("2026.12.60"), "2026-12-31T12:00:58.000Z");
assert.equal(iso("2026.12.61"), "2026-12-31T12:01:00.000Z", "2026.12.61 stays in December 2026");
assert.equal(iso("2026.12.100"), "2026-12-31T12:02:18.000Z", "100+ patch supported by \\d{1,3}");
assert.equal(iso("2026.11.61"), "2026-11-30T12:01:02.000Z", "30-day month anchored to last day");
assert.equal(iso("2026.2.100"), "2026-02-28T12:02:24.000Z", "28-day month anchored to last day");
assert.equal(iso("2026.12.1"), "2026-12-01T12:00:00.000Z", "day-in-month patch below last day keeps exact day");
assert.equal(iso("2027.1.1"), "2027-01-01T12:00:00.000Z", "new year patch 1");
assert.equal(iso("2026.12.61", "1700000000"), "2023-11-14T22:13:20.000Z", "SOURCE_DATE_EPOCH priority");

assert.ok(resolveReleaseZipMtime("2026.12.61", "").getTime() > resolveReleaseZipMtime("2026.12.60", "").getTime(), "monotonic within month");

const previous = process.env.SOURCE_DATE_EPOCH;
process.env.SOURCE_DATE_EPOCH = "1700000000";
try {
    assert.equal(resolveReleaseZipMtime("2026.12.61").toISOString(), "2023-11-14T22:13:20.000Z", "env SOURCE_DATE_EPOCH read by default");
} finally {
    if (previous === undefined) delete process.env.SOURCE_DATE_EPOCH;
    else process.env.SOURCE_DATE_EPOCH = previous;
}

const dos = dosDateTime(new Date("2026-12-31T12:01:00.000Z"));
assert.ok(dos.dosDate > 0 && dos.dosTime > 0, "DOS date/time fields must be valid non-zero values");

/* T-W3-03 尾项：DOS 时间字段统一取 UTC（不随构建机时区漂移） */
const expectedDos = (y, mo, d, h, mi, s) => ({
    dosDate: ((y - 1980) << 9) | (mo << 5) | d,
    dosTime: (h << 11) | (mi << 5) | Math.floor(s / 2),
});
assert.deepEqual(dosDateTime(new Date("2026-12-31T12:00:00.000Z")), expectedDos(2026, 12, 31, 12, 0, 0), "DOS 字段必须按 UTC 解析 2026-12-31T12:00:00Z");
const epochDos = expectedDos(2023, 11, 14, 22, 13, 20);
assert.deepEqual(dosDateTime(new Date(1700000000 * 1000)), epochDos, "SOURCE_DATE_EPOCH=1700000000 必须按 UTC 写成 2023-11-14 22:13:20");
const {spawnSync} = require("node:child_process");
const probe = `const {dosDateTime}=require(${JSON.stringify(path.join(root, "scripts", "release-zip-mtime.cjs"))});process.stdout.write(JSON.stringify(dosDateTime(new Date(1700000000*1000))));`;
for (const tz of ["UTC", "Asia/Shanghai", "America/New_York"]) {
    const r = spawnSync(process.execPath, ["-e", probe], {env: {...process.env, TZ: tz}, encoding: "utf8"});
    assert.equal(r.status, 0, `TZ=${tz} probe failed: ${r.stderr}`);
    assert.deepEqual(JSON.parse(r.stdout), epochDos, `TZ=${tz} 下 DOS 时间必须与 UTC 同值`);
}
assert.match(source, /date\.getUTCFullYear\(\)/, "dosDateTime 必须使用 UTC getter");
assert.doesNotMatch(source, /date\.getFullYear\(\)/, "dosDateTime 禁止使用本地时区 getter");

assert.ok(!source.includes("Math.min(30, lastDay)"), "old min(30,lastDay) clamp retired");
assert.match(source, /\\d\{1,3\}/, "CalVer regex must allow 3-digit patch");
assert.match(source, /const extraSeconds = \(patch - lastDay\) \* 2;/, "DOS 2s monotonic formula required");
assert.match(source, /Date\.UTC\(year, month - 1, lastDay, 12, 0, 0\) \+ extraSeconds \* 1000/, "last-day base + monotonic offset required");

console.log("Wave 4 common CalVer monotonic zip mtime regression passed.");
