// 小驴常用 · 内核只读 MCP capability lv_common（复用共享 lv-kernel-mcp 运行时）。
// 只返回条目元数据（标题/别名/简码/标签/分类/变量数量/来源 ID），绝不返回正文、摘要、变量值、URL、剪贴板或密钥。
// 数据来源：插件 petal config.json（常用库配置）、只读 SQL（blocks/attributes 中 custom-xlc-* 属性）与 lsNotebooks 访问守卫。
import {
    McpToolError,
    registerKernelMcpCapability,
    unregisterKernelMcpCapability,
    redactSensitiveText,
    type KernelMcpSiyuanLike,
    type McpCapabilityDefinition,
    type McpSchema,
} from "../libs/lv-kernel-mcp";
import {
    createKernelReadonlyTransport,
    type KernelReadonlyApiLike,
    type KernelReadonlyNotebook,
    type KernelReadonlyTransport,
} from "./kernel-readonly";
import {cleanShortcode, cleanTagList, isBlockId, isItemType, isSourceType, ITEM_TYPES, type ItemType} from "../model/item";
import {matchesHierarchicalCategory, matchesHierarchicalTag} from "../model/hierarchy";
import {
    LIBRARY_CONFIG_EXPECTED_VERSION,
    observeNumericVersion,
    parseLibraryConfigCompat,
} from "../model/compat-read-gate";

export interface CommonKernelPluginLike {
    name?: string;
    lifecycle?: {
        onload?: () => Promise<void> | void;
        onunload?: () => Promise<void> | void;
    };
}

export interface CommonKernelApi extends Omit<KernelMcpSiyuanLike, "storage">, KernelReadonlyApiLike {
    plugin?: CommonKernelPluginLike;
}

const CAPABILITY_NAME = "lv_common";
const LIBRARY_CONFIG_PATH = "config.json";
const LOGICAL_ID_RE = /^xlc-[0-9a-z]{10,40}$/;
const NOTEBOOK_ID_RE = /^\d{8,14}$/;
const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 20;
const MAX_OFFSET = 100000;
const MAX_QUERY_LEN = 100;
const MAX_FILTER_LEN = 120;
const MAX_ID_LEN = 80;
const MAX_SCAN_ITEMS = 5000;
const MAX_SQL_ROWS = 50000;
const MAX_TAGS_STATS = 50;
const MAX_TEXT_LEN = 512;

const ATTR_NAMES = {
    id: "custom-xlc-id",
    itemType: "custom-xlc-type",
    title: "custom-xlc-title",
    alias: "custom-xlc-alias",
    shortcode: "custom-xlc-shortcode",
    tags: "custom-xlc-tags",
    category: "custom-xlc-category",
    vars: "custom-xlc-vars",
    created: "custom-xlc-created",
    updated: "custom-xlc-updated",
    srcDoc: "custom-xlc-src-doc",
    srcBlock: "custom-xlc-src-block",
    srcType: "custom-xlc-src-type",
} as const;

type LibraryMode = "doc" | "tree" | "notebook";

interface LibraryConfigLite {
    mode: LibraryMode;
    notebookIds: string[];
    containerDocIds: string[];
}

type ConfigRead =
    | {ok: true; config: LibraryConfigLite}
    | {ok: false; reason: "missing" | "invalid" | "future"};

interface CommonItemMeta {
    id: string;
    blockId: string;
    itemType: ItemType;
    title: string;
    alias: string;
    shortcode: string;
    tags: string[];
    category: string;
    varCount: number;
    sourceType: string;
    sourceDocId: string;
    sourceBlockId: string;
    createdAt: number;
    updatedAt: number;
}

interface ScopedItems {
    configured: boolean;
    reason?: string;
    mode?: LibraryMode;
    items: CommonItemMeta[];
    truncated?: boolean;
}

interface ItemBlockGroup {
    blockId: string;
    rootId: string;
    box: string;
    hpath: string;
    updatedAt: number;
    attrs: Record<string, string>;
}

