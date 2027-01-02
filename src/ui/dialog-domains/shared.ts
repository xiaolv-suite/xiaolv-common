import { ItemSortMode, ColumnWidths } from "../../model/storage";
import { SearchQuery } from "../../model/search";
import { BatchTagCategoryPatch, BatchOperationReceipt } from "../../model/batch-ops";
import { InsertMode } from "../../model/actions";
import { ProviderRow } from "../../model/provider-section";
import { SearchScope } from "../empty-state";
import { AdjacentBlocksContext } from "../../service/omni-search";
import { DocumentContext } from "../../model/contextual-recommend";
import { MiniPosition } from "../../model/storage";
import { StarterPackMeta } from "../../service/prompt-pack";
import { PromoteClipPayload } from "../promote-clip";
import type { LexiconAiSourceRequest, LexiconSourcePayload } from "../lexicon-types";
import type { LexiconBridge } from "../../service/lexicon-bridge";
import type { LexiconAiService } from "../../service/lexicon-ai";
// 弹窗公共辅助函数与小常量（从 dialog.ts 抽出的无状态工具）。
import {isBlockId} from "../../model/item";
import type {SearchEntry} from "../../model/search";
import type {TransformKind} from "../../service/ai";
import type {VariableFillOptions} from "../variable-form";

/**
 * 提取条目关联的真实 22 位思源物理块 ID（T-0757 / FN-02）：
 * 全域检索条目的 entry.id 带 "xlc-omni-" 前缀，必须优先读取 targetBlockId / sourceBlockId / blockId 或剥离前缀。
 */
export function resolveEntryBlockId(entry: SearchEntry): string {
    const strippedOmni = entry.id.startsWith("xlc-omni-") ? entry.id.slice("xlc-omni-".length) : entry.id;
    const candidates = [entry.targetBlockId, entry.sourceBlockId, entry.blockId, strippedOmni];
    return candidates.find((id): id is string => typeof id === "string" && isBlockId(id)) ?? "";
}

let categoryTreeToolsPromise: Promise<typeof import("../category-tree-controls")> | null = null;
export function loadCategoryTreeTools(): Promise<typeof import("../category-tree-controls")> {
    categoryTreeToolsPromise ??= import(/* webpackChunkName: "category-tree-controls" */ "../category-tree-controls");
    return categoryTreeToolsPromise;
}

export async function loadOpenVariableFillCard(): Promise<(opts: VariableFillOptions) => void> {
    const mod = await import(/* webpackChunkName: "variable-form" */ "../variable-form");
    return mod.openVariableFillCard;
}

export const TYPE_BADGES: Record<string, string> = {
    text: "TXT", markdown: "MD", url: "URL", code: "CODE",
    image: "IMG", asset: "FILE", blockref: "REF", structure: "BLK",
};

export const TRANSFORM_KINDS: TransformKind[] = ["polish", "shorten", "formal", "translate-en", "bulletize"];


export interface LexiconDialogIntegration {
    bridge: LexiconBridge;
    createAiService: () => LexiconAiService;
    getSource: (request: LexiconAiSourceRequest) => Promise<LexiconSourcePayload | null>;
    openSettings: () => void;
}

