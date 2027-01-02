// 小驴常用插件入口（微内核架构 · S10 收敛至 < 400 行）
import {Plugin, fetchSyncPost, type IMenuItem} from "siyuan";
import "@/styles/index.scss";
import {PLUGIN_VERSION, STORAGE_KEYS} from "./constants";
import {createKernelClient, type IKernelClient, type SyncPost} from "./kernel/client";
import {CommonItem, isBlockId} from "./model/item"; import {toErrorMessage} from "./model/errors";
import {ConflictPolicy, ExportedItem, ImportReceipt} from "./model/transfer"; import {LibraryConfig, normalizeState, PluginState, replacePluginStateInPlace, type SavedDiscoveryView} from "./model/storage"; import {migrateLegacyLocalUiLayoutPrefs} from "./model/local-ui-prefs";
import {SearchContext} from "./model/search"; import {formatLocalDate} from "./model/date-utils";
import {getPinyinAdapter, setPinyinAdapter, createNoopPinyinAdapter} from "./model/pinyin"; import {createLvPinyinAdapter, ensurePinyinDict, pinyinReady} from "./model/pinyin-lv"; import {CapabilityDescriptor, ProviderDescriptor} from "./model/protocol"; import {CompositeDisposable} from "./model/disposer";
import {LibraryService} from "./service/library"; import {ActionExecutor, HostBridge, getSelectionText, parseDocPath} from "./service/commands";
import {AiAssistant, disposeCommonSharedAiRouterRuntime, type TemplateExpansionContext} from "./service/ai"; import {ProviderRegistry} from "./service/providers"; import {XiaolvCommonService} from "./service/service"; import {StorageManager} from "./service/storage-manager";
import type {LexiconBridge} from "./service/lexicon-bridge";
import {ClipboardMonitor} from "./service/clipboard-monitor"; import {PreviewCacheService} from "./service/preview-cache"; import {SearchCoordinator} from "./service/search-coordinator"; import {CaptureCoordinator} from "./service/capture-coordinator";
import {DiscoveryCoordinator} from "./service/discovery-coordinator"; import type {DiscoveryReceipt, DiscoveryService, DiscoverySessionView} from "./service/discovery";
import type {OmniSearchService} from "./service/omni-search"; import type {CommonSearchDialog} from "./ui/dialog"; import type {SearchScope} from "./ui/empty-state"; import type {DiscoveryDialogController} from "./ui/discovery-dialog";
import {CaptureDialog} from "./ui/capture"; import {safePerfMark, safePerfMeasure} from "./model/perf"; import {BridgeRegistry} from "./service/bridge-registry"; import type {DockView, DockViewDeps} from "./ui/dock-view";
import type {StarterPackMeta} from "./service/prompt-pack"; import {installLvNoticeRuntime, lvNotify, lvSnapshotVault} from "./libs/lv-notice-kit"; import {DiscoveryViewsHelper} from "./service/discovery-views";
import {installLvAiGateRuntime} from "./libs/lv-ai-gate";
import {closeQuickAccessPopover, searchContext as searchContextHelper, receiptText as receiptTextHelper, resetItemUsage as resetItemUsageHelper} from "./service/search-context"; import {EcosystemHandlers} from "./service/ecosystem-handlers";
import {setupPluginCommands} from "./service/commands-setup"; import {setupSecondaryMenuHandlers} from "./service/menu-handlers"; import {setupEcosystemIntegrations} from "./service/ecosystem-setup";
import {DockAndSlashService} from "./service/dock-and-slash"; import {createCaptureDeps} from "./service/capture-deps"; import {handleKernelAccessFailure, prefetchSourceHealth} from "./service/kernel-health";
import {setupScrimDismiss} from "./service/scrim-dismiss"; import {IdleWarmupManager} from "./service/idle-warmup";
import {InlineShortcodeExpander} from "./service/inline-expansion";
import type {SettingsUiContext} from "./ui/settings-dialog"; import {InsertMode} from "./model/actions"; import type {XiaolvCommonPluginContext} from "./service/plugin-context";
import {closeAllDesktopFloatWindows} from "./ui/desktop-float-registry";
import type {CommonSandboxState} from "./model/sandbox-mode";
type SandboxModelModule = typeof import("./model/sandbox-mode");
type SandboxDialogModule = typeof import("./ui/sandbox-dialog");
import {ICONS} from "./ui/icons";
import {clearCommonBridgeCallerProof, initCommonBridgeCallerProof} from "./service/bridge-caller-proof";
import {disposeWave4CanaryShim, initWave4CanaryShim} from "./libs/wave4-canary-shim";

declare let __webpack_public_path__: string;
declare const __webpack_require__: unknown;
declare const __non_webpack_require__: any;
declare const require: any;
declare const process: any;
const isNonWebpackNode = typeof __webpack_require__ === "undefined" && typeof process !== "undefined" && Boolean(process.versions?.node);
const nodeRequire = (mod: string): any => {
    try {
        if (typeof __non_webpack_require__ !== "undefined") return __non_webpack_require__(mod);
        if (typeof require === "function") return require(mod);
        return null;
    } catch { return null; }
};
type TFn = (key: string, ...args: string[]) => string;

const setPluginChunkPath = (name: string): void => { if (typeof __webpack_public_path__ !== "undefined") __webpack_public_path__ = `/plugins/${encodeURIComponent(name)}/`; };
export const hostSyncPost: SyncPost = async (url, data, ctx) => fetchSyncPost(url, data, undefined, undefined, ctx?.signal) as Promise<{ code?: number; msg?: string; data?: unknown }>;

interface LazyService<T extends object> {
    proxy: T;
    ensure: () => Promise<T>;
    peek: () => T | null;
}

/**
 * 懒加载服务代理：入口主包不静态携带 discovery / lexicon / omni 重型实现；
 * 首次访问方法时按需加载对应命名 chunk，加载后保持单例，卸载阶段对未加载装配的
 * skipUnloaded 方法直接返回安全空结果（避免卸载时反向拉取异步 chunk）。
 */
