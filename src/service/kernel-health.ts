// 内核鉴权故障与健康预检服务（KernelHealth · S10）
import {parseExistingMap} from "../kernel/client";
import {isBlockId} from "../model/item";
import type {SearchEntry} from "../model/search";
import type {XiaolvCommonPluginContext} from "./plugin-context";

export function handleKernelAccessFailure(plugin: XiaolvCommonPluginContext, kind: "auth" | "permission"): void {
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

function sameStringSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
    if (a.size !== b.size) return false;
    for (const item of a) {
        if (!b.has(item)) return false;
    }
    return true;
}

export async function prefetchSourceHealth(plugin: XiaolvCommonPluginContext, entries: SearchEntry[]): Promise<void> {
    const now = Date.now();
    if (now - plugin.lastHealthPrefetch < 5_000) return;
    plugin.lastHealthPrefetch = now;
    const ids = new Set<string>();
    for (const e of entries.slice(0, 100)) {
        if (e.sourceBlockId && isBlockId(e.sourceBlockId)) ids.add(e.sourceBlockId);
        if (e.sourceDocId && isBlockId(e.sourceDocId)) ids.add(e.sourceDocId);
        if (e.itemType === "blockref" && e.targetBlockId && isBlockId(e.targetBlockId)) ids.add(e.targetBlockId);
    }
    if (ids.size === 0) return;
    try {
        const map = parseExistingMap(await plugin.kernelClient.request("checkBlocksExist", {ids: Array.from(ids)}));
        const nextMissing = new Set(Object.entries(map).filter(([, ok]) => !ok).map(([id]) => id));
        // 仅当缺失来源集合真正发生变化时才触发外部数据刷新与 UI 重绘，消除 5 秒静默同步风暴
        if (!sameStringSet(plugin.missingSources, nextMissing)) {
            plugin.missingSources = nextMissing;
            plugin.notifyExternalDataChange();
        }
    } catch {}
}
