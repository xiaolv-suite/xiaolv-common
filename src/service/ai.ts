// AI 助手服务：优先经小驴 AI 共享路由（思源内置 AI / 本地 Ollama / 自配 Key），
// 路由不可用或全部通道失败时回退既有共享 Key 网关（lvAi.chat，仅 user_custom）。插件不读取/不存储任何密钥。
// 端点（上游核实）：POST /api/ai/editor/chat 或 /api/ai/chat（思源内核，经共享路由）；
//                  POST /ai/listModels {} → 已配置模型清单（可用性预检）。
// 硬边界（docs/positioning.md §四）：
//  - 默认关（aiEnabled）；正文出域须 aiShareContent 显式开启
//  - prompt 版本化（可审计）；自包含（不依赖/不清除内核会话缓存）
//  - 空响应=失败（上游吞错为空串，model/ai.go L75-78），绝不拿假结果兜底
//  - 离线规则兜底内容（isFallback=true）绝不冒充 AI 成功
//  - AI 结果永不回写来源块
import {LIMITS} from "../constants";
import {formatAiError as formatAiErrorBase, getErrorProperty} from "../model/errors";
import {listAskFields} from "../model/variables";
import {assertLvAiChannelAllowed, getLvEcosystemToggles, lvAi, resolveLvAiDestinationLabel} from "../libs/lv-notice-kit";
import {LvAiPolicyBlockedError, type LvAiDestinationInfo} from "../libs/lv-ai-gate";

export interface IKernelTransport {
    request<T = unknown>(endpoint: AiEndpointName, payload?: Record<string, unknown>, options?: {signal?: AbortSignal}): Promise<T>;
}

export type AiEndpointName = "listModels";

export interface AiSettings {
    enabled: boolean;
    /** 允许发送完整正文（元数据级功能无需此项） */
    shareContent: boolean;
}

export const DEFAULT_AI_SETTINGS: AiSettings = {enabled: false, shareContent: false};

export class AiUnavailableError extends Error {
    constructor(public readonly reason: "disabled" | "not-configured" | "empty-response" | "parse" | "timeout" | "content-not-allowed" | "content-too-long" | "transport" | "cancelled") {
        super(`ai unavailable: ${reason}`);
        this.name = "AiUnavailableError";
    }
}

export function isAiPolicyBlockedError(err: unknown): boolean {
    if (err instanceof LvAiPolicyBlockedError) return true;
    const name = getErrorProperty(err, "name");
    const code = getErrorProperty(err, "code");
    return name === "LvAiPolicyBlockedError" || code === "LV_AI_POLICY_BLOCKED";
}

/** 思源内置 AI 的实际主链端点（共享路由 Tier 1）；仅用于去向标签与门禁判定。 */
const SIYUAN_AI_ENDPOINT = "/api/ai/editor/chat";

interface SharedAiRouterChatResult {
    ok?: boolean;
    isFallback?: boolean;
    content?: string;
    provider?: string;
    model?: string;
    error?: string;
}

/** 小驴 AI 共享路由的最小调用面（由任一安装了 lv-kit 路由的插件挂载到 window） */
interface SharedAiRouterLike {
    chat: (payload: Record<string, unknown>) => Promise<SharedAiRouterChatResult>;
    getConfig?: () => Record<string, unknown>;
    probeTier3?: () => Promise<{ok?: boolean}>;
}

/**
 * 读取生态共享 AI 路由。存在时才能到思源内置 AI / 本地 Ollama；
 * 不存在时只有共享 Key 网关，能力文案必须如实说明（不自称已接思源内置 AI）。
 */
function isSharedAiRouterLike(value: unknown): value is SharedAiRouterLike {
    return Boolean(value && typeof value === "object" && typeof (value as {chat?: unknown}).chat === "function");
}

function readSharedAiRouter(): SharedAiRouterLike | null {
    try {
        const w = typeof window !== "undefined" ? (window as unknown as Record<string, unknown>) : null;
        const mounted = w?.["__LV_AI_ROUTER__"];
        if (isSharedAiRouterLike(mounted)) return mounted;
        const getter = w?.["getSharedAiRouter"];
        if (typeof getter !== "function") return null;
        const router = (getter as () => unknown)();
        return isSharedAiRouterLike(router) ? router : null;
    } catch {
        return null;
    }
}

export function getSharedAiRouterBridge(): SharedAiRouterLike | null {
    return readSharedAiRouter();
}

/**
 * 单装兜底：只装小驴常用时没有其他插件挂载 window.getSharedAiRouter。
 * 仅在真实思源宿主（window.siyuan 存在）内、且当前确实没有路由时，
 * 才按需动态加载 lv-ai-router chunk（绝不静态 import 进主入口）。
 */
