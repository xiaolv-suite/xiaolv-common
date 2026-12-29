// 行内字符击键静默自展开引擎（CAND-030 / TODO-FEAT-025）
// 对标 Espanso / TextExpander 工业标准：
// 纯函数、零副作用、纯内存匹配。用户在编辑器键入以特定前导符开头的简码时自动识别替换。

import { isImeComposing } from "../libs/core/lv-ime";

export interface ExpansionDictionaryItem {
    /** 触发简码（如 ":sjh"、";phone"、":tax"） */
    trigger: string;
    item: {
        id: string;
        title: string;
        content?: string;
        markdown?: string;
        varCount?: number;
    };
}

export interface ExpansionMatchResult {
    trigger: string;
    item: ExpansionDictionaryItem["item"];
    /** 匹配的字符长度（用于在编辑器中精确回退删除多少个字符） */
    matchLength: number;
}

/** 规范的自展开前导安全前缀字符 */
export const EXPANSION_LEAD_CHARS = new Set([":", ";", ",", "/"]);

/**
 * 纯函数：根据当前击键缓冲区，在简码字典中寻找末尾精准命中的自展开条目
 * @param buffer 当前键盘输入缓冲区（只保留最近几十个字符）
 * @param dictionary 简码映射字典
 */
export function findExpansionMatch(
    buffer: string,
    dictionary: readonly ExpansionDictionaryItem[]
): ExpansionMatchResult | null {
    if (!buffer || dictionary.length === 0) return null;

    // 优先寻找长简码匹配（最长前缀优先，避免短简码误伤长简码）
    const sortedDict = [...dictionary].sort((a, b) => b.trigger.length - a.trigger.length);

    for (const entry of sortedDict) {
        const trig = entry.trigger.trim();
        if (!trig || trig.length < 2) continue;

        // 检查缓冲区是否以该简码严格结尾（大小写不敏感匹配）
        if (buffer.toLowerCase().endsWith(trig.toLowerCase())) {
            return {
                trigger: trig,
                item: entry.item,
                matchLength: trig.length,
            };
        }
    }

    return null;
}

/**
 * 纯函数：击键缓冲区清洗与容量收缩
 * 遇到换行或超出上限（32 字符）时自动截取安全末尾，保证高效内存占用
 */
export function cleanExpansionBuffer(buffer: string, maxLen = 32): string {
    if (!buffer) return "";
    // 遇到换行符重置缓冲区
    const lastNewlineIdx = Math.max(buffer.lastIndexOf("\n"), buffer.lastIndexOf("\r"));
    const activeSlice = lastNewlineIdx >= 0 ? buffer.slice(lastNewlineIdx + 1) : buffer;
    if (activeSlice.length > maxLen) {
        return activeSlice.slice(-maxLen);
    }
    return activeSlice;
}

/**
 * 纯函数：判断键盘事件是否处于 IME 输入法组合态（中文/日韩组词未上屏时必须让路，严禁抢插）
 */
export function isImeComposingEvent(ev: {isComposing?: boolean; keyCode?: number; which?: number; key?: string} | null | undefined): boolean {
    return isImeComposing(ev);
}

export interface MinimalElementLike {
    tagName?: string;
    closest?: (selector: string) => unknown;
}

const RESTRICTED_EDITOR_SELECTOR = [
    ".code-block",
    '[data-type="NodeCodeBlock"]',
    "pre",
    "code",
    '[data-subtype="code"]',
    '[data-type="NodeMathBlock"]',
    '[data-type="inline-math"]',
    '.render-node[data-subtype="math"]',
    ".katex",
    ".MathJax",
    ".b3-dialog",
    ".xlc-dialog",
].join(", ");

/**
 * 纯函数：仅检查焦点宿主元素本身是否落入显式禁触区（表单控件/代码块/数学公式/弹窗），
 * 不要求焦点元素（如 Protyle 外层 .protyle-wysiwyg）本身位于 [data-node-id] 内。
 */
export function isRestrictedHostElement(target: MinimalElementLike | null | undefined): boolean {
    if (!target || typeof target.closest !== "function") return false;
    const tag = (target.tagName ?? "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    return Boolean(target.closest(RESTRICTED_EDITOR_SELECTOR));
}

/**
 * 纯函数：判断选区光标宿主元素是否处于 Protyle 正文且不在代码块/数学公式/弹窗内（防误触）
 */
export function isInsideRestrictedEditorContext(target: MinimalElementLike | null | undefined): boolean {
    if (!target || typeof target.closest !== "function") return true;
    if (isRestrictedHostElement(target)) return true;
    // 必须位于思源 Protyle 编辑器可编辑块内
    const inProtyle = Boolean(target.closest('.protyle-wysiwyg [data-node-id] [contenteditable="true"]'));
    return !inProtyle;
}

/**
 * 检查同一行光标前文本是否处于未闭合的行内代码（`...`）或行内公式（$...$）中
 */
export function isInsideInlineCodeOrMathText(textBeforeCaret: string): boolean {
    if (!textBeforeCaret) return false;
    const lastNl = Math.max(textBeforeCaret.lastIndexOf("\n"), textBeforeCaret.lastIndexOf("\r"));
    const line = lastNl >= 0 ? textBeforeCaret.slice(lastNl + 1) : textBeforeCaret;

    let backticks = 0;
    let dollars = 0;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i]!;
        if (ch === "\\" && i + 1 < line.length) {
            i++;
            continue;
        }
        if (ch === "`") backticks++;
        else if (ch === "$") dollars++;
    }
    return (backticks % 2 === 1) || (dollars % 2 === 1);
}

/**
 * 边界安全的光标前 `:简码` 匹配器：
 * 1. 必须位于行首或空白符之后（排除 URL `https://`、时间 `12:30` 等拼接误触）
 * 2. 不能位于未闭合的行内代码 `` `...` `` 或行内公式 `$...$` 内
 * 3. 若多个条目绑定了同一 `:简码` 产生歧义，放弃自动展开以免插错
 */
export function matchInlineShortcodeAtCaret(
    textBeforeCaret: string,
    dictionary: readonly ExpansionDictionaryItem[],
): ExpansionMatchResult | null {
    if (!textBeforeCaret || dictionary.length === 0) return null;
    if (isInsideInlineCodeOrMathText(textBeforeCaret)) return null;

    const tail = cleanExpansionBuffer(textBeforeCaret, 48);
    const m = tail.match(/(?:^|\s)([:;；][a-zA-Z0-9_-]{1,32})$/);
    if (!m || !m[1]) return null;
    const token = m[1].replace(/^；/, ";").toLowerCase();

    let matchedEntry: ExpansionDictionaryItem | null = null;
    let matchCount = 0;
    for (const entry of dictionary) {
        const rawTrig = entry.trigger.trim().toLowerCase();
        const trig = rawTrig.startsWith("；") ? ";" + rawTrig.slice(1) : rawTrig;
        if (!trig || trig.length < 2) continue;
        if (trig === token) {
            matchCount++;
            if (matchCount === 1) matchedEntry = entry;
            else return null; // 同名简码歧义不抢插
        }
    }
    if (!matchedEntry) return null;
    return {
        trigger: matchedEntry.trigger.trim(),
        item: matchedEntry.item,
        matchLength: token.length,
    };
}
