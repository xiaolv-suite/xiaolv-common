// T-W3-03 / Wave 4：发布 zip 的确定性归档时间戳。
// 优先级：SOURCE_DATE_EPOCH（秒）> CalVer 版本号 YYYY.M.N 发版月最后一日 12:00 UTC + 2s 单调步进 > git HEAD 提交时间 > 固定兜底。
// 同一份源码在同一提交/版本上连续构建必须得到逐字节一致的 package.zip。
"use strict";

function resolveReleaseZipMtime(version, sourceDateEpoch = process.env.SOURCE_DATE_EPOCH) {
    const envEpoch = Number.parseInt(String(sourceDateEpoch ?? "").trim(), 10);
    if (Number.isFinite(envEpoch) && envEpoch > 0) {
        return new Date(envEpoch * 1000);
    }
    const calver = /^(\d{4})\.(\d{1,2})\.(\d{1,3})(?:$|[.-])/.exec(String(version || "").trim());
    if (calver) {
        // CalVer 第三段是发版序号而非日期：锚定发版月最后一日 12:00 UTC，
        // 超出当月天数时按 DOS 2 秒精度单调递增，绝不跨月溢出到次年
        //（2026.12.31 -> 2026-12-31T12:00:00Z；2026.12.61 -> 2026-12-31T12:01:00Z）。
        const year = Number(calver[1]);
        const month = Number(calver[2]);
        const patch = Number(calver[3]);
        if (year >= 2000 && month >= 1 && month <= 12 && patch >= 0) {
            const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
            if (patch <= lastDay) {
                return new Date(Date.UTC(year, month - 1, Math.max(1, patch), 12, 0, 0));
            }
            const extraSeconds = (patch - lastDay) * 2;
            return new Date(Date.UTC(year, month - 1, lastDay, 12, 0, 0) + extraSeconds * 1000);
        }
    }
    try {
        const committedAtSeconds = Number.parseInt(
            require("node:child_process").execSync("git log -1 --format=%ct", {
                encoding: "utf8",
                stdio: ["ignore", "pipe", "ignore"],
            }).trim(),
            10,
        );
        if (Number.isFinite(committedAtSeconds) && committedAtSeconds > 0) {
            return new Date(committedAtSeconds * 1000);
        }
    } catch (_) {
        // git 不可用（导出树 / 无仓库）：回退到稳定的非纪元默认值
    }
    return new Date(Date.UTC(2026, 0, 1, 0, 0, 0));
}

// zip 的 DOS 时间字段：统一取 UTC 字段（跨时区/跨平台一致，与 Linux/UTC 权威构建及 SOURCE_DATE_EPOCH 同口径）
function dosDateTime(date) {
    const year = Math.max(1980, date.getUTCFullYear());
    const dosDate = ((year - 1980) & 0x7f) << 9
        | ((date.getUTCMonth() + 1) & 0x0f) << 5
        | (date.getUTCDate() & 0x1f);
    const dosTime = (date.getUTCHours() & 0x1f) << 11
        | (date.getUTCMinutes() & 0x3f) << 5
        | (Math.floor(date.getUTCSeconds() / 2) & 0x1f);
    return {dosDate, dosTime};
}

module.exports = {resolveReleaseZipMtime, dosDateTime};