function canLazyMountSharedAiRouter(): boolean {
    if (typeof window === "undefined") return false;
    const w = window as unknown as Record<string, unknown>;
    return Boolean(w["siyuan"])
        && w["__LV_AI_ROUTER__"] === undefined
        && typeof w["getSharedAiRouter"] !== "function";
}

type SharedAiRouterModuleLike = {
    getSharedAiRouter?: (config?: unknown) => unknown;
    installLvAiRouterRuntime?: (owner: string) => () => void;
};

let sharedRouterMount: Promise<SharedAiRouterLike | null> | null = null;
let sharedRouterRuntimeDispose: (() => void) | null = null;

/** 插件卸载时释放懒挂载的共享路由 owner；若其他插件仍持有 owner，由 runtime 保留共享实例。 */
export function disposeCommonSharedAiRouterRuntime(): void {
    sharedRouterMount = null;
    const dispose = sharedRouterRuntimeDispose;
    sharedRouterRuntimeDispose = null;
    try {
        dispose?.();
    } catch { /* 卸载容错 */ }
}

async function mountSharedAiRouter(load: () => Promise<unknown>): Promise<SharedAiRouterLike | null> {
    try {
        const mod = await load() as SharedAiRouterModuleLike | null | undefined;
        if (typeof mod?.installLvAiRouterRuntime === "function" && !sharedRouterRuntimeDispose) {
            try {
                sharedRouterRuntimeDispose = mod.installLvAiRouterRuntime("xiaolv-common");
            } catch { /* 运行时安装失败仍尝试纯挂载 */ }
        }
        try {
            mod?.getSharedAiRouter?.();
        } catch {
            // 挂载函数自身失败：保持无路由，由上层回退共享 Key 网关。
        }
        return readSharedAiRouter();
    } catch {
        return null;
    }
}

/** 测试可传入假 loader；生产缺省走 webpack 动态 chunk。 */
export function ensureCommonSharedAiRouter(load?: () => Promise<unknown>): Promise<SharedAiRouterLike | null> {
    const existing = readSharedAiRouter();
    if (existing) return Promise.resolve(existing);
    if (load) return mountSharedAiRouter(load);
    if (!canLazyMountSharedAiRouter()) return Promise.resolve(null);
    if (sharedRouterMount) return sharedRouterMount;
    const attempt = mountSharedAiRouter(() => import(/* webpackChunkName: "lv-ai-router" */ "../libs/lv-ai-router"))
        .then((router) => {
            if (!router) sharedRouterMount = null;
            return router;
        });
    sharedRouterMount = attempt;
    return attempt;
}

/** 能力声明/设置页说明用：如实描述当前可用的 AI 链路。 */
export function describeCommonAiRoute(): string {
    return getSharedAiRouterBridge()
        ? "ai-shared-router: 经小驴 AI 路由优先复用思源「设置→人工智能」的模型，其次共享 Key / 本地 Ollama；插件不保存密钥"
        : "shared-key-only: 未检测到小驴 AI 路由，仅走共享 Key 网关（user_custom）；需要共享 Key，不调用思源内置 AI";
}

export interface CommonAiChannelBadge {
    key: "siyuan-only" | "shared-router" | "shared-key";
    /** 徽标主文案（中文，设置页直接显示）。 */
    label: string;
    /** 首跳与出机口径（只读推导，不发任何请求）。 */
    detail: string;
}

/**
 * 设置页 AI 通道徽标：只读推导当前路由形态，不发请求、不读 Key 明文。
 * 三种形态与真实出网口一致：仅思源本体 AI / 生态共享路由 / 仅共享 Key。
 */
export function describeCommonAiChannelBadge(): CommonAiChannelBadge {
    const siyuanOnly = getLvEcosystemToggles().aiSiyuanOnly === true;
    const router = getSharedAiRouterBridge();
    const dest = resolveCommonAiDestination(siyuanOnly ? "siyuan" : "auto");
    if (siyuanOnly) {
        return {
            key: "siyuan-only",
            label: "仅思源本体 AI",
            detail: `不回退外部通道 · ${dest.label}`,
        };
    }
    if (router) {
        return {
            key: "shared-router",
            label: "生态共享路由",
            detail: `首跳思源内置 AI → 共享 Key / 本地 Ollama · ${dest.label}`,
        };
    }
    return {
        key: "shared-key",
        label: "仅共享 Key",
        detail: `不调用思源内置 AI；单装首次请求自动尝试挂载路由 · ${dest.label}`,
    };
}