function createLazyService<T extends object>(
    loader: () => Promise<T>,
    skipUnloaded: Record<string, (...args: unknown[]) => unknown> = {},
): LazyService<T> {
    let instance: T | null = null;
    let loading: Promise<T> | null = null;
    const ensure = (): Promise<T> => {
        if (instance) return Promise.resolve(instance);
        if (!loading) {
            loading = loader().then((loaded) => {
                instance = loaded;
                return loaded;
            }).catch((error) => {
                loading = null;
                throw error;
            });
        }
        return loading;
    };
    const target: Record<PropertyKey, unknown> = {};
    const proxy = new Proxy(target, {
        get(obj, prop, receiver) {
            if (prop === "__xlcLazyEnsure") return ensure;
            if (prop === "then") return undefined;
            if (typeof prop === "symbol") return Reflect.get(obj, prop, receiver);
            if (Reflect.has(obj, prop)) return Reflect.get(obj, prop, receiver);
            if (instance) {
                const value = (instance as unknown as Record<string, unknown>)[prop];
                return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(instance) : value;
            }
            if (Object.prototype.hasOwnProperty.call(skipUnloaded, prop)) {
                return skipUnloaded[prop];
            }
            return (...args: unknown[]) => ensure().then((loaded) => {
                const value = (loaded as unknown as Record<string, unknown>)[prop];
                if (typeof value !== "function") return value;
                return (value as (...params: unknown[]) => unknown).apply(loaded, args);
            });
        },
        set(obj, prop, value, receiver) {
            return Reflect.set(obj, prop, value, receiver);
        },
        has(obj, prop) {
            return Reflect.has(obj, prop) || !!instance || prop !== "then";
        },
    }) as unknown as T;
    return {proxy, ensure, peek: () => instance};
}

export default class XiaolvCommonPlugin extends Plugin implements XiaolvCommonPluginContext {
    static readonly safePerfMark = safePerfMark;
    static readonly safePerfMeasure = safePerfMeasure;

    public kernelClient!: IKernelClient; public library!: LibraryService; public host!: HostBridge;
    public executor!: ActionExecutor; public registry!: ProviderRegistry; public ai!: AiAssistant;
    public lexiconBridge!: LexiconBridge;
    public service!: XiaolvCommonService; public discovery!: DiscoveryService; public omniSearch!: OmniSearchService;
    public capture: CaptureDialog | null = null; public state!: PluginState; public config!: LibraryConfig | null;
    public get libraryConfig(): LibraryConfig | null { return this.config; } public set libraryConfig(cfg: LibraryConfig | null) { this.config = cfg; }
    public searchDialog: CommonSearchDialog | null = null; public storageManager!: StorageManager;
    public clipboardMonitor!: ClipboardMonitor; public bridgeRegistry!: BridgeRegistry;
    public readonly previewCacheService = new PreviewCacheService();
    public get previewCache(): PreviewCacheService { return this.previewCacheService; }
    public searchCoordinator!: SearchCoordinator; public captureCoordinator!: CaptureCoordinator;
    public discoveryCoordinator!: DiscoveryCoordinator;
    public disposer: CompositeDisposable = new CompositeDisposable();
    public get disposerTree(): CompositeDisposable { return this.disposer; }
    public topBarElement: HTMLElement | null = null; public sidecarReady = false; public unloading = false;
    public protyleSlash: any[] = []; public missingSources = new Set<string>();
    public readonly protocolCommands: Record<string, (payload?: unknown) => Promise<unknown>> = {};
    public discoveryDialog: DiscoveryDialogController | null = null; public dockView: DockView | null = null;
    /** T-P1-09 30 秒可逆体验沙盒：仅内存状态，不写入 state/storage/内容库/思源块。 */
    public commonSandboxState: CommonSandboxState = {active: false} as CommonSandboxState;
    private sandboxModel: SandboxModelModule | null = null;
    private sandboxDialog: SandboxDialogModule | null = null;
    public quickAccessPopoverDismiss: (() => void) | null = null;

    public discoveryViews = new DiscoveryViewsHelper(this);
    public ecosystemHandlers = new EcosystemHandlers(this);
    public dockAndSlash = new DockAndSlashService(this);
    public idleWarmup = new IdleWarmupManager(this);

    private clipboardTrackingTimer: ReturnType<typeof setTimeout> | null = null;
    private clipboardReadDeniedNotified = false;
    private lexiconLazy?: LazyService<LexiconBridge>;
    private omniLazy?: LazyService<OmniSearchService>;
    private discoveryDialogLoading = false;
    private menuHandler: ((e: any) => void) | null = null;
    public linkMenuHandler: any = null; public imageMenuHandler: any = null; public docTreeMenuHandler: any = null;
    public blockIconMenuHandler: any = null; public editorTitleMenuHandler: any = null; public switchProtyleHandler: any = null;
    public wsMainHandler: any = null; public wsSyncTimer: ReturnType<typeof setTimeout> | null = null;
    public cachedWatchedIds: Set<string> | null = null; public cachedLibDocIds: Set<string> | null = null;
    public lastHealthPrefetch = 0; public providerFailureSeen = new Set<string>();
    public accessFailureNoticeAt: Record<"auth" | "permission", number> = {auth: 0, permission: 0};
    private scrimClickCleaner?: (() => void); private secondaryMenuCleaner?: (() => void);
    public noticeHubCleaner?: (() => void); public backupCleaner?: (() => void); public vaultBackupCleaner?: (() => void); public launchpadCleaner?: (() => void);
    public mobileEntryCleaner?: (() => void); public searchCleaner?: (() => void); public dateCrossCleaner?: (() => void);
    private syncHotRefreshCleanup: (() => void) | null = null;
    private syncHotRefreshInFlight = false;
    private syncHotRefreshQueued = false;