const BUSINESS_PROPERTIES: Record<string, McpSchema> = {
    id: {
        type: "string",
        maxLength: MAX_ID_LEN,
        description: "get_item 的条目逻辑 ID（xlc-*）或块 ID。",
    },
    itemId: {
        type: "string",
        maxLength: MAX_ID_LEN,
        description: "id 的别名（条目逻辑 ID 或块 ID）。",
    },
    blockId: {
        type: "string",
        maxLength: MAX_ID_LEN,
        description: "id 的别名（只接受条目物理块 ID）。",
    },
    query: {
        type: "string",
        maxLength: MAX_QUERY_LEN,
        description: "search_items 的元数据关键字（匹配标题/别名/简码/标签/分类，多词 AND；不搜索正文/摘要/变量值）。",
    },
    keyword: {
        type: "string",
        maxLength: MAX_QUERY_LEN,
        description: "query 的别名。",
    },
    type: {
        type: "string",
        enum: [...ITEM_TYPES],
        description: "list_items / search_items 的条目类型过滤。",
    },
    tag: {
        type: "string",
        maxLength: MAX_FILTER_LEN,
        description: "list_items / search_items 的标签过滤（支持层级父标签，如 财务 命中 财务/报销）。",
    },
    category: {
        type: "string",
        maxLength: MAX_FILTER_LEN,
        description: "list_items / search_items 的分类过滤（支持层级父分类）。",
    },
    limit: {
        type: "integer",
        minimum: 1,
        maximum: MAX_LIMIT,
        description: "list_items / search_items 的返回条数上限（默认 20，最大 50）。",
    },
    offset: {
        type: "integer",
        minimum: 0,
        maximum: MAX_OFFSET,
        description: "list_items / search_items 的分页偏移（默认 0）。",
    },
};

const DESCRIPTION = [
    "[read] 小驴常用（Lv Common）只读查询工具：读取常用库条目元数据（标题/别名/简码/标签/分类/变量数量/来源 ID），用于外部 MCP 客户端统计、列出、搜索与查看条目。",
    "全部 action 均为只读，不写任何数据；不返回 Markdown 正文、摘要、变量值、URL、剪贴板内容或密钥，仅返回元数据。",
    "数据来源：常用库 config.json 配置范围内、且 lsNotebooks 可访问（未关闭/未加密/未解锁）的笔记本内带 custom-xlc-* 属性的块；越界与不可访问笔记本 fail-closed 剔除。",
].join(" ");

function asText(value: unknown, fallback = ""): string {
    return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
    return null;
}

function asInt(value: unknown, fallback: number): number {
    const n = asNumber(value);
    return n !== null && Number.isInteger(n) ? n : fallback;
}

function cleanText(raw: unknown, max = MAX_TEXT_LEN): string {
    if (typeof raw !== "string") return "";
    const trimmed = raw.replace(/[\u200b-\u200d\ufeff]/g, "").trim();
    if (!trimmed) return "";
    const sliced = trimmed.length > max ? trimmed.slice(0, max) : trimmed;
    try {
        return redactSensitiveText(sliced);
    } catch {
        return sliced;
    }
}

function readOptionalString(input: Record<string, unknown>, key: string, maxLength: number): string | null {
    const raw = input[key];
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== "string") throw new McpToolError("INVALID_ARGUMENT", `${key} 必须是字符串`);
    const value = raw.trim();
    if (!value) return null;
    if (value.length > maxLength) throw new McpToolError("INVALID_ARGUMENT", `${key} 超过最大长度 ${maxLength}`);
    return value;
}

function readInt(input: Record<string, unknown>, key: string, fallback: number, min: number, max: number): number {
    const raw = input[key];
    if (raw === undefined || raw === null) return fallback;
    if (typeof raw !== "number" || !Number.isFinite(raw) || !Number.isInteger(raw)) {
        throw new McpToolError("INVALID_ARGUMENT", `${key} 必须是整数`);
    }
    if (raw < min || raw > max) throw new McpToolError("INVALID_ARGUMENT", `${key} 必须在 ${min}..${max} 之间`);
    return raw;
}