/** 是否已有可用的自配/共享 Key 配置（只读判断，不发请求） */
function hasUserCustomConfig(): boolean {
    const cfg = lvAi.getConfig();
    if (cfg?.apiKey && cfg.apiKey.trim()) return true;
    if (cfg?.hasSecret === true) return true;
    const router = getSharedAiRouterBridge();
    if (!router?.getConfig) return false;
    try {
        const cfgRaw = router.getConfig();
        const uc = (cfgRaw?.userCustom ?? null) as {hasSecret?: boolean; baseUrl?: string; model?: string; apiKey?: string} | null;
        if (!uc) return false;
        return uc.hasSecret === true || Boolean(uc.baseUrl) || Boolean(uc.model) || Boolean(uc.apiKey && uc.apiKey.trim());
    } catch {
        return false;
    }
}

export function resolveCommonAiDestination(mode: "siyuan" | "external" | "auto" = "auto"): LvAiDestinationInfo {
    if (mode === "siyuan" || (mode === "auto" && getLvEcosystemToggles().aiSiyuanOnly === true)) {
        return resolveLvAiDestinationLabel({channel: "siyuan", endpoint: SIYUAN_AI_ENDPOINT});
    }
    const cfg = lvAi.getConfig();
    const endpoint = cfg?.endpoint || "https://api.deepseek.com/v1";
    return resolveLvAiDestinationLabel({channel: "user_custom", endpoint});
}

export function assertCommonExternalAiAllowed(): LvAiDestinationInfo & {pluginId: string} {
    const cfg = lvAi.getConfig();
    const endpoint = cfg?.endpoint || "https://api.deepseek.com/v1";
    const usesSharedKey = !(cfg?.apiKey && cfg.apiKey.trim());
    return assertLvAiChannelAllowed({
        pluginId: "xiaolv-common",
        source: "小驴常用",
        channel: "user_custom",
        endpoint,
        usesSharedKey,
    });
}

/**
 * 出域前置门禁（AI 生成动作开始前调用，用于先弹去向/授权提示）：
 * - aiSiyuanOnly 且共享路由可用：只允许思源通道，不再按外部通道误拦截；
 * - 其余情况：维持既有外部共享 Key 门禁。
 */
export function assertCommonAiDestinationAllowed(): LvAiDestinationInfo & {pluginId: string} {
    if (getLvEcosystemToggles().aiSiyuanOnly === true) {
        const router = getSharedAiRouterBridge();
        // 单装宿主尚未挂载路由时，先按思源通道授权并触发懒挂载；
        // 若最终挂载失败，requestCommonAiCompletion 会回到既有外部门禁并 fail-closed。
        if (!router) void ensureCommonSharedAiRouter();
        if (router || canLazyMountSharedAiRouter()) {
            return assertLvAiChannelAllowed({
                pluginId: "xiaolv-common",
                source: "小驴常用",
                channel: "siyuan",
                endpoint: SIYUAN_AI_ENDPOINT,
            });
        }
    }
    return assertCommonExternalAiAllowed();
}

export interface CommonAiChatRequest {
    messages: Array<{role: "system" | "user" | "assistant"; content: string}>;
    temperature?: number;
    signal?: AbortSignal;
    taskType?: string;
}

function isCancellation(err: unknown): boolean {
    return getErrorProperty(err, "kind") === "cancelled"
        || getErrorProperty(err, "name") === "KernelCancelledError"
        || getErrorProperty(err, "name") === "AbortError";
}

function mapSharedRouterFailure(error: unknown): AiUnavailableError {
    const msg = String(getErrorProperty(error, "message") ?? (typeof error === "string" ? error : ""));
    if (/timeout|timed out|超时/i.test(msg)) return new AiUnavailableError("timeout");
    if (/未配置|未启用|not.?configured|no model|为空|empty/i.test(msg)) return new AiUnavailableError("not-configured");
    return new AiUnavailableError("transport");
}

/** 补全默认超时：路由/网关挂死时不再让等待卡片无限转圈（调用方自带 signal 时以调用方为准）。 */
export const AI_REQUEST_TIMEOUT_MS = 60_000;

interface AiCompletionDeadline {
    signal: AbortSignal;
    expired: () => boolean;
    clear: () => void;
}

function createAiCompletionDeadline(ms: number = AI_REQUEST_TIMEOUT_MS): AiCompletionDeadline {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return {
        signal: controller.signal,
        expired: () => controller.signal.aborted,
        clear: () => clearTimeout(timer),
    };
}

/**
 * 统一补全入口（唯一出网口）：
 * 1) 共享路由 chat（思源内置 AI → 自配 Key → 本地 Ollama，aiSiyuanOnly 由路由自身硬限制）；
 *    路由返回 ok=false / isFallback=true 的内容一律丢弃（离线规则草稿不算 AI 结果）。
 * 2) 路由缺失或全部通道失败 → 回退既有 lvAi.chat（仅 user_custom，门禁/错误分类保持）。
 */