    async onload(): Promise<void> {
        safePerfMark("xiaolv-common-onload-start");
        initCommonBridgeCallerProof(this);
        this.unloading = false;
        if (this.disposer.isDisposed()) this.disposer = new CompositeDisposable();
        // KIT-10：gate/ui-prefs/notice 显式 owner 安装；router 保持懒分包，在动态加载后登记 owner
        this.disposer.add(installLvAiGateRuntime("xiaolv-common"));
        // W5-B2 路径 C：ui-prefs 下沉异步分包，失败仅降级不阻塞 onload；加载完成后按 owner 登记释放。
        // 无 DOM head（部分单测 harness）时跳过动态 chunk 注入，避免测试环境假 DOM 抛错。
        if (typeof document !== "undefined" && document.head && typeof document.head.appendChild === "function") {
            try {
                void import(/* webpackChunkName: "lv-ui-prefs" */ "./libs/lv-ui-prefs").then(({installLvUiPrefsRuntime}) => {
                    if (this.unloading || this.disposer.isDisposed()) return;
                    this.disposer.add(installLvUiPrefsRuntime("xiaolv-common"));
                }).catch(() => undefined);
            } catch { /* 轻壳降级：分包不可用不阻断 onload */ }
        }
        this.disposer.add(installLvNoticeRuntime("xiaolv-common"));
        this.disposer.add(() => disposeCommonSharedAiRouterRuntime());
        setPluginChunkPath(this.name);
        // 启动接入不阻塞 onload：有 runtime 共享、缺失/异常静默降级。
        void initWave4CanaryShim({
            pluginId: this.name || "xiaolv-common",
            pluginVersion: PLUGIN_VERSION,
            kitVersion: PLUGIN_VERSION,
        }).catch(() => undefined);
        this.disposer.add(() => disposeWave4CanaryShim());
        this.addIcons(ICONS);
        // T-P1-10：启动后按需加载足迹聚合分包，把今日全生态 LifeLog 汇总进唯一折叠原生 Callout（不增加主包体积）。
        if (typeof document !== "undefined" && document.head && typeof document.head.appendChild === "function") {
            try {
                void import(/* webpackChunkName: "diary-footprint" */ "./service/diary-footprint-service").then((m) => m.aggregateTodayDiaryFootprint()).catch(() => undefined);
            } catch { /* 分包不可用不阻断 onload */ }
        }

        this.config = null;
        this.state = normalizeState(null);
        try {
            this.bootServices();
        } catch (err) {
            this.notify("error", this.i18nFn()("startupFailed", toErrorMessage(err)));
            return;
        }
        this.registerEntries();
        this.registerCommands();

        let lastSensitiveToastAt = 0;
        this.clipboardMonitor = new ClipboardMonitor({
            isEnabled: () => Boolean(this.state.clipboardHistoryEnabled),
            getHistory: () => this.state.clipboardHistory || [],
            setHistory: (history) => { this.state.clipboardHistory = history; },
            getLimit: () => this.state.clipboardHistoryLimit ?? 30,
            persistSoon: () => this.storageManager?.persistStateSoon(this.state),
            shouldReadOnFocus: () => this.state.clipboardAutoReadOnFocus !== false,
            onSensitiveBlocked: (_reason, label) => {
                const now = Date.now();
                if (now - lastSensitiveToastAt < 8000) return;
                lastSensitiveToastAt = now;
                this.notify("info", this.i18nFn()("clipboardSensitiveBlocked", label));
            },
            onReadError: () => {
                if (this.clipboardReadDeniedNotified) return;
                this.clipboardReadDeniedNotified = true;
                this.notify("info", "系统未允许读取剪贴板。可在浏览器/系统设置中允许后，用「读取剪贴板」手动重试。");
            },
        });
        this.disposer.add(this.clipboardMonitor);

        const inlineExpander = new InlineShortcodeExpander({
            isEnabled: () => Boolean(this.state?.search?.inlineShortcodeExpand),
            getDictionary: () => (this.library?.getIndex()?.entries ?? [])
                .filter((e) => Boolean(e.shortcode))
                .map((e) => ({
                    trigger: e.shortcode!,
                    item: {id: e.id, title: e.title, content: e.instantText, varCount: e.varCount},
                })),
            onTriggerExpand: (match, controls) => this.quickInsertById(match.item.id, controls),
        });
        inlineExpander.start();
        this.disposer.add(inlineExpander);

        const CLIPBOARD_TRACKING_DELAY_MS = 5000;
        this.clipboardTrackingTimer = setTimeout(() => {
            this.clipboardTrackingTimer = null;
            if (this.unloading) return;
            this.setupClipboardTracking();
        }, CLIPBOARD_TRACKING_DELAY_MS);

        const cleaner = setupScrimDismiss(this);
        if (cleaner) { this.scrimClickCleaner = cleaner; this.disposer.add(cleaner); }

        this.storageManager = new StorageManager({
            backend: { loadData: (k) => this.loadData(k), saveData: (k, d) => this.saveData(k, d), dataCache: this.data as any },
            writable: false, onNotify: (k, m) => this.notify(k, m),
            optimistic: true, onDiskConflict: () => { this.handleDiskConflict(); },
        });

        const [configRes, stateRes] = await Promise.all([this.storageManager.loadConfig(), this.storageManager.loadState()]);
        // 瞬态读取失败/超时（readFailed）只给轻提示且不锁配置保存；仅真 futureVersion/corrupt 才提示只读保护。
        if (!configRes.ok || !stateRes.ok) this.notify("error", this.i18nFn()("sidecarLoadFailed"));
        if (configRes.futureVersion || configRes.corrupt) this.notify("error", this.i18nFn()("sidecarReadOnly"));
        this.config = configRes.config;
        if (stateRes.futureVersion) {
            this.notify("error", this.i18nFn()("libInvalid")); replacePluginStateInPlace(this.state, normalizeState(null));
        } else {
            replacePluginStateInPlace(this.state, stateRes.state);
            migrateLegacyLocalUiLayoutPrefs(this.state.search);
            if (!this.unloading && stateRes.writable) this.storageManager.setStateWritable(true);
        }
        if (this.config) this.library.setConfig(this.config);
        this.registry.restore(this.state.providers);
        this.ai.updateSettings(this.state.ai);
        this.applyPinyinAdapter();
        this.sidecarReady = true;
        this.registerSyncHotRefresh();

        safePerfMark("xiaolv-common-onload-end");
        safePerfMeasure("xiaolv-common-onload", "xiaolv-common-onload-start", "xiaolv-common-onload-end");
    }

