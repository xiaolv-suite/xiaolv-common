// 内核鉴权故障与健康预检服务（KernelHealth · S10）
import {isBlockId} from "../model/item";
import type {SearchEntry} from "../model/search";

export function handleKernelAccessFailure(plugin: any, kind: "auth" | "permission"): void {
    plugin.library?.invalidateIndex();
    plugin.previewCacheService.clear();
    plugin.missingSources.clear();
    plugin.lastHealthPrefetch = 0;
    const msg = plugin.i18nFn()(kind === "auth" ? "kernelAuthRequired" : "kernelPermissionDenied");
    plugin.searchDialog?.showKernelAccessIssue(kind, msg);
    const now = Date.now();
    if (now - plugin.accessFailureNoticeAt[kind] > 10_000) {
        plugin.accessFailureNoticeAt[kind] = now;
        plugin.notify("error", msg);
    }
}

export async function prefetchSourceHealth(plugin: any, entries: SearchEntry[]): Promise<void> {
    const now = Date.now();
    if (now - plugin.lastHealthPrefetch < 30_000) return;
    plugin.lastHealthPrefetch = now;
    const sourceBlockIds = Array.from(new Set(
        entries.map((e) => e.sourceBlockId).filter((id): id is string => Boolean(id) && isBlockId(id))
    ));
    if (sourceBlockIds.length === 0) return;
    try {
        const missing = await plugin.library.checkBlocksMissing(sourceBlockIds);
        plugin.missingSources = new Set(missing);
        if (missing.length > 0) plugin.searchDialog?.refreshMissingBadges();
    } catch {}
}
