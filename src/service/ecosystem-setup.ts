// 全生态基础设施套件注册（EcosystemSetup · S10）
import {lvNotify, lvBackup, lvSnapshotVault, lvLaunchpad, lvOmnisearch, lvTicker} from "../libs/lv-notice-kit";
import {createXiaolvCommonVaultAdapter} from "./vault-adapter";
import type {XiaolvCommonPluginContext} from "./plugin-context";

function loadDoctorFeedbackModule(): Promise<typeof import("../model/doctor-feedback")> {
    try {
        return import(/* webpackChunkName: "doctor-feedback" */ "../model/doctor-feedback");
    } catch (err) {
        return Promise.reject(err);
    }
}

export function setupEcosystemIntegrations(plugin: XiaolvCommonPluginContext): void {
    try {
        plugin.noticeHubCleaner = lvNotify.registerPlugin("xiaolv-common");
    } catch {}

    try {
        plugin.backupCleaner = lvBackup.register(
            "xiaolv-common",
            async () => plugin.dumpData(),
            async (data: any) => {
                const {withPreMigrationSnapshot} = await loadDoctorFeedbackModule();
                return withPreMigrationSnapshot(
                    {host: lvSnapshotVault, pluginId: "xiaolv-common", reason: "全量备份恢复"},
                    () => plugin.restoreData(data),
                );
            }
        );
    } catch {}

    try {
        plugin.vaultBackupCleaner = lvSnapshotVault.register(createXiaolvCommonVaultAdapter(plugin));
    } catch {}

    plugin.syncLaunchpadRegistry();

    // EN-wire（EN-01）：懒加载体检底座，避免把完整 lv-doctor 导出绑定进主包；未就绪时设置页 helper 内置白名单 fallback。
    void loadDoctorFeedbackModule().then(({registerDoctorChecks}) => {
        try {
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
        } catch { /* ignore */ }
    }).catch(() => undefined);

    try {
        plugin.mobileEntryCleaner = lvLaunchpad.ensureUnifiedEntry(plugin);
    } catch {}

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