    private bootServices(): void {
        const kernel = createKernelClient({ syncPost: hostSyncPost, onAuthFailure: () => handleKernelAccessFailure(this, "auth"), onPermissionFailure: () => handleKernelAccessFailure(this, "permission") });
        this.kernelClient = kernel;
        this.applyPinyinAdapter();
        this.library = new LibraryService(kernel, {
            probeAsset: async (p) => (await this.fetchAssetBytes(p)) !== null,
            onItemsChanged: (ids) => this.invalidatePreviewCache(ids),
            getDocSectionOptions: () => ({
                enabled: this.state?.search?.docSectionEnabled !== false,
                headingLevel: this.state?.search?.docSectionHeadingLevel === 3 ? 3 : 2,
                tagProjectionEnabled: this.state?.search?.tagProjectionEnabled !== false,
            }),
        });
        if (this.config) this.library.setConfig(this.config);
        const discoveryLazy = createLazyService<DiscoveryService>(async () => {
            const {DiscoveryService} = await import("./service/discovery");
            return new DiscoveryService(kernel, this.library);
        }, {
            shutdown: () => Promise.resolve({compensatedItemIds: [], unresolved: []}),
        });
        this.discovery = discoveryLazy.proxy;
        this.discoveryCoordinator = new DiscoveryCoordinator({ discovery: this.discovery, library: this.library, notify: (k, m) => this.notify(k, m) });
        this.disposer.add(this.discoveryCoordinator);
        this.host = new HostBridge(this.app, this);
        const lexiconLazy = createLazyService<LexiconBridge>(async () => {
            const {LexiconBridge} = await import("./service/lexicon-bridge");
            return new LexiconBridge({
                kernel,
                library: this.library,
                getDocId: () => this.state?.lexiconDocId,
                setDocId: (docId) => {
                    if (docId) this.state.lexiconDocId = docId;
                    else delete this.state.lexiconDocId;
                },
                getUsage: (id) => this.state?.usage?.[id]?.count ?? 0,
                getActiveDocId: () => this.host.currentDocId() ?? undefined,
                getBaseline: () => this.state?.lexiconExportBaseline,
                setBaseline: (baseline) => { this.state.lexiconExportBaseline = baseline; },
                openDoc: (docId, blockId) => this.host.openDoc(docId, blockId),
                persist: () => this.persistSoon(),
                notify: (kind, message) => this.notify(kind, message),
            });
        });
        this.lexiconLazy = lexiconLazy;
        this.lexiconBridge = lexiconLazy.proxy;
        this.captureCoordinator = new CaptureCoordinator({ library: this.library, host: this.host, notify: (k, m) => this.notify(k, m), onItemCreated: (item) => { this.service?.touchRecent(item.id); this.recordUsage(item.id); }, getOrCreateDialog: () => this.getCapture() });
        this.disposer.add(this.captureCoordinator);
        const omniLazy = createLazyService<OmniSearchService>(async () => {
            const {OmniSearchService} = await import("./service/omni-search");
            return new OmniSearchService(kernel, () => this.host.currentDocInfo());
        });
        this.omniLazy = omniLazy;
        this.omniSearch = omniLazy.proxy;
        this.searchCoordinator = new SearchCoordinator({ library: this.library, omniSearch: this.omniSearch, previewCache: this.previewCacheService, getSearchContext: () => this.searchContext(), prefetchSourceHealth: (entries) => prefetchSourceHealth(this, entries), onFirstIndexLoaded: () => { void this.updateProtyleSlash(); } });
        this.executor = new ActionExecutor(this.library, this.host, this.notify, (item) => {
            this.service.touchRecent(item.id);
            this.recordUsage(item.id);
            this.notifyExternalDataChange();
        }, {
            enabled: () => this.state.search.placeholders,
            now: () => new Date(),
            currentDoc: async () => {
                const id = this.host.currentDocId();
                return id ? parseDocPath(await this.library.getDocPath(id)) : null;
            },
            clipboard: async () => {
                try {
                    if (navigator.clipboard && window.isSecureContext) return await navigator.clipboard.readText();
                } catch {}
                return "";
            },
            selection: () => getSelectionText(),
        }, () => this.state.ai);
        this.registry = new ProviderRegistry();
        this.ai = new AiAssistant({ request: (ep, p, opts) => kernel.request(ep, p ?? {}, opts) }, this.state?.ai);
        this.service = new XiaolvCommonService({ library: this.library, executor: this.executor, registry: this.registry, ai: this.ai, state: this.state, onStateChange: () => this.persistSoon(), onLibraryChange: () => this.notifyExternalDataChange() });
        this.bridgeRegistry = new BridgeRegistry({ service: this.service, host: this.host, version: PLUGIN_VERSION, library: this.library, discovery: this.discovery, addAgentCapability: (cap) => this.addAgentCapability(cap), openSearch: (target, query) => this.openSearch(target, query), saveSelection: async () => { await this.captureCoordinator.saveSelection(); }, discoverCurrentDocument: async () => this.discoverCurrentDocument(), discoverCurrentNotebook: async () => this.discoverCurrentNotebook(), notifyExternalDataChange: () => this.notifyExternalDataChange(), invalidatePreviewCache: (itemIds) => this.invalidatePreviewCache(itemIds) });
        this.bridgeRegistry.mount();
        this.disposer.add(this.bridgeRegistry);
        Object.assign(this.protocolCommands, this.bridgeRegistry.getCommands());
        setupEcosystemIntegrations(this);
    }

    private getCapture(): CaptureDialog {
        if (!this.capture) {
            this.capture = new CaptureDialog(createCaptureDeps(this));
        }
        return this.capture;
    }
    private settingsHelperInstance: any = null;
    private async ensureLexiconBridge(): Promise<LexiconBridge> {
        if (!this.lexiconLazy) return this.lexiconBridge;
        const instance = await this.lexiconLazy.ensure();
        if (this.lexiconBridge !== instance) this.lexiconBridge = instance;
        return instance;
    }
    private async ensureOmniSearch(): Promise<OmniSearchService> {
        if (!this.omniLazy) return this.omniSearch;
        const instance = await this.omniLazy.ensure();
        if (this.omniSearch !== instance) this.omniSearch = instance;
        return instance;
    }
    private warmSearchDependencies(): Promise<[LexiconBridge, OmniSearchService]> {
        return Promise.all([this.ensureLexiconBridge(), this.ensureOmniSearch()]);
    }
    private async getSettingsHelper(): Promise<any> {
        if (this.settingsHelperInstance) return this.settingsHelperInstance;
        await this.ensureLexiconBridge().catch(() => undefined);
        if (isNonWebpackNode) { try { const mod = nodeRequire("./service/settings-helper"); if (mod?.SettingsHelper) { this.settingsHelperInstance = new mod.SettingsHelper(this); return this.settingsHelperInstance; } } catch {} }
        const {SettingsHelper} = await import(/* webpackChunkName: "settings-dialog" */ "./service/settings-helper");
        this.settingsHelperInstance ??= new SettingsHelper(this);
        return this.settingsHelperInstance;
    }
    private async getDataBackup(): Promise<any> {
        if (isNonWebpackNode) { try { const mod = nodeRequire("./service/data-backup"); if (mod?.DataBackupService) return new mod.DataBackupService(this); } catch {} }
        return new (await import(/* webpackChunkName: "data-backup" */ "./service/data-backup")).DataBackupService(this);
    }