export async function requestCommonAiCompletion(req: CommonAiChatRequest): Promise<string> {
    if (req.signal?.aborted) throw new AiUnavailableError("cancelled");
    const deadline = req.signal ? null : createAiCompletionDeadline();
    try {
        return await requestCommonAiCompletionWithDeadline(deadline ? {...req, signal: deadline.signal} : req);
    } catch (err) {
        // 内部超时只表现为 abort：对外必须报 timeout，不能伪装成用户取消。
        if (deadline?.expired() && err instanceof AiUnavailableError && err.reason === "cancelled") {
            throw new AiUnavailableError("timeout");
        }
        throw err;
    } finally {
        deadline?.clear();
    }
}

async function requestCommonAiCompletionWithDeadline(req: CommonAiChatRequest): Promise<string> {
    const router = await ensureCommonSharedAiRouter();
    const siyuanOnly = getLvEcosystemToggles().aiSiyuanOnly === true;
    let routerFailure: unknown = null;
    if (router) {
        try {
            const res = await router.chat({
                source: "小驴常用",
                messages: req.messages,
                temperature: req.temperature,
                // 常用不擅自启用公网免费池：只走思源 / 本地 Ollama / 用户自配 Key
                allowPublicFree: false,
                taskType: req.taskType,
                signal: req.signal,
            });
            if (req.signal?.aborted || res?.error === "aborted") throw new AiUnavailableError("cancelled");
            const text = typeof res?.content === "string" ? res.content.trim() : "";
            if (res?.ok === true && res?.isFallback !== true && text) return text;
            routerFailure = res?.error || (res?.isFallback ? "offline_rule_fallback" : "empty-response");
        } catch (err) {
            if (isAiPolicyBlockedError(err)) throw err;
            if (req.signal?.aborted || isCancellation(err)) throw new AiUnavailableError("cancelled");
            routerFailure = err;
        }
    }
    if (siyuanOnly) {
        if (!router) assertCommonExternalAiAllowed(); // 无路由时维持既有策略拦截错误分类
        throw routerFailure ? mapSharedRouterFailure(routerFailure) : new AiUnavailableError("not-configured");
    }
    const dest = assertCommonExternalAiAllowed();
    try {
        const res = await lvAi.chat({
            source: "小驴常用",
            expectedOrigin: dest.origin || undefined,
            messages: req.messages,
            temperature: req.temperature,
            signal: req.signal,
        } as Parameters<typeof lvAi.chat>[0] & {expectedOrigin?: string});
        const text = typeof res?.content === "string" ? res.content.trim() : "";
        if (!text) throw new AiUnavailableError("empty-response");
        return text;
    } catch (err) {
        if (isAiPolicyBlockedError(err)) throw err;
        if (err instanceof AiUnavailableError) throw err;
        if (req.signal?.aborted || isCancellation(err)) throw new AiUnavailableError("cancelled");
        const msg = String(getErrorProperty(err, "message") ?? "");
        if (getErrorProperty(err, "name") === "KernelTimeoutError" || /timeout|timed out/i.test(msg)) {
            throw new AiUnavailableError("timeout");
        }
        if (msg.includes("未配置")) throw new AiUnavailableError("not-configured");
        throw new AiUnavailableError("transport");
    }
}

export function formatAiError(err: unknown, t: (key: string, ...args: string[]) => string): string {
    return formatAiErrorBase(err, t, AI_MAX_CONTENT_CHARS);
}

function assertAiContentAllowed(settings: AiSettings = DEFAULT_AI_SETTINGS, contentLength?: number): void {
    if (!settings?.enabled) throw new AiUnavailableError("disabled");
    if (!settings?.shareContent) throw new AiUnavailableError("content-not-allowed");
    if (typeof contentLength === "number" && contentLength > AI_MAX_CONTENT_CHARS) {
        throw new AiUnavailableError("content-too-long");
    }
}

export const AI_MAX_CONTENT_CHARS = 4000;
export const AI_MAX_META_ITEMS = 60;

// ---- prompt 模板（版本化：改语义必须升版本并留旧版兼容注释）----

export const PROMPT_VERSION = 1;

export function buildTidyPrompt(content: string): string {
    return [
        `你是笔记软件的条目整理助手（prompt v${PROMPT_VERSION}）。分析以下内容，输出严格 JSON（不要多余文字）：`,
        `{"title":"不超过20字的标题","alias":"可选别名","tags":["标签1","标签2"],"category":"分类","summary":"一句话摘要"}`,
        `内容：`,
        content.slice(0, AI_MAX_CONTENT_CHARS),
    ].join("\n");
}

