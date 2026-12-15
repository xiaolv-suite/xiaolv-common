/**
 * 个人词库 UI 契约（Batch 1 · Line E）
 *
 * 只定义纯数据与回调，不依赖具体存储、文档写入器或导出实现；
 * Batch 2 用这些接口把 lexicon-view / 双弹窗接到 Line A+B 与 Line C。
 */

import type {
    LexiconAiCandidate,
    LexiconAiDedupe,
    LexiconAiScope,
    LexiconAiService,
} from "../service/lexicon-ai";

export type LexiconAssetKind = "term" | "phrase";
export type LexiconReviewStatus = "approved" | "pending";

/** 词库视角里的只读条目快照；由 Batch 2 从现有索引/契约层映射。 */
export interface LexiconEntry {
    id: string;
    kind: LexiconAssetKind;
    title: string;
    shortcode?: string;
    alias?: string;
    category?: string;
    tags?: readonly string[];
    status: LexiconReviewStatus;
    usageCount?: number;
    /** 已格式化的“2026-12-04”或“未知” */
    updatedLabel?: string;
    /** 例如“个人词库”或笔记标题 */
    sourceLabel?: string;
    /** 短预览，仅用于详情，不参与搜索 */
    bodyPreview?: string;
    /** 供“打开原文”使用 */
    blockId?: string;
    /** 标题块 updated 的毫秒时间戳；0/缺省表示未知 */
    updatedAt?: number;
}

export type LexiconFilterScope = "all" | "term" | "phrase" | "pending";

export interface LexiconFilterState {
    scope: LexiconFilterScope;
    query: string;
}

export interface LexiconMetaPatch {
    shortcode?: string;
    alias?: string;
    category?: string;
    tags?: readonly string[];
}

export interface LexiconMetaDiffRow {
    field: "简码" | "别名" | "分类" | "标签";
    before: string;
    after: string;
}

/** 由 Batch 2 的写入器生成：携带指纹 token，apply 时原样回传。 */
export interface LexiconMetaDiff {
    token: string;
    rows: readonly LexiconMetaDiffRow[];
    /** 写入目标说明，例如“将更新《个人词库》工作复盘的元信息行” */
    targetLabel?: string;
}

export type LexiconWriteCode = "updated" | "skipped" | "conflict" | "rejected" | "failed";

export interface LexiconWriteResult {
    ok: boolean;
    code: LexiconWriteCode;
    message?: string;
}

export interface LexiconViewDeps {
    getEntries: () => readonly LexiconEntry[];
    onInsert?: (entry: LexiconEntry) => void | Promise<void>;
    onCopy?: (entry: LexiconEntry) => void | Promise<void>;
    onOpenSource?: (entry: LexiconEntry) => void | Promise<void>;
    /** 只生成差异预览，不写入 */
    onPreviewMetaEdit?: (entry: LexiconEntry, patch: LexiconMetaPatch) => Promise<LexiconMetaDiff>;
    /** 用户确认差异后才调用 */
    onApplyMetaEdit?: (entry: LexiconEntry, patch: LexiconMetaPatch, token: string) => Promise<LexiconWriteResult>;
    onRequestAi?: () => void;
    onCreateEntry?: (kind: "term" | "phrase") => void;
    onCreateFromClipboard?: () => void;
    onImportEntries?: () => void;
    onRequestExport?: () => void;
    onOpenDoc?: () => void;
    onRefresh?: () => void | Promise<void>;
    /** 读取失败时由宿主返回最后错误（用于加载失败态与重试）。 */
    getLoadError?: () => string;
    /** 关闭整个个人词库主弹窗（桌面右上角 ✕）。 */
    onClose?: () => void;
    /** 空态：绑定当前文档 / 新建标准文档；由宿主负责真正创建/绑定。 */
    isBound?: () => boolean;
    getDocPath?: () => string;
    onBindDoc?: () => void | Promise<void>;
    onCreateDoc?: () => void | Promise<void>;
    onFilterChange?: (state: LexiconFilterState) => void;
    onNotify?: (message: string, kind: "info" | "error") => void;
    t?: (key: string, fallback: string) => string;
}

export interface LexiconSourcePayload {
    text: string;
    /** 给用户看的来源说明，例如“当前笔记《周会》” */
    label: string;
    noteTitle?: string;
}

export interface LexiconAiSourceRequest {
    scope: LexiconAiScope;
    /** 按主题 / 脱敏清单时用户输入的内容 */
    userInput?: string;
}

export interface LexiconConfirmResult {
    ok: boolean;
    added: number;
    skipped?: number;
    message?: string;
}

export interface LexiconAiDialogDeps {
    service: LexiconAiService;
    /** 宿主负责取当前笔记 / 选区；按主题或清单时把 userInput 带回来 */
    getSource: (request: LexiconAiSourceRequest) => Promise<LexiconSourcePayload | null> | LexiconSourcePayload | null;
    dedupe?: LexiconAiDedupe;
    /** 只接收用户勾选且非重复的候选；必须由写入器执行，对话框不直接写文档 */
    onConfirm: (candidates: readonly LexiconAiCandidate[]) => Promise<LexiconConfirmResult>;
    onNotify?: (message: string, kind: "info" | "error") => void;
    /** 弹窗挂载/销毁时通知宿主暂停/恢复下方 Dialog 的焦点陷阱。 */
    onOpen?: () => void;
    onClose?: () => void;
    t?: (key: string, fallback: string) => string;
}

export type LexiconExportTarget =
    | "rime"
    | "sogou"
    | "doubao"
    | "apple"
    | "typefree-android"
    | "typefree-macos"
    | "delta"
    | "snapshot";

export interface LexiconExportOptions {
    includePhrases: boolean;
}

/** Line C 的输出结构（与 doc#78 第 05 节一致）。 */
export interface LexiconExportResult {
    target: LexiconExportTarget;
    text: string;
    count: number;
    skippedCount?: number;
    warnings: readonly string[];
    footHint?: string;
    filename: string;
    mimeType: string;
}

export type LexiconExportBuilder = (
    target: LexiconExportTarget,
    options: LexiconExportOptions & {entryIds?: readonly string[]; shortcodeStrategy?: "keep" | "skip" | "title"},
) => LexiconExportResult;

export interface LexiconExportDialogDeps {
    build: LexiconExportBuilder;
    /** 最近一次筛选后的条目 ID 清单（「当前筛选」范围用） */
    getFilteredEntryIds?: () => readonly string[];
    /** 用于显示“当前 N 条”，可选；不参与构建 */
    getEntryCount?: () => number;
    onSave?: (result: LexiconExportResult) => void | Promise<void>;
    /** 保存/下载完成后的回调（例如记录增量基线），不负责写文件。 */
    onAfterSave?: (result: LexiconExportResult) => void | Promise<void>;
    onNotify?: (message: string, kind: "info" | "error") => void;
    /** 弹窗挂载/销毁时通知宿主暂停/恢复下方 Dialog 的焦点陷阱。 */
    onOpen?: () => void;
    onClose?: () => void;
    t?: (key: string, fallback: string) => string;
}

export interface LexiconToast {
    message: string;
    kind: "info" | "error";
}