    private searchModalOpening = false;
    public openSearch(insertTarget?: {docId: string; hPath: string}, initialQuery?: string, surroundText?: string, defaultAction?: "insert" | "copy" | "openSource", initialScope?: SearchScope, options?: any): void {
        if (this.searchModalOpening) return;
        if (isNonWebpackNode) { try { const mod = nodeRequire("./service/search-modal"); if (mod?.openSearchModal) return mod.openSearchModal(this, insertTarget, initialQuery, surroundText, defaultAction, initialScope, options); } catch {} }
        this.searchModalOpening = true;
        void Promise.all([
            this.warmSearchDependencies(),
            import(/* webpackChunkName: "search-modal" */ "./service/search-modal"),
        ]).then((results) => {
            const {openSearchModal} = results[1];
            this.searchModalOpening = false;
            if (!this.unloading) openSearchModal(this, insertTarget, initialQuery, surroundText, defaultAction, initialScope, options);
        }).catch((e) => { this.searchModalOpening = false; this.notify("error", toErrorMessage(e)); });
    }
    public async openQuickAccessPopover(e?: MouseEvent): Promise<void> {
        if (isNonWebpackNode) { try { const mod = nodeRequire("./service/search-modal"); if (mod?.openQuickAccessPopover) return mod.openQuickAccessPopover(this, e); } catch {} }
        const results = await Promise.all([
            this.warmSearchDependencies(),
            import(/* webpackChunkName: "search-modal" */ "./service/search-modal"),
        ]);
        const {openQuickAccessPopover} = results[1];
        if (!this.unloading) await openQuickAccessPopover(this, e);
    }
    public openSetup(): void { void this.getSettingsHelper().then((h) => h.openSetup()); } public openSetting(): void { this.openSettings(); } public openSettings(): void { void this.getSettingsHelper().then((h) => h.openSettings()); }
    // tags: tagsEl.value.split(/[,，、;；\s]+/)
    public async openEditDialog(item: CommonItem): Promise<void> { return (await this.getSettingsHelper()).openEditDialog(item); } public async exportBundle(): Promise<string> { return (await this.getDataBackup()).exportBundle(); }
    public settingsContext(): SettingsUiContext {
        const mod = isNonWebpackNode ? nodeRequire("./service/settings-helper") : null;
        return mod?.SettingsHelper ? new mod.SettingsHelper(this).settingsContext() : ({} as any);
    }
    public async fetchAssetBytes(path: string): Promise<Uint8Array | null> { return (await this.getSettingsHelper()).fetchAssetBytes(path); } public applyConfig(config: LibraryConfig): void { void this.getSettingsHelper().then((h) => h.applyConfig(config)); }
    public async importBundleText(t: string, p: ConflictPolicy): Promise<ImportReceipt> { return (await this.getDataBackup()).importBundleText(t, p); } public async importMarkdownItems(items: ReadonlyArray<ExportedItem>, p: ConflictPolicy): Promise<ImportReceipt> { return (await this.getDataBackup()).importMarkdownItems(items, p); }
    public async importStarterPackDirect(md: string): Promise<{ok: boolean; count: number; message?: string; createdIds?: string[]}> { return (await this.getDataBackup()).importStarterPackDirect(md); } public async undoImportBatch(ids: string[]): Promise<{ok: boolean; removed: number; failed: number}> { return (await this.getDataBackup()).undoImportBatch(ids); } public async createStarterPackDedicatedDoc(pack: StarterPackMeta): Promise<{ok: boolean; count: number; docId?: string; hPath?: string; message?: string}> { return (await this.getDataBackup()).createStarterPackDedicatedDoc(pack); }
    public async dumpData(): Promise<Record<string, unknown>> { return (await this.getDataBackup()).dumpData(); } public async restoreData(d: Record<string, unknown>): Promise<boolean> { return (await this.getDataBackup()).restoreData(d); }
    public openDiscoveryForCurrentDocument(scope: "document" | "notebook" = "document"): void { this.discoveryViews.openDiscoveryForCurrentDocument(scope); } public openDiscoveryForTreeRoot(target: {docId: string; path: string}): void { this.discoveryViews.openDiscoveryForTreeRoot(target); }
    public async discoverCurrentDocument(): Promise<DiscoveryReceipt<DiscoverySessionView>> { return this.discoveryViews.discoverCurrentDocument(); } public async discoverCurrentNotebook(): Promise<DiscoveryReceipt<DiscoverySessionView>> { return this.discoveryViews.discoverCurrentNotebook(); }
    public saveDiscoveryView(view: Omit<SavedDiscoveryView, "id">): boolean { return this.discoveryViews.saveDiscoveryView(view); } public openSavedDiscoveryView(view: SavedDiscoveryView): void { this.discoveryViews.openSavedDiscoveryView(view); } public deleteSavedDiscoveryView(id: string): void { this.discoveryViews.deleteSavedDiscoveryView(id); }
    public resetItemUsage(itemId: string): boolean { return resetItemUsageHelper(this, itemId); } public searchContext(): SearchContext { return searchContextHelper(this); }
    public receiptText(code: string, title: string, pending: string[] = []): string { return receiptTextHelper(this, code, title, pending); } public async mountDockView(element: HTMLElement): Promise<DockView | null> { return this.dockAndSlash.mountDockView(element); }
    public buildDockDeps(): DockViewDeps { return this.dockAndSlash.buildDockDeps(); } public async quickInsertById(itemId: string, controls?: import("./service/inline-expansion").InlineExpansionControls): Promise<boolean> { return this.dockAndSlash.quickInsertById(itemId, controls); }
    public async runDockItemAction(itemId: string, mode: InsertMode, fills?: Record<string, string>): Promise<{ok: boolean; message: string}> { return this.dockAndSlash.runDockItemAction(itemId, mode, fills); }
    public updateProtyleToolbar(toolbar: Array<string | IMenuItem>): Array<string | IMenuItem> { return this.dockAndSlash?.updateProtyleToolbar(toolbar) ?? toolbar; } public async updateProtyleSlash(allowBuild: boolean = false): Promise<void> { return this.dockAndSlash?.updateProtyleSlash(allowBuild); }
    public syncLaunchpadRegistry(): void { this.dockAndSlash.syncLaunchpadRegistry(); } public openCommonPanel(): void { this.openSearch(); }
    public openCommonSandbox(): void {
        void (async () => {
            const [model, dialog] = await Promise.all([
                import(/* webpackChunkName: "sandbox-dialog" */ "./model/sandbox-mode"),
                import(/* webpackChunkName: "sandbox-dialog" */ "./ui/sandbox-dialog"),
            ]);
            if (this.unloading) return;
            this.sandboxModel = model;
            this.sandboxDialog = dialog;
            this.commonSandboxState = model.enterCommonSandbox(this.commonSandboxState);
            dialog.openCommonSandboxDialog({
                t: this.i18nFn(),
                getState: () => this.commonSandboxState,
                setState: (next) => { this.commonSandboxState = next; },
                clearState: () => this.clearCommonSandbox(),
                onStateChange: () => { this.dockView?.syncSandboxState?.(); },
            });
            this.dockView?.syncSandboxState?.();
        })().catch((err) => {
            this.notify("error", this.i18nFn()("dynamicLoadFailed") + ": " + toErrorMessage(err));
        });
    }
    /** 顶栏/弹窗一键彻底清空：只清内存沙盒状态并关闭弹窗，不触碰真实库与本地存储。 */
    public clearCommonSandbox(): void {
        this.commonSandboxState = this.sandboxModel ? this.sandboxModel.clearCommonSandbox() : ({active: false} as CommonSandboxState);
        this.sandboxDialog?.closeCommonSandboxDialog();
        this.dockView?.syncSandboxState?.();
        this.notify("info", this.i18nFn()("sandboxCleared"));
    }
    public async handleQuickAction(action: string): Promise<void> { return this.ecosystemHandlers.handleQuickAction(action); } public async getTopSnippet(): Promise<{ id: string; title: string; content: string } | null> { return this.ecosystemHandlers.getTopSnippet(); }
    public async generateVariantsForItem(itemId: string): Promise<CommonItem[]> { return this.ecosystemHandlers.generateVariantsForItem(itemId); } public async smartExpandTemplate(text: string, ctx?: TemplateExpansionContext): Promise<string> { return this.ecosystemHandlers.smartExpandTemplate(text, ctx); }
    public async searchSnippets(keyword: string): Promise<Array<{ id: string; title: string; content: string }>> { return this.ecosystemHandlers.searchSnippets(keyword); } public async insertSnippet(itemId: string): Promise<boolean> { return this.ecosystemHandlers.insertSnippet(itemId); }
    public getCapabilities(): CapabilityDescriptor[] { return this.ecosystemHandlers.getCapabilities(); } public registerProvider(desc: ProviderDescriptor, runtime?: any): void { this.ecosystemHandlers.registerProvider(desc, runtime); } public unregisterProvider(pluginId: string): void { this.ecosystemHandlers.unregisterProvider(pluginId); }
    public handleGlobalQuickMini(): void { this.openSearch(undefined, undefined, undefined, "copy", undefined, { miniMode: true, isGlobalInvocation: true, autoMinimizeOnDone: true }); } public returnToBackground(): void { if (this.host) this.host.minimizeToBackground(); }
    // getCategoryEntryIds: async (path: string) =>
    public async getCategoryEntryIds(path: string): Promise<string[]> {
        return (this.library?.getIndex()?.entries || []).filter((e) => e.category === path || e.category.startsWith(path + "/")).map((e) => e.id);
    }