function sqlQuote(value: string): string {
    return `'${String(value ?? "").replace(/'/g, "''")}'`;
}

function parseLibraryConfig(text: string): ConfigRead {
    if (!text.trim()) return {ok: false, reason: "invalid"};
    const gated = parseLibraryConfigCompat(text, {source: LIBRARY_CONFIG_PATH});
    if (!gated.ok || !gated.value) {
        if (gated.code === "schema-version-mismatch") {
            const observed = observeNumericVersion(text, "configVersion");
            if (observed !== null && observed > LIBRARY_CONFIG_EXPECTED_VERSION) return {ok: false, reason: "future"};
        }
        return {ok: false, reason: "invalid"};
    }
    const raw = gated.value;
    const modeRaw = asText(raw.mode).trim();
    const mode: LibraryMode | null = modeRaw === "doc" || modeRaw === "tree" || modeRaw === "notebook" ? modeRaw : null;
    if (!mode) return {ok: false, reason: "invalid"};
    const stringList = (value: unknown, predicate: (item: string) => boolean, cap: number): string[] => {
        if (!Array.isArray(value)) return [];
        const out: string[] = [];
        for (const item of value) {
            if (typeof item !== "string" || !predicate(item) || out.includes(item)) continue;
            out.push(item);
            if (out.length >= cap) break;
        }
        return out;
    };
    const notebookIds = stringList(raw.notebookIds, (id) => NOTEBOOK_ID_RE.test(id), 16);
    const containerDocIds = stringList(raw.containerDocIds, (id) => isBlockId(id), 64);
    if (mode === "notebook" && notebookIds.length === 0) return {ok: false, reason: "invalid"};
    if (mode !== "notebook" && containerDocIds.length === 0) return {ok: false, reason: "invalid"};
    return {ok: true, config: {mode, notebookIds, containerDocIds}};
}

async function readLibraryConfig(transport: KernelReadonlyTransport): Promise<ConfigRead> {
    const stored = await transport.readStorage(LIBRARY_CONFIG_PATH);
    if (stored.status === "missing") return {ok: false, reason: "missing"};
    if (stored.status === "error") {
        throw new McpToolError("CONFIG_READ_FAILED", "读取常用库配置失败，请稍后重试");
    }
    return parseLibraryConfig(stored.text);
}

function isBlockedNotebook(notebook: KernelReadonlyNotebook | undefined): boolean {
    if (!notebook) return true;
    if (notebook.closed === true || notebook.encrypted === true || notebook.unlocked === true) return true;
    const state = String(notebook.state ?? "").trim();
    return state === "Locked" || state === "Unlocked" || state === "Unlocking" || state === "Locking";
}

async function readNotebookAccess(transport: KernelReadonlyTransport): Promise<Map<string, KernelReadonlyNotebook>> {
    try {
        return await transport.notebookAccess();
    } catch {
        throw new McpToolError("NOTEBOOK_ACCESS_FAILED", "无法确认笔记本访问状态，已按 fail-closed 拒绝读取");
    }
}

function defaultReason(reason: string): string {
    if (reason === "missing") return "尚未配置常用库（config.json 缺失）";
    if (reason === "future") return "常用库配置版本高于当前支持范围，已拒绝读取";
    return "常用库配置无效或不可读";
}

function parseTags(raw: unknown): string[] {
    if (typeof raw !== "string" || !raw.trim()) return [];
    const trimmed = raw.trim();
    if (trimmed.startsWith("[")) {
        try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) return cleanTagList(parsed);
        } catch {
            // 非法 JSON 回退到逗号/空白切分
        }
    }
    return cleanTagList(trimmed);
}

