// 捕获对话框依赖构建器（CaptureDeps · S10）
import {getSelectionInfo} from "./commands";
import {findDuplicateByContent} from "../model/dedupe";

export function createCaptureDeps(plugin: any): any {
    return {
        t: plugin.i18nFn(),
        getSelectionText: () => getSelectionInfo(),
        currentDocId: () => plugin.host.currentDocId(),
        readClipboardText: async () => {
            if (!navigator.clipboard?.readText) throw new Error("clipboard unavailable");
            return navigator.clipboard.readText();
        },
        createItem: async (input: any, options: any) => {
            const result = await plugin.captureCoordinator.saveItem(input, undefined, options);
            if (!result.ok) return {ok: false, message: result.message};
            plugin.notify("info", plugin.i18nFn()("saved", result.data.item.title));
            plugin.notifyExternalDataChange();
            return {ok: true, message: result.data.item.title, itemId: result.data.item.id};
        },
        notify: (k: any, m: any) => plugin.notify(k, m),
        getBlockKramdown: async (blockId: string) => {
            const kd = await plugin.library.getItemKramdown({
                id: "xlc-proxy", blockId, libraryDocId: "", itemType: "blockref", title: "", alias: "",
                tags: [], category: "", summary: "", varCount: 0,
                source: {sourceDocId: "", sourceBlockId: blockId, sourceType: "block"},
                url: "", targetBlockId: blockId, createdAt: 0, updatedAt: 0, droppedFields: [],
            });
            return kd.ok ? kd.data : null;
        },
        exportDocContent: async (docId: string) => {
            const res = await plugin.library.exportDocContent(docId);
            return res ? {hPath: res.hPath, content: res.content} : null;
        },
        aiEnabled: () => Boolean(plugin.state?.ai?.enabled),
        aiTidy: async (content: string) => {
            const r = await plugin.ai.tidy(content);
            return r ? {ok: true, ...r} : {ok: false, message: "ai-error"};
        },
        aiDraft: async (desc: string) => {
            const r = await plugin.ai.draft(desc);
            return {ok: true, text: r};
        },
        findDuplicate: async (content: string, options?: any) => {
            const idx = await plugin.library.ensureIndex();
            return findDuplicateByContent(content, idx.entries, options);
        },
        getLibraryName: async () => {
            const cfg = plugin.config;
            if (!cfg) return null;
            if (cfg.mode === "notebook") {
                const first = cfg.notebookIds[0];
                if (!first) return null;
                const nbs = await plugin.library.listNotebooks();
                return nbs.ok ? nbs.data.find((nb: any) => nb.id === first)?.name ?? null : null;
            }
            const docId = cfg.containerDocIds[0];
            if (!docId) return null;
            return await plugin.library.getDocPath(docId);
        },
        isConfigured: () => Boolean(plugin.config),
        onNotConfigured: () => plugin.openSetup(),
        getExistingTags: () => Array.from(plugin.library.getIndex()?.tags ?? []),
        getExistingCategories: () => Array.from(plugin.library.getIndex()?.categories ?? []),
    };
}