    public showDiscoveryDialog(docId: string, scope: "document" | "notebook" | "tree", sourcePath?: string, initialTreeRootId?: string, preset?: any): void {
        if (this.discoveryDialog) {
            const closingDialog = this.discoveryDialog;
            closingDialog.close(false, () => {
                if (this.discoveryDialog !== closingDialog || this.unloading) return;
                this.discoveryDialog = null;
                this.showDiscoveryDialog(docId, scope, sourcePath, initialTreeRootId, preset);
            });
            return;
        }
        const openWithService = (service: DiscoveryService) => {
            const openDialog = (openFn: any) => {
                this.discoveryDialog = openFn({
                    t: this.i18nFn(), service, notify: (k: any, m: any) => this.notify(k, m),
                    listNotebooks: async () => { const r = await this.library.listNotebooks(); if (!r.ok) throw new Error(r.message); return r.data; },
                    searchDocs: async (k: string) => { const r = await this.library.searchDocs(k); if (!r.ok) throw new Error(r.message); return r.data; },
                    onAdded: () => this.notifyExternalDataChange(),
                    savedViews: this.state.search.savedDiscoveryViews ?? [], onSaveView: (v: any) => this.saveDiscoveryView(v),
                }, { docId, sourcePath, scope, initialTreeRootId, title: scope === "tree" ? this.i18nFn()("discoveryTitleTree") : undefined, ...preset });
            };
            if (typeof __webpack_require__ === "undefined") {
                try { const m = require("./ui/discovery-dialog"); if (m?.openDiscoveryDialog) return openDialog(m.openDiscoveryDialog); } catch {}
            }
            void import(/* webpackChunkName: "discovery-dialog" */ "./ui/discovery-dialog").then(({openDiscoveryDialog}) => {
                if (!this.unloading) openDialog(openDiscoveryDialog);
            }).catch((err) => this.notify("error", this.discoveryLoadFailedMessage(err)));
        };
        const lazy = this.discovery as unknown as {__xlcLazyEnsure?: () => Promise<DiscoveryService>} | undefined;
        if (lazy && typeof lazy.__xlcLazyEnsure === "function") {
            if (this.discoveryDialogLoading) return;
            this.discoveryDialogLoading = true;
            void lazy.__xlcLazyEnsure().then((service) => {
                if (!this.unloading && !this.discoveryDialog) openWithService(service);
            }).catch((err) => {
                if (!this.unloading) this.notify("error", this.discoveryLoadFailedMessage(err));
            }).finally(() => { this.discoveryDialogLoading = false; });
            return;
        }
        openWithService(this.discovery);
    }

    private discoveryLoadFailedMessage(err: unknown): string {
        return (this.i18nFn()("dynamicLoadFailed") || "加载发现模块失败") + ": " + toErrorMessage(err);
    }

    public i18nFn(): TFn {
        return (key: string, ...args: string[]) => {
            let text: string = (this.i18n as Record<string, string>)[key] ?? key;
            args.forEach((arg) => { text = text.replace(`%s`, arg); });
            return text;
        };
    }

    public notify = (kind: "info" | "error", message: string): void => {
        if (kind === "error") lvNotify.card({ source: "小驴常用", title: "小驴常用提示", message, level: "error", duration: 6000 });
        else lvNotify.capsule({ source: "小驴常用", message, duration: 2500 });
    };

    public scheduleVaultBackup(): void {
        if (this.unloading || !this.sidecarReady) return;
        try { lvSnapshotVault.scheduleAutoBackup("xiaolv-common"); } catch {}
    }

    public notifyExternalDataChange(): void {
        this.cachedWatchedIds = null; this.cachedLibDocIds = null;
        this.searchDialog?.refreshAfterExternalChange();
        void this.dockView?.refresh(); void this.updateProtyleSlash(true);
        this.syncLaunchpadRegistry();
        this.scheduleVaultBackup();
    }

    public persistSoon(): void {
        if (!this.storageManager || !this.sidecarReady) return;
        this.storageManager.persistStateSoon(this.state);
        this.scheduleVaultBackup();
    }