function attrMapToItem(group: ItemBlockGroup): CommonItemMeta | null {
    const attrs = group.attrs;
    const id = asText(attrs[ATTR_NAMES.id]).trim();
    if (!LOGICAL_ID_RE.test(id)) return null;
    if (!isBlockId(group.blockId)) return null;
    const rawType = asText(attrs[ATTR_NAMES.itemType]).trim();
    const itemType: ItemType = isItemType(rawType) ? rawType : "text";
    const title = cleanText(attrs[ATTR_NAMES.title]) || cleanText(attrs[ATTR_NAMES.alias]) || "(untitled)";
    const alias = cleanText(attrs[ATTR_NAMES.alias]);
    const shortcode = cleanShortcode(cleanText(attrs[ATTR_NAMES.shortcode], 64));
    const tags = parseTags(attrs[ATTR_NAMES.tags])
        .map((tag) => cleanText(tag, 64))
        .filter(Boolean);
    const category = cleanText(attrs[ATTR_NAMES.category], 256);
    const varRaw = asInt(attrs[ATTR_NAMES.vars], 0);
    const varCount = varRaw > 0 ? Math.min(varRaw, 1000) : 0;
    const srcDocRaw = asText(attrs[ATTR_NAMES.srcDoc]).trim();
    const srcBlockRaw = asText(attrs[ATTR_NAMES.srcBlock]).trim();
    const rawSrcType = asText(attrs[ATTR_NAMES.srcType]).trim();
    const sourceType = isSourceType(rawSrcType) ? rawSrcType : srcDocRaw || srcBlockRaw ? "block" : "manual";
    const createdAt = Math.max(0, asNumber(attrs[ATTR_NAMES.created]) ?? 0);
    const updatedAt = Math.max(0, asNumber(attrs[ATTR_NAMES.updated]) ?? group.updatedAt);
    return {
        id,
        blockId: group.blockId,
        itemType,
        title,
        alias,
        shortcode,
        tags,
        category,
        varCount,
        sourceType,
        sourceDocId: isBlockId(srcDocRaw) ? srcDocRaw : "",
        sourceBlockId: isBlockId(srcBlockRaw) ? srcBlockRaw : "",
        createdAt,
        updatedAt,
    };
}

