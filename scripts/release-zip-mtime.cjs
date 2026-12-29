// T-W3-03：发布 zip 的确定性归档时间戳。
// 优先级：SOURCE_DATE_EPOCH（秒）> CalVer 版本号 YYYY.M.D 当天 12:00 UTC > git HEAD 提交时间 > 固定兜底。
// 同一份源码在同一提交/版本上连续构建必须得到逐字节一致的 package.zip。
"use strict";

function resolveReleaseZipMtime(version) {
    const envEpoch = Number.parseInt(process.env.SOURCE_DATE_EPOCH || "", 10);
    if (Number.isFinite(envEpoch) && envEpoch > 0) {
        return new Date(envEpoch * 1000);
    }
    const calver = /^(\d{4})\.(\d{1,2})\.(\d{1,2})(?:$|[.-])/.exec(String(version || ""));
    if (calver) {
        // CalVer 第三段是发版序号而非日期：锚定发版月 30 日 12:00 UTC
        //（2026.12.61 -> 2026-12-30，避免溢出到 2027-01-30）。
        const year = Number(calver[1]);
        const month = Number(calver[2]);
        const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
        return new Date(Date.UTC(year, month - 1, Math.min(30, lastDay), 12, 0, 0));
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
    return new Date(2026, 0, 1, 0, 0, 0, 0);
}

// zip 的 DOS 时间字段（与 yazl 的 dateToDosDateTime 使用同一套本地时间取值）
function dosDateTime(date) {
    const year = Math.max(1980, date.getFullYear());
    const dosDate = ((year - 1980) & 0x7f) << 9
        | ((date.getMonth() + 1) & 0x0f) << 5
        | (date.getDate() & 0x1f);
    const dosTime = (date.getHours() & 0x1f) << 11
        | (date.getMinutes() & 0x3f) << 5
        | (Math.floor(date.getSeconds() / 2) & 0x1f);
    return {dosDate, dosTime};
}

module.exports = {resolveReleaseZipMtime, dosDateTime};