    public async persistSidecar(key: string, value: unknown, notifyFailure = true): Promise<boolean> {
        if (key === STORAGE_KEYS.state && (!this.storageManager || !this.storageManager.isStateWritable())) {
            if (notifyFailure) this.notify("error", this.i18nFn()("sidecarReadOnly"));
            return false;
        }
        if (key === STORAGE_KEYS.state) {
            const ok = await (this.storageManager?.saveStateNow(value as PluginState, notifyFailure) ?? Promise.resolve(false));
            if (ok) this.scheduleVaultBackup();
            return ok;
        }
        if (key === STORAGE_KEYS.config) {
            const ok = await (this.storageManager?.saveConfig(value as LibraryConfig, notifyFailure) ?? Promise.resolve(false));
            if (ok) this.scheduleVaultBackup();
            return ok;
        }
        return false;
    }

    public invalidatePreviewCache(itemIds?: readonly string[]): void { this.cachedWatchedIds = null; this.cachedLibDocIds = null; this.searchCoordinator?.invalidatePreview(itemIds); }

    public recordUsage(itemId: string): void {
        if (!this.state.insert.recordUsage) return;
        const current = this.state.usage[itemId];
        this.state.usage[itemId] = { count: Math.min((current?.count ?? 0) + 1, 1_000_000), lastAt: Date.now() };
        const today = formatLocalDate();
        (this.state.dailyUsage ??= {})[today] = Math.min((this.state.dailyUsage[today] ?? 0) + 1, 1_000_000);
        this.persistSoon();
    }

    public recordClipboard(text: string): void { this.clipboardMonitor?.recordClipboard(text); }
    private setupClipboardTracking(): void {
        if (this.unloading) return;
        this.clipboardMonitor?.start(0);
    }

    private pinyinApplySeq = 0;

    public applyPinyinAdapter(): void {
        if (!this.state?.search?.pinyin) {
            this.pinyinApplySeq++;
            const hadInitials = getPinyinAdapter().capabilities.initials;
            setPinyinAdapter(createNoopPinyinAdapter());
            if (hadInitials) { this.library?.invalidateIndex(); this.searchDialog?.refreshAfterExternalChange(); }
            return;
        }
        const seq = ++this.pinyinApplySeq;
        const apply = (): void => {
            if (this.unloading || seq !== this.pinyinApplySeq || !this.state?.search?.pinyin) return;
            const hadInitials = getPinyinAdapter().capabilities.initials;
            setPinyinAdapter(createLvPinyinAdapter());
            if (!hadInitials && getPinyinAdapter().capabilities.initials) { this.library?.invalidateIndex(); this.searchDialog?.refreshAfterExternalChange(); }
        };
        if (pinyinReady()) { apply(); return; }
        void ensurePinyinDict().then((ok) => { if (ok) apply(); }).catch(() => undefined);
    }

    public openLibraryDocument(blockId?: string): boolean {
        if (blockId && isBlockId(blockId)) return this.host.openDoc("", blockId);
        if (!this.config) { this.openSetup(); return false; }
        const targetId = this.config.containerDocIds.find((id) => isBlockId(id)) || this.library?.getIndex()?.entries[0]?.libraryDocId;
        if (targetId && isBlockId(targetId)) return this.host.openDoc(targetId);
        const noticeId = lvNotify.capsule({
            source: this.i18nFn()("pluginName"),
            message: "当前为笔记本模式且尚无条目，请先新建一条常用内容以定位库文档",
            duration: 8000,
            action: {
                label: this.i18nFn()("newItemAction"),
                onClick: () => {
                    try { lvNotify.dismiss(noticeId, "action"); } catch { /* ignore */ }
                    void this.captureCoordinator?.newManual();
                },
            },
        });
        return false;
    }

    private registerCommands(): void { setupPluginCommands(this); }
    /** 精确解绑本入口注册的全部 eventBus 监听（重复 onload/异常半途都可安全回收）。 */
    private cleanupMenuBindings(): void {
        this.secondaryMenuCleaner?.();
        this.secondaryMenuCleaner = undefined;
    }

    private registerEntries(): void {
        this.cleanupMenuBindings();
        this.secondaryMenuCleaner = setupSecondaryMenuHandlers(this);
        this.disposer.add(this.secondaryMenuCleaner);
        // launchpad: { svgIcon: "iconLvCommon" }
        this.menuHandler = (detail: any) => {
            const menu = detail?.menu;
            if (!menu?.addItem) return;
            const sel = typeof window !== "undefined" ? window.getSelection()?.toString().trim() : "";
            if (sel) {
                menu.addItem({ icon: "iconXlcCommon", label: this.i18nFn()("surroundSelection"), click: () => this.openSearch(undefined, undefined, sel) });
                menu.addItem({ icon: "iconXlcCommon", label: this.i18nFn()("saveSelection"), click: () => void this.captureCoordinator.saveSelection() });
            } else {
                menu.addItem({ icon: "iconXlcCommon", label: this.i18nFn()("insertMenu"), click: () => this.openSearch() });
                menu.addItem({ icon: "iconXlcCommon", label: this.i18nFn()("captureBlock"), click: () => void this.captureCoordinator.captureCurrentBlock() });
                menu.addItem({ icon: "iconXlcCommon", label: this.i18nFn()("discoverCurrentDocument"), click: () => this.openDiscoveryForCurrentDocument() });
            }
        };
        this.eventBus.on("open-menu-content", this.menuHandler);
        this.syncLaunchpadRegistry();
    }

    async onLayoutReady(): Promise<void> {
        safePerfMark("xiaolv-common-layoutready-start");
        this.applyPinyinAdapter();
        this.idleWarmup.schedule(3500);
        safePerfMark("xiaolv-common-layoutready-end");
        safePerfMeasure("xiaolv-common-layoutready", "xiaolv-common-layoutready-start", "xiaolv-common-layoutready-end");
        safePerfMeasure("xiaolv-common-startup-total", "xiaolv-common-onload-start", "xiaolv-common-layoutready-end");
    }

    private dataChangeInFlight = false;
    private dataChangeQueued = false;

    private handleDiskConflict(): void {
        if (this.unloading || this.dataChangeInFlight) return;
        void this.onDataChanged("optimistic-conflict");
    }

    private registerSyncHotRefresh(): void {
        this.cleanupSyncHotRefresh();
        const bus = this.eventBus as any;
        if (!bus || typeof bus.on !== "function") return;
        const handler = () => { void this.handleSyncSettled(); };
        this.syncHotRefreshCleanup = () => {
            try { bus.off?.("sync-end", handler); } catch {}
            try { bus.off?.("sync-fail", handler); } catch {}
        };
        try { bus.on("sync-end", handler); } catch {}
        try { bus.on("sync-fail", handler); } catch {}
    }

