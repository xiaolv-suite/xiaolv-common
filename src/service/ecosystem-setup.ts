// 全生态基础设施套件注册（EcosystemSetup · S10）
import {lvNotify, lvBackup, lvSnapshotVault, lvLaunchpad, lvOmnisearch, lvTicker} from "../libs/lv-notice-kit";
// EN-wire（EN-01/EN-03）：只读体检项与批量恢复前的强制快照。
// 注意：共享 Doctor / 迁移快照核心走动态分包（lv-en-wire.js），避免把整套体检与导出实现并入主包 index.js。
// T-P0-12 / W1-1257：容灾适配器改为按需分包加载（与 data-backup 同 chunk），
// 避免 21KB 适配器实现常驻主入口包；注册完成前 unloading 时不再回挂。
import type {XiaolvCommonPluginContext} from "./plugin-context";
import {maybePromptCompassConvergence} from "../compass-prompt";

export function setupEcosystemIntegrations(plugin: XiaolvCommonPluginContext): void {
    try {
        void import(/* webpackChunkName: "data-backup" */ "./vault-adapter")
            .then(({createXiaolvCommonVaultAdapter}) => {
                if (!plugin.unloading) {
                    plugin.vaultBackupCleaner = lvSnapshotVault.register(createXiaolvCommonVaultAdapter(plugin));
                }
            })
            .catch(() => undefined);
    } catch { /* 分包不可用不阻断 onload；卸载后不补注册 */ }
    try {
        plugin.noticeHubCleaner = lvNotify.registerPlugin("xiaolv-common");
    } catch {}

    try {
        plugin.backupCleaner = lvBackup.register(
            "xiaolv-common",
            async () => plugin.dumpData(),
            async (data: any) => {
                const {withPreMigrationSnapshot} = await import(/* webpackChunkName: "enwire-bootstrap" */ "../libs/lv-en-wire");
                return withPreMigrationSnapshot(
                    {host: lvSnapshotVault, pluginId: "xiaolv-common", reason: "全量备份恢复"},
                    () => plugin.restoreData(data),
                );
            }
        );
    } catch {}

    plugin.syncLaunchpadRegistry();

    try {
        // EN-wire（EN-01）：本仓只读体检项——库落点与目标数，纯计数，不含标题/正文，可安全导出。
        // 动态分包加载共享 EN-wire 底座；注册完成后所有 Doctor 面板统一从 __LV_DOCTOR_CHECKS__ 发现本探针。
        void import(/* webpackChunkName: "enwire-bootstrap" */ "../libs/lv-en-wire").then(({registerDoctorChecks}) => {
            registerDoctorChecks([{
                id: "common.library",
                title: "常用 · 内容库",
                run: () => {
                    try {
                        const cfg = plugin.config;
                        if (!cfg) {
                            return {id: "common.library", title: "常用 · 内容库", status: "warn", summary: "内容库未配置", details: ["首次使用需在设置里选择库落点"], safeForExport: true};
                        }
                        const mode = cfg.mode === "notebook" ? "笔记本" : "库文档";
                        const targets = cfg.mode === "notebook" ? (cfg.notebookIds?.length ?? 0) : (cfg.containerDocIds?.length ?? 0);
                        return {
                            id: "common.library",
                            title: "常用 · 内容库",
                            status: "ok",
                            summary: `内容库已配置（${mode}）`,
                            details: [`落点：${mode}`, `目标数：${targets}`],
                            safeForExport: true,
                        };
                    } catch {
                        return undefined;
                    }
                },
            }]);
        }).catch(() => undefined);
    } catch {}

    try {
        plugin.mobileEntryCleaner = lvLaunchpad.ensureUnifiedEntry(plugin);
    } catch {}

    try { maybePromptCompassConvergence(); } catch {}

    try {
        plugin.searchCleaner = lvOmnisearch.registerProvider("xiaolv-common", async (keyword: string) => {
            const hits = await plugin.searchSnippets(keyword);
            return hits.slice(0, 5).map((s: any) => ({
                id: s.id,
                source: "常用",
                category: "note",
                title: s.title,
                snippet: s.content.slice(0, 60),
                onClick: async () => {
                    lvLaunchpad.haptic(12);
                    if (plugin.host.isMobile()) {
                        let text = s.content;
                        if (plugin.library) {
                            const got = await plugin.library.getItem(s.id);
                            if (got.ok) {
                                const kdRes = await plugin.library.getStoredItemKramdown(got.data);
                                text = kdRes.ok && kdRes.data ? kdRes.data : (got.data.summary || s.content);
                            }
                        }
                        await plugin.host.writeClipboard(text);
                        plugin.notify("info", "已复制，去目标应用粘贴");
                    } else {
                        void plugin.insertSnippet(s.id);
                    }
                },
            }));
        });
    } catch {}

    try {
        plugin.dateCrossCleaner = lvTicker.onDateCross("xiaolv-common", () => {
            plugin.previewCacheService.clear();
        });
    } catch {}
}
