// 纯本机 UI 布局偏好存储（SSOT：只落 localStorage，绝不写入同步配置文件 state.json 或 Vault 快照）。
// 涵盖：桌面四栏列宽（columnWidths）、迷你窗坐标与折叠态（miniMode/miniPosition/miniCollapsed）、
// 剪贴板侧栏折叠（clipPanelCollapsed）与首页最近剪贴板折叠（homeRecentClipCollapsed）。
import {
    ColumnWidths,
    MiniPosition,
    SearchPrefs,
    normalizeColumnWidths,
    normalizeMiniPosition,
} from "./storage";

export const COLUMN_WIDTHS_STORAGE_KEY = "xlc_column_widths_v1";
export const LOCAL_UI_LAYOUT_PREFS_STORAGE_KEY = "xlc_local_ui_layout_v1";

export interface LocalUiLayoutPrefs {
    columnWidths?: ColumnWidths;
    miniPosition?: MiniPosition;
    miniCollapsed?: boolean;
    miniMode?: boolean;
    clipPanelCollapsed?: boolean;
    homeRecentClipCollapsed?: boolean;
    /** 分类树折叠节点路径（纯本机 UI 偏好） */
    collapsedTreeNodes?: string[];
}

interface StorageLike {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

function getSafeLocalStorage(): StorageLike | null {
    try {
        if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
        if (typeof localStorage !== "undefined") return localStorage;
    } catch {
        // ignore
    }
    return null;
}

function normalizeCollapsedTreeNodes(value: unknown): string[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const seen = new Set<string>();
    for (const item of value) {
        if (typeof item !== "string") continue;
        const trimmed = item.trim();
        if (trimmed) seen.add(trimmed);
    }
    return Array.from(seen);
}

function readJsonRecord(storage: StorageLike | null, key: string): Record<string, unknown> | null {
    if (!storage) return null;
    try {
        const raw = storage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
        return parsed as Record<string, unknown>;
    } catch {
        return null;
    }
}

/**
 * 读取本机 UI 布局偏好（优先 localStorage SSOT，缺失键一次性回退读取旧版 state.search 字段）。
 */
export function loadLocalUiLayoutPrefs(legacySearch?: Partial<SearchPrefs> | null): LocalUiLayoutPrefs {
    const storage = getSafeLocalStorage();
    const layoutObj = readJsonRecord(storage, LOCAL_UI_LAYOUT_PREFS_STORAGE_KEY);
    const widthsObj = readJsonRecord(storage, COLUMN_WIDTHS_STORAGE_KEY);

    const columnWidths =
        normalizeColumnWidths(widthsObj)
        ?? normalizeColumnWidths(layoutObj?.columnWidths)
        ?? normalizeColumnWidths(legacySearch?.columnWidths);

    const miniPosition =
        normalizeMiniPosition(layoutObj?.miniPosition)
        ?? normalizeMiniPosition(legacySearch?.miniPosition);

    const readBool = (key: "miniCollapsed" | "miniMode" | "clipPanelCollapsed" | "homeRecentClipCollapsed"): boolean | undefined => {
        if (layoutObj && typeof layoutObj[key] === "boolean") return layoutObj[key] as boolean;
        if (legacySearch && typeof legacySearch[key] === "boolean") return legacySearch[key] as boolean;
        return undefined;
    };

    const out: LocalUiLayoutPrefs = {};
    if (columnWidths) out.columnWidths = columnWidths;
    if (miniPosition) out.miniPosition = miniPosition;
    const miniCollapsed = readBool("miniCollapsed");
    if (miniCollapsed !== undefined) out.miniCollapsed = miniCollapsed;
    const miniMode = readBool("miniMode");
    if (miniMode !== undefined) out.miniMode = miniMode;
    const clipPanelCollapsed = readBool("clipPanelCollapsed");
    if (clipPanelCollapsed !== undefined) out.clipPanelCollapsed = clipPanelCollapsed;
    const homeRecentClipCollapsed = readBool("homeRecentClipCollapsed");
    if (homeRecentClipCollapsed !== undefined) out.homeRecentClipCollapsed = homeRecentClipCollapsed;
    const collapsedTreeNodes = normalizeCollapsedTreeNodes(layoutObj?.collapsedTreeNodes);
    if (collapsedTreeNodes !== undefined) out.collapsedTreeNodes = collapsedTreeNodes;
    return out;
}

/**
 * 写入本机 UI 布局偏好到 localStorage（SSOT：不触碰 plugin.state 与 state.json）。
 */
export function saveLocalUiLayoutPrefs(patch: Partial<LocalUiLayoutPrefs>): LocalUiLayoutPrefs {
    const storage = getSafeLocalStorage();
    const existingLayout = readJsonRecord(storage, LOCAL_UI_LAYOUT_PREFS_STORAGE_KEY) ?? {};
    let layoutDirty = false;
    const nextLayout: Record<string, unknown> = {...existingLayout};

    if ("columnWidths" in patch) {
        const normalizedWidths = normalizeColumnWidths(patch.columnWidths);
        if (normalizedWidths && storage) {
            try {
                storage.setItem(COLUMN_WIDTHS_STORAGE_KEY, JSON.stringify(normalizedWidths));
            } catch {
                // ignore
            }
        }
    }

    if ("miniPosition" in patch) {
        const normalizedPos = normalizeMiniPosition(patch.miniPosition);
        if (normalizedPos) {
            nextLayout.miniPosition = normalizedPos;
            layoutDirty = true;
        }
    }

    for (const key of ["miniCollapsed", "miniMode", "clipPanelCollapsed", "homeRecentClipCollapsed"] as const) {
        if (typeof patch[key] === "boolean") {
            nextLayout[key] = patch[key];
            layoutDirty = true;
        }
    }
    if (Array.isArray(patch.collapsedTreeNodes)) {
        nextLayout.collapsedTreeNodes = normalizeCollapsedTreeNodes(patch.collapsedTreeNodes) ?? [];
        layoutDirty = true;
    }

    if (layoutDirty && storage) {
        try {
            storage.setItem(LOCAL_UI_LAYOUT_PREFS_STORAGE_KEY, JSON.stringify(nextLayout));
        } catch {
            // ignore
        }
    }

    return loadLocalUiLayoutPrefs();
}

/**
 * 启动期一次性从旧版 state.json 中的遗留布局字段迁入本机 localStorage，并剥离内存同步态字段。
 */
export function migrateLegacyLocalUiLayoutPrefs(stateSearch?: Partial<SearchPrefs> | null): LocalUiLayoutPrefs {
    const storage = getSafeLocalStorage();
    const existingWidths = readJsonRecord(storage, COLUMN_WIDTHS_STORAGE_KEY);
    const existingLayout = readJsonRecord(storage, LOCAL_UI_LAYOUT_PREFS_STORAGE_KEY);

    if (stateSearch && typeof stateSearch === "object") {
        const toMigrate: Partial<LocalUiLayoutPrefs> = {};
        if (!existingWidths) {
            const legacyWidths = normalizeColumnWidths(stateSearch.columnWidths);
            if (legacyWidths) toMigrate.columnWidths = legacyWidths;
        }
        if (!existingLayout || existingLayout.miniPosition === undefined) {
            const legacyPos = normalizeMiniPosition(stateSearch.miniPosition);
            if (legacyPos) toMigrate.miniPosition = legacyPos;
        }
        for (const key of ["miniCollapsed", "miniMode", "clipPanelCollapsed", "homeRecentClipCollapsed"] as const) {
            if ((!existingLayout || typeof existingLayout[key] !== "boolean") && typeof stateSearch[key] === "boolean") {
                if (stateSearch[key] === true) {
                    toMigrate[key] = true;
                }
            }
        }
        if (Object.keys(toMigrate).length > 0) {
            saveLocalUiLayoutPrefs(toMigrate);
        }

        delete stateSearch.columnWidths;
        delete stateSearch.miniPosition;
        delete stateSearch.miniCollapsed;
        delete stateSearch.miniMode;
        delete stateSearch.clipPanelCollapsed;
        delete stateSearch.homeRecentClipCollapsed;
    }

    return loadLocalUiLayoutPrefs();
}