async function loadScopedItems(transport: KernelReadonlyTransport): Promise<ScopedItems> {
    const configRead = await readLibraryConfig(transport);
    if (!configRead.ok) {
        return {configured: false, reason: defaultReason(configRead.reason), items: []};
    }
    const config = configRead.config;
    const notebooks = await readNotebookAccess(transport);
    const accessible = (boxId: string): boolean => !isBlockedNotebook(notebooks.get(boxId));

    let allowedBoxes: string[] = [];
    let allowedRootIds: Set<string> | null = null;

    if (config.mode === "notebook") {
        allowedBoxes = config.notebookIds.filter((id) => accessible(id));
        if (allowedBoxes.length === 0) {
            return {configured: true, mode: config.mode, items: []};
        }
    } else {
        const containerIds = config.containerDocIds.filter((id) => isBlockId(id));
        if (containerIds.length === 0) return {configured: true, mode: config.mode, items: []};
        const rows = await transport.sqlRows(
            `SELECT id AS id, box AS box, hpath AS hpath FROM blocks WHERE type = 'd' AND id IN (${containerIds.map(sqlQuote).join(",")}) LIMIT ${containerIds.length}`,
        );
        const containerRows: Array<{id: string; box: string; hpath: string}> = [];
        for (const row of rows) {
            const id = asText(row.id).trim();
            const box = asText(row.box).trim();
            const hpath = asText(row.hpath).trim();
            if (!isBlockId(id) || !box) continue;
            containerRows.push({id, box, hpath});
        }
        allowedBoxes = Array.from(new Set(containerRows.map((row) => row.box).filter((box) => accessible(box))));
        if (allowedBoxes.length === 0) {
            return {configured: true, mode: config.mode, items: []};
        }
        const rootIds = new Set<string>();
        for (const row of containerRows) {
            if (!allowedBoxes.includes(row.box)) continue;
            rootIds.add(row.id);
        }
        if (config.mode === "tree") {
            for (const box of allowedBoxes) {
                const docRows = await transport.sqlRows(
                    `SELECT id AS id, hpath AS hpath FROM blocks WHERE type = 'd' AND box = ${sqlQuote(box)} LIMIT 5000`,
                );
                for (const docRow of docRows) {
                    const docId = asText(docRow.id).trim();
                    if (!isBlockId(docId)) continue;
                    const docHPath = asText(docRow.hpath).trim();
                    for (const container of containerRows) {
                        if (container.box !== box) continue;
                        if (container.id === docId) rootIds.add(docId);
                        else if (container.hpath && (docHPath === container.hpath || docHPath.startsWith(`${container.hpath}/`))) {
                            rootIds.add(docId);
                        }
                    }
                }
            }
        }
        if (rootIds.size === 0) return {configured: true, mode: config.mode, items: []};
        allowedRootIds = rootIds;
    }

    const boxesSql = allowedBoxes.map(sqlQuote).join(",");
    const attrNamesSql = Object.values(ATTR_NAMES).map((name) => sqlQuote(name)).join(",");
    const rows = await transport.sqlRows(
        `SELECT b.id AS blockId, b.root_id AS rootId, b.box AS box, b.hpath AS hpath, b.created AS created, b.updated AS updated, a.name AS attrName, a.value AS attrValue
         FROM blocks b
         JOIN attributes a ON a.block_id = b.id
         WHERE b.box IN (${boxesSql})
           AND b.type <> 'd'
           AND a.name IN (${attrNamesSql})
           AND EXISTS (SELECT 1 FROM attributes x WHERE x.block_id = b.id AND x.name = ${sqlQuote(ATTR_NAMES.id)})
         ORDER BY b.updated DESC, b.id ASC
         LIMIT ${MAX_SQL_ROWS}`,
    );

    const groups = new Map<string, ItemBlockGroup>();
    const allowedBoxSet = new Set(allowedBoxes);
    for (const row of rows) {
        const blockId = asText(row.blockId).trim();
        const rootId = asText(row.rootId).trim();
        const box = asText(row.box).trim();
        if (!isBlockId(blockId) || !allowedBoxSet.has(box)) continue;
        if (allowedRootIds && !allowedRootIds.has(rootId)) continue;
        const attrName = asText(row.attrName).trim();
        if (!attrName) continue;
        let group = groups.get(blockId);
        if (!group) {
            const orderIndex = groups.size;
            if (orderIndex >= MAX_SCAN_ITEMS) continue;
            group = {
                blockId,
                rootId,
                box,
                hpath: asText(row.hpath),
                updatedAt: (asNumber(row.updated) ?? 0) || (asNumber(row.created) ?? 0),
                attrs: {},
            };
            groups.set(blockId, group);
        }
        group.attrs[attrName] = asText(row.attrValue);
    }

    const items: CommonItemMeta[] = [];
    const seenLogicalIds = new Set<string>();
    for (const group of groups.values()) {
        const item = attrMapToItem(group);
        if (!item || seenLogicalIds.has(item.id)) continue;
        seenLogicalIds.add(item.id);
        items.push(item);
    }
    items.sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const truncated = rows.length >= MAX_SQL_ROWS || items.length > MAX_SCAN_ITEMS;
    return {
        configured: true,
        mode: config.mode,
        items: items.slice(0, MAX_SCAN_ITEMS),
        ...(truncated ? {truncated: true} : {}),
    };
}

function filterItems(
    items: CommonItemMeta[],
    filters: {type?: string | null; tag?: string | null; category?: string | null; tokens?: string[]},
): CommonItemMeta[] {
    const {type, tag, category, tokens} = filters;
    return items.filter((item) => {
        if (type && item.itemType !== type) return false;
        if (tag && !matchesHierarchicalTag(item.tags, tag)) return false;
        if (category && !matchesHierarchicalCategory(item.category, category)) return false;
        if (tokens && tokens.length > 0) {
            const haystack = `${item.title}\n${item.alias}\n${item.shortcode}\n${item.tags.join(" ")}\n${item.category}`.toLowerCase();
            if (!tokens.every((token) => haystack.includes(token))) return false;
        }
        return true;
    });
}