export function buildDraftPrompt(description: string): string {
    return [
        `你是内容模板助手（prompt v${PROMPT_VERSION}）。根据描述直接输出可复用的内容草稿本体（Markdown 或纯文本，不要解释、不要代码围栏包裹全文）：`,
        `描述：`,
        description.slice(0, AI_MAX_CONTENT_CHARS),
    ].join("\n");
}

export type TransformKind = "polish" | "shorten" | "formal" | "translate-en" | "bulletize";

export const TRANSFORM_LABELS: Record<TransformKind, string> = {
    polish: "润色",
    shorten: "缩短",
    formal: "正式化",
    "translate-en": "译为英文",
    bulletize: "列表化",
};

const TRANSFORM_INSTRUCTIONS: Record<TransformKind, string> = {
    polish: "润色下文，保持原意与语言，仅提升流畅度：",
    shorten: "把下文压缩到一半以内篇幅，保留关键信息：",
    formal: "把下文改写为正式书面语气，保持事实不变：",
    "translate-en": "把下文翻译为英文：",
    bulletize: "把下文整理为 Markdown 无序列表，不新增事实：",
};

export function buildTransformPrompt(kind: TransformKind, content: string): string {
    return [
        `（prompt v${PROMPT_VERSION}）直接输出变换结果本体，不要解释：`,
        TRANSFORM_INSTRUCTIONS[kind],
        content.slice(0, AI_MAX_CONTENT_CHARS),
    ].join("\n");
}

/** 自定义变换（F7）：用户指令作为变换提示正文，外层约束（直接输出/正文上限）与内置一致 */
export function buildCustomTransformPrompt(instruction: string, content: string): string {
    return [
        `（prompt v${PROMPT_VERSION}）直接输出变换结果本体，不要解释：`,
        instruction.trim().slice(0, 500),
        content.slice(0, AI_MAX_CONTENT_CHARS),
    ].join("\n");
}

export interface SearchMetaEntry {
    id: string;
    title: string;
    alias: string;
    tags: string[];
    category: string;
    summary: string;
    itemType: string;
}

// ---- 标签体检（R9）：仅元数据（标签清单）出域；只建议不自动改 ----

export interface TagAuditSuggestion {
    type: "merge" | "rename";
    tags: string[];
    suggestion: string;
    reason: string;
}

export function buildTagAuditPrompt(tags: readonly string[]): string {
    return [
        `你是标签治理助手（prompt v${PROMPT_VERSION}）。分析以下标签清单，找出应归并的同义/近义标签或应改名的标签。`,
        `只输出严格 JSON 数组（至多 10 条）：[{"type":"merge","tags":["a","b"],"suggestion":"合并为: c","reason":"一句话理由"},{"type":"rename","tags":["x"],"suggestion":"改为: y","reason":"…"}]。没有建议输出 []。`,
        `标签清单：`,
        tags.slice(0, 200).join(", "),
    ].join("\n");
}

export function parseTagAudit(raw: string): TagAuditSuggestion[] {
    const json = extractJson(raw);
    if (!json) return [];
    try {
        const arr = JSON.parse(json) as unknown;
        if (!Array.isArray(arr)) return [];
        const out: TagAuditSuggestion[] = [];
        for (const raw of arr.slice(0, 10)) {
            if (!raw || typeof raw !== "object") continue;
            const obj = raw as Record<string, unknown>;
            const type = obj.type === "merge" || obj.type === "rename" ? obj.type : null;
            const tags = Array.isArray(obj.tags) ? obj.tags.filter((t): t is string => typeof t === "string" && t.length > 0).slice(0, 10) : [];
            const suggestion = typeof obj.suggestion === "string" ? obj.suggestion.slice(0, 200) : "";
            const reason = typeof obj.reason === "string" ? obj.reason.slice(0, 200) : "";
            if (!type || tags.length === 0 || !suggestion) continue;
            out.push({type, tags, suggestion, reason});
        }
        return out;
    } catch {
        return [];
    }
}

export function buildSemanticPickPrompt(query: string, entries: readonly SearchMetaEntry[]): string {
    const list = entries.slice(0, AI_MAX_META_ITEMS).map((e, i) =>
        `${i + 1}. [${e.itemType}] ${e.title}${e.alias ? ` / 别名:${e.alias}` : ""}${e.tags.length ? ` / 标签:${e.tags.join(",")}` : ""}${e.category ? ` / 分类:${e.category}` : ""}${e.summary ? ` / 摘要:${e.summary.slice(0, 60)}` : ""}`,
    );
    return [
        `你是条目检索助手（prompt v${PROMPT_VERSION}）。根据用户描述从下列条目清单中挑出最相关的至多 5 条。`,
        `只输出 JSON 数组（按相关度排序），形如 [1,4,2]（行号），不要其他文字。清单为空或都不相关则输出 []。`,
        `用户描述：${query.slice(0, 200)}`,
        `条目清单：`,
        ...list,
    ].join("\n");
}

