// AI 助手服务：基于宿主思源「设置→人工智能」的配置（插件不读取/不存储任何密钥）。
// 端点（上游核实）：POST /api/ai/chatGPT {msg} → data:string（一次性补全）；
//                  POST /ai/listModels {} → 已配置模型清单（可用性预检）。
// 硬边界（docs/positioning.md §四）：
//  - 默认关（aiEnabled）；正文出域须 aiShareContent 显式开启
//  - prompt 版本化（可审计）；自包含（不依赖/不清除内核会话缓存）
//  - 空响应=失败（上游吞错为空串，model/ai.go L75-78），绝不拿假结果兜底
//  - AI 结果永不回写来源块
import {LIMITS} from "../constants";
import {formatAiError as formatAiErrorBase, getErrorProperty} from "../model/errors";
import {listAskFields} from "../model/variables";
import {assertLvAiChannelAllowed, lvAi, resolveLvAiDestinationLabel} from "../libs/lv-notice-kit";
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

export function resolveCommonAiDestination(mode: "siyuan" | "external" = "external"): LvAiDestinationInfo {
    if (mode === "siyuan") {
        return resolveLvAiDestinationLabel({channel: "siyuan", endpoint: "/api/ai/chatGPT"});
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

    /** 可用性预检：未启用 → disabled；模型清单为空 → not-configured；预检失败视为未配置（上游吞错）。 */
    async preflight(): Promise<{ok: true} | {ok: false; reason: "disabled" | "not-configured" | "transport"}> {
        if (!this.settings.enabled) return {ok: false, reason: "disabled"};
        assertLvAiChannelAllowed({
            pluginId: "xiaolv-common",
            source: "小驴常用",
            channel: "siyuan",
            endpoint: "/api/ai/listModels",
        });
        try {
            const models = await this.transport.request<Array<unknown>>("listModels", {});
            return Array.isArray(models) && models.length > 0 ? {ok: true} : {ok: false, reason: "not-configured"};
        } catch {
            return {ok: false, reason: "not-configured"};
        }
    }

    private async complete(prompt: string, needContentPermission: boolean, content?: string, signal?: AbortSignal): Promise<string> {
        if (!this.settings.enabled) throw new AiUnavailableError("disabled");
        if (needContentPermission && !this.settings.shareContent) throw new AiUnavailableError("content-not-allowed");
        if (needContentPermission && content && content.length > AI_MAX_CONTENT_CHARS) {
            // 与 prompt 截断阈值统一：不再存在「>4000 字静默截断出域」的诚实性盲区（R138）
            throw new AiUnavailableError("content-too-long");
        }
        if (signal?.aborted) throw new AiUnavailableError("cancelled");
        const dest = assertCommonExternalAiAllowed();
        let raw: unknown;
        try {
            const res = await lvAi.chat({
                source: "小驴常用",
                expectedOrigin: dest.origin || undefined,
                messages: [{role: "user", content: prompt}],
                signal,
            } as Parameters<typeof lvAi.chat>[0] & {expectedOrigin?: string});
            raw = res?.content;
        } catch (err) {
            if (isAiPolicyBlockedError(err)) throw err;
            if (
                signal?.aborted
                || getErrorProperty(err, "kind") === "cancelled"
                || getErrorProperty(err, "name") === "KernelCancelledError"
                || getErrorProperty(err, "name") === "AbortError"
            ) {
                throw new AiUnavailableError("cancelled");
            }
            const errMsg = String(getErrorProperty(err, "message") ?? "");
            if (getErrorProperty(err, "name") === "KernelTimeoutError" || /timeout|timed out/i.test(errMsg)) {
                throw new AiUnavailableError("timeout");
            }
            if (errMsg.includes("未配置")) {
                throw new AiUnavailableError("not-configured");
            }
            throw new AiUnavailableError("transport");
        }
        if (signal?.aborted) throw new AiUnavailableError("cancelled");
        if (typeof raw !== "string" || raw.trim().length === 0) {
            throw new AiUnavailableError("empty-response");
        }
        return raw.trim();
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
    const dest = assertCommonExternalAiAllowed();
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
        const res = await lvAi.chat({
            source: "小驴常用",
            expectedOrigin: dest.origin || undefined,
            messages: [
                { role: "system", content: "你是一个专业的高效写作与排版助手。严格按照用户的上下文对模板进行变量填充与展开，保持原有 Markdown 排版格式，直接输出结果。" },
                { role: "user", content: prompt }
            ],
            temperature: 0.3,
            signal,
        } as Parameters<typeof lvAi.chat>[0] & {expectedOrigin?: string});
        return res.content.trim() || templateText;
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
    const dest = assertCommonExternalAiAllowed();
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
        const res = await lvAi.chat({
            source: "小驴常用",
            expectedOrigin: dest.origin || undefined,
            messages: [
                { role: "system", content: "你是一个智能表单变量分析助手。分析上下文并只输出形如 {\"varName\": \"value\"} 的 JSON 键值对。" },
                { role: "user", content: prompt }
            ],
            temperature: 0.2
        } as Parameters<typeof lvAi.chat>[0] & {expectedOrigin?: string});
        const jsonStr = res.content.match(/\{[\s\S]*\}/)?.[0];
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
    const dest = assertCommonExternalAiAllowed();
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

    let res;
    try {
        res = await lvAi.chat({
            source: "小驴常用",
            expectedOrigin: dest.origin || undefined,
            messages: [
                { role: "system", content: "你是一个专业的文本重构与文案润色大师。严格按要求的格式输出三个语气的变体 JSON。" },
                { role: "user", content: prompt }
            ],
            temperature: 0.4,
            signal,
        } as Parameters<typeof lvAi.chat>[0] & {expectedOrigin?: string});
    } catch (err) {
        if (isAiPolicyBlockedError(err)) throw err;
        if (signal?.aborted || getErrorProperty(err, "name") === "AbortError") {
            throw new AiUnavailableError("cancelled");
        }
        throw err;
    }

    const jsonMatch = res.content.match(/\{[\s\S]*\}/);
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