function pageItems(items: CommonItemMeta[], limit: number, offset: number): CommonItemMeta[] {
    return items.slice(offset, offset + limit);
}

function readFilters(input: Record<string, unknown>): {type: string | null; tag: string | null; category: string | null} {
    const type = readOptionalString(input, "type", 32);
    if (type && !(ITEM_TYPES as readonly string[]).includes(type)) {
        throw new McpToolError("INVALID_ARGUMENT", `不支持的条目类型：${type}`);
    }
    return {
        type,
        tag: readOptionalString(input, "tag", MAX_FILTER_LEN),
        category: readOptionalString(input, "category", MAX_FILTER_LEN),
    };
}

async function actionStats(api: CommonKernelApi): Promise<Record<string, unknown>> {
    const transport = createKernelReadonlyTransport(api);
    const scoped = await loadScopedItems(transport);
    if (!scoped.configured) {
        return {
            configured: false,
            reason: scoped.reason || "",
            total: 0,
            byType: {},
            categories: [],
            tags: [],
            withVariables: 0,
            generatedAt: Date.now(),
        };
    }
    const byType: Record<string, number> = {};
    const categories = new Map<string, number>();
    const tags = new Map<string, number>();
    let withVariables = 0;
    for (const item of scoped.items) {
        byType[item.itemType] = (byType[item.itemType] ?? 0) + 1;
        if (item.category) categories.set(item.category, (categories.get(item.category) ?? 0) + 1);
        for (const tag of item.tags) tags.set(tag, (tags.get(tag) ?? 0) + 1);
        if (item.varCount > 0) withVariables += 1;
    }
    const categoryList = Array.from(categories.entries())
        .map(([name, count]) => ({name, count}))
        .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const tagList = Array.from(tags.entries())
        .map(([name, count]) => ({name, count}))
        .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .slice(0, MAX_TAGS_STATS);
    return {
        configured: true,
        mode: scoped.mode,
        total: scoped.items.length,
        byType,
        categories: categoryList,
        tags: tagList,
        withVariables,
        ...(scoped.truncated ? {truncated: true} : {}),
        generatedAt: Date.now(),
    };
}

async function actionListItems(api: CommonKernelApi, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const limit = readInt(input, "limit", DEFAULT_LIMIT, 1, MAX_LIMIT);
    const offset = readInt(input, "offset", 0, 0, MAX_OFFSET);
    const filters = readFilters(input);
    const transport = createKernelReadonlyTransport(api);
    const scoped = await loadScopedItems(transport);
    if (!scoped.configured) {
        return {configured: false, reason: scoped.reason || "", total: 0, limit, offset, items: []};
    }
    const filtered = filterItems(scoped.items, filters);
    return {
        configured: true,
        mode: scoped.mode,
        total: filtered.length,
        limit,
        offset,
        items: pageItems(filtered, limit, offset),
        ...(scoped.truncated ? {truncated: true} : {}),
    };
}

async function actionSearchItems(api: CommonKernelApi, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const rawQuery = readOptionalString(input, "query", MAX_QUERY_LEN) ?? readOptionalString(input, "keyword", MAX_QUERY_LEN);
    const tokens = rawQuery ? rawQuery.toLowerCase().split(/\s+/).filter(Boolean) : [];
    const limit = readInt(input, "limit", DEFAULT_LIMIT, 1, MAX_LIMIT);
    const offset = readInt(input, "offset", 0, 0, MAX_OFFSET);
    const filters = readFilters(input);
    const transport = createKernelReadonlyTransport(api);
    const scoped = await loadScopedItems(transport);
    if (!scoped.configured) {
        return {configured: false, reason: scoped.reason || "", total: 0, limit, offset, items: []};
    }
    const filtered = filterItems(scoped.items, {...filters, ...(tokens.length > 0 ? {tokens} : {})});
    return {
        configured: true,
        mode: scoped.mode,
        total: filtered.length,
        limit,
        offset,
        items: pageItems(filtered, limit, offset),
        ...(scoped.truncated ? {truncated: true} : {}),
    };
}