    private cleanupSyncHotRefresh(): void {
        this.syncHotRefreshCleanup?.();
        this.syncHotRefreshCleanup = null;
    }

    private async handleSyncSettled(): Promise<void> {
        if (this.unloading || !this.storageManager || !this.sidecarReady) return;
        if (this.syncHotRefreshInFlight) { this.syncHotRefreshQueued = true; return; }
        this.syncHotRefreshInFlight = true;
        try {
            do {
                this.syncHotRefreshQueued = false;
                const report = await this.storageManager.detectExternalDiskChanges();
                if (this.unloading) return;
                if (report.changed && !this.dataChangeInFlight) await this.onDataChanged("sync-end");
            } while (this.syncHotRefreshQueued && !this.unloading);
        } catch { /* 同步热刷新失败不阻断 */ } finally {
            this.syncHotRefreshInFlight = false;
            this.syncHotRefreshQueued = false;
        }
    }

    async onDataChanged(_reason?: string): Promise<void> {
        if (this.unloading) return;
        this.library?.invalidateIndex();
        this.invalidatePreviewCache();
        if (!this.storageManager) {
            this.refreshUiAfterDataChanged();
            return;
        }
        if (this.dataChangeInFlight) {
            this.dataChangeQueued = true;
            return;
        }
        this.dataChangeInFlight = true;
        try {
            do {
                this.dataChangeQueued = false;
                // 先把本地防抖窗口内尚未落盘的修改刷到磁盘，再重载远端快照：
                // 避免 400ms 窗口内的收藏/最近/剪贴板/设置被远端旧快照覆盖（丢更新）。
                try { await this.storageManager.flush(); } catch {}
                if (this.unloading) return;
                const [configRes, stateRes] = await Promise.all([
                    this.storageManager.loadConfig(),
                    this.storageManager.loadState(),
                ]);
                if (this.unloading) return;
                if (configRes.ok) {
                    if (configRes.futureVersion || configRes.corrupt) {
                        this.notify("error", this.i18nFn()("sidecarReadOnly"));
                    } else {
                        const prevCfg = JSON.stringify(this.config);
                        const nextCfg = JSON.stringify(configRes.config);
                        if (prevCfg !== nextCfg) {
                            this.config = configRes.config;
                            if (this.config) this.library.setConfig(this.config);
                        }
                    }
                }
                if (stateRes.ok && !stateRes.futureVersion) {
                    // 整体替换并删除远端已删可选键，保留 this.state 对象引用供 service/registry 持有
                    replacePluginStateInPlace(this.state, stateRes.state);
                    this.storageManager.setStateWritable(stateRes.writable);
                    this.registry?.restore(this.state.providers);
                    this.ai?.updateSettings(this.state.ai);
                    this.applyPinyinAdapter();
                }
                this.refreshUiAfterDataChanged();
            } while (this.dataChangeQueued && !this.unloading);
        } catch {
            // 同步重载失败不阻断，保留当前可用状态
        } finally {
            this.dataChangeInFlight = false;
            this.dataChangeQueued = false;
        }
    }

    private refreshUiAfterDataChanged(): void {
        if (this.unloading) return;
        this.cachedWatchedIds = null;
        this.cachedLibDocIds = null;
        this.searchDialog?.refreshAfterExternalChange();
        void this.dockView?.refresh();
        void this.updateProtyleSlash(true);
        this.syncLaunchpadRegistry();
    }

    async onunload(): Promise<void> {
        try { disposeWave4CanaryShim(); } catch { /* ignore */ }
        clearCommonBridgeCallerProof(this);
        this.idleWarmup.clear();
        this.scrimClickCleaner?.(); this.scrimClickCleaner = undefined;
        this.cleanupMenuBindings();
        this.cleanupSyncHotRefresh();
        this.disposer.dispose();
        const discoveryWaitBudgetMs = 4000;
        this.unloading = true;
        try { this.noticeHubCleaner?.(); } catch {} this.noticeHubCleaner = undefined;
        try { this.backupCleaner?.(); } catch {} this.backupCleaner = undefined;
        try { this.vaultBackupCleaner?.(); } catch {} this.vaultBackupCleaner = undefined;
        try { lvSnapshotVault.unregister("xiaolv-common"); } catch {}
        try { this.launchpadCleaner?.(); } catch {} this.launchpadCleaner = undefined;
        try { this.mobileEntryCleaner?.(); } catch {} this.mobileEntryCleaner = undefined;
        try { this.searchCleaner?.(); } catch {} this.searchCleaner = undefined;
        try { this.dateCrossCleaner?.(); } catch {} this.dateCrossCleaner = undefined;
        if (this.clipboardTrackingTimer) {
            clearTimeout(this.clipboardTrackingTimer);
            this.clipboardTrackingTimer = null;
        }
        closeQuickAccessPopover(this);
        this.discoveryDialog?.close(true);
        this.discoveryDialog = null;
        this.sandboxDialog?.closeCommonSandboxDialog();
        this.commonSandboxState = this.sandboxModel ? this.sandboxModel.createCleanCommonSandboxState() : ({active: false} as CommonSandboxState);
        if (this.menuHandler) {
            try { this.eventBus.off("open-menu-content", this.menuHandler); } catch {}
            this.menuHandler = null;
        }
        if (this.wsSyncTimer) { clearTimeout(this.wsSyncTimer); this.wsSyncTimer = null; }
        this.cachedWatchedIds = null; this.cachedLibDocIds = null; this.missingSources.clear();
        try { this.settingsHelperInstance?.closeAllDialogs?.(); } catch {}
        try { closeAllDesktopFloatWindows(); } catch {}
        this.searchDialog?.destroy(); this.searchDialog = null;
        this.dockView?.destroy(); this.dockView = null;
        this.capture?.destroy();
        this.capture = null;
        if (this.storageManager) { await this.storageManager.flushWithBudget(1500); this.storageManager.dispose(); }
        if (this.discoveryCoordinator) await this.discoveryCoordinator.shutdownWithCompensation(discoveryWaitBudgetMs);
        try { this.host?.dispose?.(); } catch {}
        this.discoveryDialogLoading = false;
    }

    async uninstall(): Promise<void> {
        await this.onunload();
        // 卸载零丢数铁律：只释放运行时资源，保留用户业务配置（config.json）与状态（state.json），
        // 不再调用 removeData 静默删除用户数据；本机临时缓存由宿主/浏览器自行回收。
    }
}

