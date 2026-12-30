// 设置与引导界面的上下文契约类型
import type {LibraryConfig, PluginState, SavedDiscoveryView} from "../model/storage";
import type {LibraryService} from "../service/library";
import type {AiAssistant} from "../service/ai";
import type {ProviderRegistry} from "../service/providers";
import type {ExportedItem, ConflictPolicy, ImportReceipt} from "../model/transfer";
import type {LvDoctorSnapshot} from "../libs/lv-en-wire";

export type TFn = (key: string, ...args: string[]) => string;

export interface SettingsUiContext {
    t: TFn;
    state: PluginState;
    getConfig(): LibraryConfig | null;
    library: LibraryService;
    ai: AiAssistant;
    registry: ProviderRegistry;
    notify(kind: "info" | "error", message: string): void;
    applyConfig(config: LibraryConfig): void;
    /** 3.9 加密本只读清单（配置期禁用加密本；3.8/取不到时返回空数组）。 */
    listEncryptedNotebooks?(): Promise<Array<{id: string; name: string}>>;
    persistSoon(): void;
    exportBundle(): Promise<string>;
    importBundleText(text: string, policy: ConflictPolicy): Promise<ImportReceipt>;
    importMarkdownItems(items: ReadonlyArray<ExportedItem>, policy: ConflictPolicy): Promise<ImportReceipt>;
    fetchAssetBytes(assetPath: string): Promise<Uint8Array | null>;
    aiErrorText(err: unknown): string;
    applyPinyinAdapter(): void;
    refreshSearch?(): void;
    openLibraryDoc?(): void;
    getSavedDiscoveryViews?(): readonly SavedDiscoveryView[];
    openSavedDiscoveryView?(view: SavedDiscoveryView): void;
    deleteSavedDiscoveryView?(id: string): void;
    /** 个人词库：绑定/新建/打开；具体写入由 lexiconBridge 负责。 */
    getLexiconDocId?: () => string;
    bindLexiconDoc?: (docId: string) => Promise<{ok: boolean; message?: string; docId?: string}>;
    bindCurrentLexiconDoc?: () => Promise<{ok: boolean; message?: string; docId?: string}>;
    createLexiconDoc?: () => Promise<{ok: boolean; message?: string; docId?: string}>;
    openLexiconDoc?: () => void;
    /** T-W4-08：采集全生态只读 Doctor 快照（版本/笔记本/AI 布尔事实/熔断状态，不含正文与 Key）。 */
    collectDoctorSnapshot?(): Promise<LvDoctorSnapshot>;
}

export interface SetupDialogOptions {
    onConfigured?: () => void;
    onDismiss?: () => void;
}