// ---- 结果解析（容错：剥离围栏/前后杂文，坏 JSON 返 null 由调用方报「无法解析」）----

export function parseTidyResult(raw: string): {title?: string; alias?: string; tags?: string[]; category?: string; summary?: string} | null {
    const json = extractJson(raw);
    if (!json) return null;
    try {
        const obj = JSON.parse(json) as Record<string, unknown>;
        return {
            title: typeof obj.title === "string" ? obj.title.slice(0, LIMITS.title) : undefined,
            alias: typeof obj.alias === "string" ? obj.alias.slice(0, LIMITS.alias) : undefined,
            tags: Array.isArray(obj.tags) ? obj.tags.filter((t): t is string => typeof t === "string" && t.length > 0).slice(0, LIMITS.tags) : undefined,
            category: typeof obj.category === "string" ? obj.category.slice(0, LIMITS.category) : undefined,
            summary: typeof obj.summary === "string" ? obj.summary.slice(0, LIMITS.summary) : undefined,
        };
    } catch {
        return null;
    }
}

export function parseSemanticPick(raw: string, max: number): number[] {
    const json = extractJson(raw);
    if (!json) return [];
    try {
        const arr = JSON.parse(json) as unknown;
        if (!Array.isArray(arr)) return [];
        // 模型可能输出重复行号（[2,2]）：去重，避免同一条目返回两次（R138）
        return [...new Set(arr
            .map((v) => Math.floor(Number(v)))
            .filter((n) => Number.isInteger(n) && n >= 1 && n <= max))]
            .slice(0, 5);
    } catch {
        return [];
    }
}

