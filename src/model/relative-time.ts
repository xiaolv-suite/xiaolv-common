// 相对时间格式化（独立轻量模块，主弹窗按需引用时不再连带整个 clipboard-cleaner）。
export function formatRelativeTime(timestamp: number | string | Date, baseNow?: Date): string {
    if (!timestamp) return "";
    let timeMs: number;

    if (timestamp instanceof Date) {
        timeMs = timestamp.getTime();
    } else {
        const num = Number(String(timestamp).trim());
        if (!Number.isFinite(num)) {
            const parsed = new Date(timestamp).getTime();
            if (!Number.isFinite(parsed)) return String(timestamp);
            timeMs = parsed;
        } else {
            // 若为 10 位秒级时间戳，转为毫秒
            timeMs = num < 10000000000 ? num * 1000 : num;
        }
    }

    const nowMs = (baseNow || new Date()).getTime();
    const diffSec = Math.floor((nowMs - timeMs) / 1000);

    if (diffSec < 0) {
        // 未来时间
        const absDiff = Math.abs(diffSec);
        if (absDiff < 60) return "片刻后";
        if (absDiff < 3600) return `${Math.floor(absDiff / 60)}分钟后`;
        if (absDiff < 86400) return `${Math.floor(absDiff / 3600)}小时后`;
        return `${Math.floor(absDiff / 86400)}天后`;
    }

    if (diffSec < 45) return "刚刚";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}分钟前`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}小时前`;
    if (diffSec < 172800) return "昨天";
    if (diffSec < 2592000) return `${Math.floor(diffSec / 86400)}天前`;
    if (diffSec < 31536000) return `${Math.floor(diffSec / 2592000)}个月前`;
    return `${Math.floor(diffSec / 31536000)}年前`;
}