export interface DialogDeps {
    /** 个人词库集成；未注入时不显示词库入口，既有面板完全不受影响。 */
    lexicon?: LexiconDialogIntegration;
    t: (key: string, ...args: string[]) => string;
    notify?: (kind: "info" | "error", message: string) => void;
    /** 打开搜索面板时主动注入的初始查询词（例如从编辑器划选文本时带入） */
    initialQuery?: string;
    /** 打开搜索面板时主动指定的初始范围（如直接从斜杠菜单呼出 clipboard 剪贴板历史） */
    initialScope?: SearchScope;
    search: (query: SearchQuery) => Promise<{entries: SearchEntry[]; truncated: boolean; total: number; loading?: boolean; error?: string}>;
    /** 文档搜索（插入到指定文档的选择器） */
    searchDocs: (k: string) => Promise<Array<{id: string; hPath: string; name: string}>>;
    /** 全域搜索终端扩展（G12 / T-0123 / G14 / T-0126） */
    searchCurrentDoc?: (keyword: string) => Promise<SearchEntry[]>;
    searchAllNotes?: (keyword: string) => Promise<SearchEntry[]>;
    createFromOmni?: (entry: SearchEntry) => Promise<boolean>;
    captureOmniWithForm?: (entry: SearchEntry) => void;
    quickEditBlock?: (blockId: string, currentContent: string) => Promise<void> | void;
    openDocBlock?: (blockId: string) => Promise<void> | void;
    openDocContextMenu?: (blockId: string, event: MouseEvent) => Promise<void> | void;
    getDocPath?: (docId: string) => Promise<string>;
    getAdjacentBlocks?: (blockId: string, docId: string) => Promise<AdjacentBlocksContext | null>;
    insertToDoc: (itemId: string, docId: string, hPath: string, fills?: Record<string, string>, mode?: "insert" | "insert-content" | "insert-ref" | "insert-embed") => Promise<boolean>;
    duplicateItem: (itemId: string) => Promise<void>;
    /** AI 变换结果存为新条目（来源=原条目；原条目不被修改） */
    saveTransformed: (itemId: string, transformLabel: string, text: string) => Promise<void>;
    getTags: () => Promise<string[]>;
    /** 分类面（F4 分类筛选下拉） */
    getCategories: () => Promise<string[]>;
    preview: (itemId: string) => Promise<string>;
    runAction: (itemId: string, mode: InsertMode) => Promise<{ok: boolean; message: string}>;
    /** 变量填充：填充值随动作进入执行层（F1） */
    runActionWithFills: (itemId: string, mode: InsertMode, fills?: Record<string, string>) => Promise<{ok: boolean; message: string}>;
    /** 获取变量记忆预填值（ADR 0074 / G22 / T-0133） */
    getVariableDefaults?: (labels: string[]) => Record<string, string>;
    /** 记录变量填写值（ADR 0074 / G22 / T-0133） */
    rememberVariables?: (fills: Record<string, string>) => void;
    /** 批量更新条目标签与分类（G30 / ADR 0082 / T-0142） */
    batchUpdateMetadata?: (itemIds: string[], patch: BatchTagCategoryPatch) => Promise<BatchOperationReceipt>;
    /** 获取某分类（含全部子层级）下的条目 ID 清单（分组树重命名/删除用） */
    getCategoryEntryIds?: (path: string) => Promise<string[]>;
    openSource: (itemId: string) => Promise<{ok: boolean; message: string}>;
    pullFromSource?: (itemId: string) => Promise<boolean>;
    pushToSource?: (itemId: string) => Promise<boolean>;
    editItem: (itemId: string) => Promise<void>;
    deleteItem: (itemId: string) => Promise<void>;
    /** 筛选状态持久化（类型/标签/分类跨会话记忆；state.uiPrefs 承载） */
    getFilters: () => {type: string; tag: string; category: string};
    setFilters: (f: {type: string; tag: string; category: string}) => void;
    /** 上次搜索词（跨会话保留；空串=无） */
    getLastQuery: () => string;
    setLastQuery: (q: string) => void;
    /** 最近搜索历史队列（ADR 0043 / T-0070） */
    getRecentQueries?: () => string[];
    addRecentQuery?: (q: string) => void;
    removeRecentQuery?: (q: string) => void;
    clearRecentQueries?: () => void;
    getClipboardHistory?: () => Array<{text: string; copiedAt: number}>;
    clearClipboardHistory?: () => void;
    addClipboardHistory?: (text: string) => void;
    syncSystemClipboard?: () => Promise<string | null>;
    /** 打开主界面时是否自动读取剪贴板；false 时只能手动按钮读取 */
    shouldAutoReadClipboard?: () => boolean;
    importBundleText?: (text: string) => Promise<unknown>;
    undoImportBatch?: (ids: string[]) => Promise<{ok: boolean; removed: number; failed: number}>;
    /** 当前活动选区文本（选区包裹模式唤起时传入） */
    surroundText?: string;
    /** 获取条目的变量预设方案 */
    getVariablePresets?: (itemId: string) => Record<string, Record<string, string>> | undefined;
    /** 保存条目的变量预设方案 */
    saveVariablePreset?: (itemId: string, name: string, fills: Record<string, string>) => void;
    /** 删除条目的变量预设方案 */
    deleteVariablePreset?: (itemId: string, name: string) => void;
    /** 定向插入目标（文档树入口；设置后 Enter/点按插入到该文档而非活动编辑器） */
    insertTarget?: {docId: string; hPath: string} | null;
    /** 启动主动作预设模式（从特定命令唤起时支持默认快速复制或打开来源） */
    defaultActionMode?: "insert" | "copy" | "openSource";
    toggleFavorite: (itemId: string) => boolean;
    isFavorite: (itemId: string) => boolean;
    insertRaw: (markdown: string, target?: {docId: string; hPath: string}) => Promise<boolean>;
    /** 写剪贴板（复制变换结果用，区别于条目原始内容的 runAction copy） */
    copyText: (text: string) => Promise<boolean>;
    getSort: () => ItemSortMode;
    /** 排序直选（R108：排序应可枚举而非循环切换——Raycast 动作可枚举惯例） */
    setSort: (sort: ItemSortMode) => void;
    /** 搜索结果行显示密度（CAND-012 / TODO-FEAT-011） */
    density?: "comfortable" | "compact";
    onDensityChange?: (density: "comfortable" | "compact") => void;
    /** 极窄悬浮迷你模式（CAND-018 / TODO-FEAT-017） */
    miniMode?: boolean;
    onMiniModeChange?: (mini: boolean) => void;
    /** 迷你悬浮条拖拽停留位置坐标（CAND-022 / TODO-FEAT-020） */
    miniPosition?: MiniPosition;
    onMiniPositionChange?: (pos: MiniPosition) => void;
    /** 迷你条折叠贴边微型胶囊状态（CAND-023 / TODO-FEAT-021） */
    miniCollapsed?: boolean;
    onMiniCollapsedChange?: (collapsed: boolean) => void;
    /** 剪贴板专属面板折叠状态（桌面端默认 false 展开）与变更回调 */
    clipPanelCollapsed?: boolean;
    onClipPanelCollapsedChange?: (collapsed: boolean) => void;
    /** 首页中栏「最近剪贴板」速用区折叠状态（默认 false 展开）与变更回调 */
    homeRecentClipCollapsed?: boolean;
    onHomeRecentClipCollapsedChange?: (collapsed: boolean) => void;
    /** 四栏桌面大视窗自定义列宽记忆（像素值） */
    columnWidths?: ColumnWidths;
    onColumnWidthsChange?: (widths: ColumnWidths) => void;
    /** 是否从外部软件全局热键呼出（CAND-027 / TODO-FEAT-022） */
    isGlobalInvocation?: boolean;
    /** 复制完成或关闭时是否自动退回后台归还焦点（CAND-029 / TODO-FEAT-024） */
    autoMinimizeOnDone?: boolean;
    onReturnToBackground?: () => void;
    /** 获取当前活动编辑文档上下文（CAND-031 / TODO-FEAT-026） */
    getDocumentContext?: () => DocumentContext;
    openSetup: () => void;
    /** 全局常驻名片池 / 身份档案（CAND-016 / TODO-FEAT-015） */
    getProfilePresets?: () => Record<string, string>;
    /** 提供方候选（pv: 虚拟条目；绝不进入块执行器） */
    providerSearch: (query: string) => Promise<ProviderRow[]>;
    insertProviderPayload: (payload: string, target?: {docId: string; hPath: string}) => Promise<boolean>;
    copyProviderPayload: (payload: string) => Promise<boolean>;
    /** 使用计数（F3 展示：行 meta 与预览徽标；侧车只读） */
    getUsage: () => Record<string, {count: number; lastAt: number}>;
    /** 极速复制成功后同步计数与最近使用 */
    recordUsage?: (itemId: string) => void;
    /** 是否启用动态占位符（宏）展开 */
    placeholdersEnabled?: () => boolean;
    /** 含宏条目静默展开复制 */
    expandMacrosForCopy?: (entry: SearchEntry, raw: string) => Promise<string>;
    /** 重置单条条目使用频次（ADR 0045 / T-0072） */
    resetItemUsage?: (itemId: string) => boolean;
    /** 一键极速灌入开箱即用行业套件（CAND-034 / TODO-FEAT-029） */
    importStarterPackDirect?: (markdown: string) => Promise<{ok: boolean; count: number; message?: string; createdIds?: string[]}>;
    /** 在思源笔记本创建开箱套件专属文档并纳管（CAND-040 / TODO-FEAT-035） */
    createStarterPackDedicatedDoc?: (pack: StarterPackMeta) => Promise<{ok: boolean; count: number; docId?: string; hPath?: string; message?: string}>;
    /** 手动新建条目（移动端「＋ 新建」入口） */
    newItem: (titleCandidate?: string) => void;
    /** 从文本快速创建草稿（拖拽放置 / 面板非输入区快捷粘贴，ADR 0034 / T-0061） */
    newWithContent?: (content: string, options?: {title?: string}) => void;
    /** AI 语义找（? 前缀触发；仅元数据出域；候选先按当前筛选过滤） */
    aiSemantic: (desc: string, filters: {itemType: string; tag: string; category: string; scope: "all" | "favorites" | "recent"}, opts?: {signal?: AbortSignal}) => Promise<{ok: true; entries: SearchEntry[]} | {ok: false; message: string}>;
    /** AI 变换（需正文出域权限） */
    aiTransform: (itemId: string, kind: TransformKind, opts?: {signal?: AbortSignal}) => Promise<{ok: true; text: string} | {ok: false; message: string}>;
    /** 自定义 AI 变换（F7）：与内置并列出现在菜单 ✦ 区 */
    listCustomTransforms: () => Array<{id: string; name: string}>;
    aiTransformCustom: (itemId: string, customId: string, opts?: {signal?: AbortSignal}) => Promise<{ok: true; text: string} | {ok: false; message: string}>;
    aiEnabled: () => boolean;
    /** 当前是否存在可直接写入的活动编辑器；没有时主动作会降级为复制。 */
    hasActiveEditor?: () => boolean;
    /** 当前编辑器快照的位置仍有效；失效时不能改写到另一个活动编辑器。 */
    hasInsertTarget?: () => boolean;
    /** 页签切换或非模态编辑选区变更时通知宿主持久层刷新当前上下文 */
    onSyncEditorContext?: () => void;
    /** 插入前询问变量（F1；设置可关） */
    promptVariables: () => boolean;
    isSourceMissing: (entry: SearchEntry) => boolean;
    close: () => void;
    isMobile: () => boolean;
    isClipboardSmartMatchEnabled?: () => boolean;
    getPinnedTopChips?: () => string[];
    setPinnedTopChips?: (ids: string[]) => void;
    promoteClipboardEntry?: (entry: SearchEntry, payload: PromoteClipPayload) => Promise<boolean>;
    /** 获取完整常用语库索引条目（用于剪贴板转正时检测全库简码冲突与悬浮窗全量数据） */
    getAllEntries?: () => readonly SearchEntry[];
    /** 剪贴板暂停 15 分钟隐私盾状态与切换 */
    isClipboardPaused?: () => boolean;
    getClipboardPausedRemainingMs?: () => number;
    toggleClipboardPause15m?: () => {paused: boolean; pausedUntil: number};
    /** 断链块智能重连候选检索与执行重连 */
    findRelinkCandidates?: (entry: SearchEntry) => Promise<Array<{blockId: string; docId: string; hPath: string; title: string; content: string; score: number}>>;
    relinkSource?: (itemId: string, source: {sourceDocId: string; sourceBlockId?: string}) => Promise<boolean>;
}