function extractJson(raw: string): string | null {
    if (!raw) return null;
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
    const body = fenced ? fenced[1] ?? "" : raw;
    const start = body.search(/[[{]/);
    if (start === -1) return null;
    const open = body[start] ?? "";
    const close = open === "{" ? "}" : "]";
    const end = body.lastIndexOf(close);
    if (end <= start) return null;
    return body.slice(start, end + 1);
}

// ---- 服务门面 ----

export class AiAssistant {
    constructor(
        private readonly transport: IKernelTransport,
        private settings: AiSettings = {...DEFAULT_AI_SETTINGS},
    ) {}

    updateSettings(patch: Partial<AiSettings>): void {
        this.settings = {...this.settings, ...patch};
    }

    getSettings(): AiSettings {
        return {...this.settings};
    }

    /**
     * 可用性预检：未启用 → disabled；思源内置模型 / 共享 Key / 本地 Ollama 都不可用 → not-configured。
     * 只做轻量探测（listModels + Ollama 端口），绝不为了预检发付费补全请求。
     */
    async preflight(resolveRouter: () => Promise<SharedAiRouterLike | null> = ensureCommonSharedAiRouter): Promise<{ok: true} | {ok: false; reason: "disabled" | "not-configured" | "transport"}> {
        if (!this.settings.enabled) return {ok: false, reason: "disabled"};
        const siyuanReady = await (async () => {
            try {
                const models = await this.transport.request<Array<unknown>>("listModels", {});
                return Array.isArray(models) && models.length > 0;
            } catch {
                return false;
            }
        })();
        if (siyuanReady) return {ok: true};
        if (getLvEcosystemToggles().aiSiyuanOnly === true) return {ok: false, reason: "not-configured"};
        if (hasUserCustomConfig()) return {ok: true};
        // preflight 是「能不能用」的唯一预检入口：单装宿主里路由还没挂载时，
        // 必须与真实补全一样先懒挂载 lv-ai-router，否则本地 Ollama 永远探测不到（假红）。
        let router = getSharedAiRouterBridge();
        if (!router) {
            try {
                router = await resolveRouter();
            } catch {
                router = null;
            }
        }
        if (router?.probeTier3) {
            try {
                const probe = await router.probeTier3();
                if (probe?.ok === true) return {ok: true};
            } catch {
                // 本机 Ollama 未启动：按未配置处理
            }
        }
        return {ok: false, reason: "not-configured"};
    }

    private async complete(prompt: string, needContentPermission: boolean, content?: string, signal?: AbortSignal): Promise<string> {
        if (!this.settings.enabled) throw new AiUnavailableError("disabled");
        if (needContentPermission && !this.settings.shareContent) throw new AiUnavailableError("content-not-allowed");
        if (needContentPermission && content && content.length > AI_MAX_CONTENT_CHARS) {
            // 与 prompt 截断阈值统一：不再存在「>4000 字静默截断出域」的诚实性盲区（R138）
            throw new AiUnavailableError("content-too-long");
        }
        if (signal?.aborted) throw new AiUnavailableError("cancelled");
        return await requestCommonAiCompletion({
            messages: [{role: "user", content: prompt}],
            signal,
        });
    }

    /** 捕获表单「AI 整理」：需要正文出域权限。 */
    async tidy(content: string, signal?: AbortSignal): Promise<ReturnType<typeof parseTidyResult>> {
        const raw = await this.complete(buildTidyPrompt(content), true, content, signal);
        const parsed = parseTidyResult(raw);
        // 模型回非 JSON 散文≠空响应：分开报，用户才知道该重试而非检查配置（R138）
        if (!parsed) throw new AiUnavailableError("parse");
        if (!parsed.title && !parsed.tags?.length) throw new AiUnavailableError("empty-response");
        return parsed;
    }

    /** AI 生成草稿：需要正文出域权限（描述文本同样出域）。 */
    async draft(description: string, signal?: AbortSignal): Promise<string> {
        return this.complete(buildDraftPrompt(description), true, description, signal);
    }

    /** 调用时变换：需要正文出域权限。返回预览文本，绝不回写。 */
    async transform(kind: TransformKind, content: string, signal?: AbortSignal): Promise<string> {
        return this.complete(buildTransformPrompt(kind, content), true, content, signal);
    }

    /** 自定义变换（F7）：指令来自用户设置；需要正文出域权限（complete 的 needContent 门禁同内置） */
    async transformCustom(instruction: string, content: string, signal?: AbortSignal): Promise<string> {
        return this.complete(buildCustomTransformPrompt(instruction, content), true, content, signal);
    }

    /** 语义找条目：默认仅元数据清单出域（不含正文）。返回按相关度排序的条目引用。 */
    async semanticPick(query: string, entries: readonly SearchMetaEntry[], signal?: AbortSignal): Promise<SearchMetaEntry[]> {
        if (entries.length === 0) return [];
        const raw = await this.complete(buildSemanticPickPrompt(query, entries), false, undefined, signal);
        const picks = parseSemanticPick(raw, Math.min(entries.length, AI_MAX_META_ITEMS));
        return picks.map((idx) => entries[idx - 1]).filter((e): e is SearchMetaEntry => !!e);
    }

    /** 标签体检：仅标签清单出域；只给建议不自动改。少于 2 个标签直接短路。 */
    async tagAudit(tags: readonly string[], signal?: AbortSignal): Promise<TagAuditSuggestion[]> {
        if (tags.length < 2) return [];
        const raw = await this.complete(buildTagAuditPrompt(tags), false, undefined, signal);
        return parseTagAudit(raw);
    }

    /** AI 智能模板根据上下文展开 (Epoch 7 Phase 6) */
    async smartExpandTemplate(templateText: string, context?: TemplateExpansionContext, signal?: AbortSignal): Promise<string> {
        return aiSmartExpandTemplate(templateText, context, this.settings, signal);
    }

    /** AI 智能变体生成（中英双语、礼貌商务、极简要点） (Epoch 7 Phase 6) */
    async generateSnippetVariants(title: string, content: string, signal?: AbortSignal): Promise<SnippetVariant[]> {
        return aiGenerateSnippetVariants(title, content, this.settings, signal);
    }
}

export interface TemplateExpansionContext {
    before?: string;
    after?: string;
    docTitle?: string;
}

export interface SnippetVariant {
    type: "bilingual" | "business" | "concise";
    label: string;
    titleSuffix: string;
    content: string;
}

/**
 * 模版根据上下文智能展开与补全：展开复杂宏模版时，AI 根据当前光标前后文自动生成填充内容。
 */
export async function aiSmartExpandTemplate(
    templateText: string,
    context?: TemplateExpansionContext,
    settings: AiSettings = DEFAULT_AI_SETTINGS,
    signal?: AbortSignal,
): Promise<string> {
    assertAiContentAllowed(settings, templateText.length);
    if (signal?.aborted) throw new AiUnavailableError("cancelled");
    const fields = listAskFields(templateText);
    const prompt = [
        `你是文档智能助手。用户正在笔记中应用一个模板，请根据当前文档的上下文，推断并生成最合适的变量填充值。`,
        context?.docTitle ? `当前文档标题: ${context.docTitle}` : "",
        context?.before ? `光标前文: ${context.before.slice(-400)}` : "",
        context?.after ? `光标后文: ${context.after.slice(0, 400)}` : "",
        `待填充模板正文:`,
        templateText,
        fields.length > 0 ? `待填充变量清单: ${fields.map(f => f.name).join(", ")}` : "",
        `请直接返回填充后的完整模板内容，不要包含多余的分析或说明。`
    ].filter(Boolean).join("\n");

    try {
        const content = await requestCommonAiCompletion({
            messages: [
                { role: "system", content: "你是一个专业的高效写作与排版助手。严格按照用户的上下文对模板进行变量填充与展开，保持原有 Markdown 排版格式，直接输出结果。" },
                { role: "user", content: prompt }
            ],
            temperature: 0.3,
            signal,
        });
        return content.trim() || templateText;
    } catch (err) {
        if (isAiPolicyBlockedError(err)) throw err;
        if (signal?.aborted || getErrorProperty(err, "name") === "AbortError") {
            throw new AiUnavailableError("cancelled");
        }
        console.warn("[lvAi] 智能展开模板失败:", err);
        return templateText;
    }
}

/**
 * 模版变量根据上下文智能推断键值对映射。
 */
export async function aiSmartFillVariables(
    templateText: string,
    context?: TemplateExpansionContext,
    settings: AiSettings = DEFAULT_AI_SETTINGS,
): Promise<Record<string, string>> {
    assertAiContentAllowed(settings, templateText.length);
    const fields = listAskFields(templateText);
    if (fields.length === 0) return {};
    const prompt = [
        `根据文档上下文，为以下模板中的变量生成合理的填充值。以严格的 JSON 键值对格式输出，不要有额外文本。`,
        context?.docTitle ? `文档标题: ${context.docTitle}` : "",
        context?.before ? `光标前文: ${context.before.slice(-400)}` : "",
        `模板变量: ${fields.map(f => f.name).join(", ")}`,
        `模板正文:`,
        templateText
    ].filter(Boolean).join("\n");

    try {
        const content = await requestCommonAiCompletion({
            messages: [
                { role: "system", content: "你是一个智能表单变量分析助手。分析上下文并只输出形如 {\"varName\": \"value\"} 的 JSON 键值对。" },
                { role: "user", content: prompt }
            ],
            temperature: 0.2,
        });
        const jsonStr = content.match(/\{[\s\S]*\}/)?.[0];
        if (jsonStr) {
            return JSON.parse(jsonStr);
        }
    } catch (err) {
        if (isAiPolicyBlockedError(err)) throw err;
        console.warn("[lvAi] 智能填充变量失败:", err);
    }
    return {};
}

/**
 * 常用片段智能变体生成：对某个常用片段，一键由 AI 生成中英双语版、礼貌商务版、极简要点版。
 */
export async function aiGenerateSnippetVariants(
    title: string,
    content: string,
    settings: AiSettings = DEFAULT_AI_SETTINGS,
    signal?: AbortSignal,
): Promise<SnippetVariant[]> {
    assertAiContentAllowed(settings, content.length);
    if (signal?.aborted) throw new AiUnavailableError("cancelled");
    const prompt = [
        `请为常用文本片段「${title}」生成 3 个不同语气的变体版本：`,
        `1. bilingual: 中英双语对照版（保留中文并在每段后附上优雅英文对照）`,
        `2. business: 礼貌商务版（适合工作邮件、商务沟通，得体委婉专业）`,
        `3. concise: 极简要点版（提炼关键信息为简练要点或无序列表）`,
        ``,
        `原文内容：`,
        content,
        ``,
        `请严格输出 JSON 格式（不要包含任何其他文字或标记）：`,
        `{`,
        `  "bilingual": "中英双语版正文内容",`,
        `  "business": "礼貌商务版正文内容",`,
        `  "concise": "极简要点版正文内容"`,
        `}`
    ].join("\n");

    let text: string;
    try {
        text = await requestCommonAiCompletion({
            messages: [
                { role: "system", content: "你是一个专业的文本重构与文案润色大师。严格按要求的格式输出三个语气的变体 JSON。" },
                { role: "user", content: prompt }
            ],
            temperature: 0.4,
            signal,
        });
    } catch (err) {
        if (isAiPolicyBlockedError(err)) throw err;
        if (signal?.aborted || getErrorProperty(err, "name") === "AbortError") {
            throw new AiUnavailableError("cancelled");
        }
        throw err;
    }

    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
        throw new Error("AI 变体响应格式解析失败");
    }
    let parsed: any;
    try {
        parsed = JSON.parse(jsonMatch[0]);
    } catch {
        throw new Error("AI 变体响应格式解析失败");
    }
    return [
        { type: "bilingual", label: "中英双语版", titleSuffix: " (中英双语版)", content: String(parsed.bilingual || "") },
        { type: "business", label: "礼貌商务版", titleSuffix: " (礼貌商务版)", content: String(parsed.business || "") },
        { type: "concise", label: "极简要点版", titleSuffix: " (极简要点版)", content: String(parsed.concise || "") },
    ];
}