async function actionGetItem(api: CommonKernelApi, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const id = readOptionalString(input, "id", MAX_ID_LEN)
        ?? readOptionalString(input, "itemId", MAX_ID_LEN)
        ?? readOptionalString(input, "blockId", MAX_ID_LEN);
    if (!id) throw new McpToolError("MISSING_ARGUMENT", "get_item 需要提供 id");
    if (!LOGICAL_ID_RE.test(id) && !isBlockId(id)) {
        throw new McpToolError("INVALID_ARGUMENT", "id 必须是常用条目逻辑 ID（xlc-*）或块 ID");
    }
    const transport = createKernelReadonlyTransport(api);
    const scoped = await loadScopedItems(transport);
    if (!scoped.configured) {
        throw new McpToolError("CONFIG_MISSING", scoped.reason || "常用库尚未配置");
    }
    const item = scoped.items.find((entry) => entry.id === id || entry.blockId === id);
    if (!item) throw new McpToolError("ITEM_NOT_FOUND", "未找到该常用条目或所属笔记本不可读");
    return {item};
}

export function createCommonKernelMcpDefinition(api: CommonKernelApi): McpCapabilityDefinition {
    return {
        name: CAPABILITY_NAME,
        title: "小驴常用 · 只读查询",
        description: DESCRIPTION,
        properties: BUSINESS_PROPERTIES,
        actions: {
            stats: {
                description: "常用条目/分类/标签汇总统计（只返回元数据与计数，不含正文/变量值）",
                effects: {localRead: true},
                run: () => actionStats(api),
            },
            list_items: {
                description: "分页列出常用条目元数据（支持类型/标签/分类过滤；不含正文/摘要/变量值/URL）",
                effects: {localRead: true},
                run: (input) => actionListItems(api, input),
            },
            search_items: {
                description: "按元数据关键字与标签/分类/类型筛选常用条目（关键字匹配标题/别名/简码/标签/分类，多词 AND；省略关键字时仅按过滤条件返回）",
                effects: {localRead: true},
                run: (input) => actionSearchItems(api, input),
            },
            get_item: {
                description: "按逻辑 ID 或块 ID 读取单个常用条目的元数据（不含正文/摘要/变量值/URL）",
                effects: {localRead: true},
                run: (input) => actionGetItem(api, input),
            },
        },
    };
}

export interface CommonKernelMcpController {
    definition: McpCapabilityDefinition;
    onload: () => Promise<void>;
    onunload: () => Promise<void>;
}

export function createCommonKernelMcpController(api: CommonKernelApi): CommonKernelMcpController {
    let registeredName = "";
    const definition = createCommonKernelMcpDefinition(api);
    const logger = api.logger;
    const pluginName = api.plugin?.name || "xiaolv-common";
    return {
        definition,
        async onload(): Promise<void> {
            try {
                await logger?.info?.(`[${pluginName}] kernel MCP loading (read-only ${CAPABILITY_NAME})`);
            } catch {
                // 日志失败不阻断 capability 注册
            }
            const reg = await registerKernelMcpCapability(api as unknown as KernelMcpSiyuanLike, definition);
            registeredName = reg.registered.name || CAPABILITY_NAME;
            try {
                await logger?.info?.(`[${pluginName}] registered capability ${CAPABILITY_NAME} as ${registeredName} (read-only)`);
            } catch {
                // 日志失败不阻断注册结果
            }
        },
        async onunload(): Promise<void> {
            if (!registeredName) return;
            try {
                await unregisterKernelMcpCapability(api as unknown as KernelMcpSiyuanLike, CAPABILITY_NAME);
                await logger?.info?.(`[${pluginName}] unregistered capability ${CAPABILITY_NAME}`);
            } catch (error: unknown) {
                const message = String(error);
                try {
                    await logger?.warn?.(`[${pluginName}] unregisterCapability failed: ${message.slice(0, 200)}`);
                } catch {
                    // 忽略日志失败
                }
            }
            registeredName = "";
        },
    };
}
