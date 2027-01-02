/** 误贴护栏（T-P2-12）：>20KB 或高敏内容禁止直接贴入常用主搜索框，纯函数、零副作用。 */
import {detectSensitiveClipboardContent} from "./clipboard-privacy";

export const PASTE_GUARD_MAX_BYTES = 20 * 1024;

export interface PasteGuardVerdict {
    blocked: boolean;
    reason?: "too-large" | "sensitive";
    bytes: number;
    label?: string;
}

export function evaluatePasteGuard(text: string, maxBytes = PASTE_GUARD_MAX_BYTES): PasteGuardVerdict {
    if (typeof text !== "string" || !text) return {blocked: false, bytes: 0};
    const bytes = typeof TextEncoder !== "undefined" ? new TextEncoder().encode(text).length : text.length;
    if (bytes > maxBytes) return {blocked: true, reason: "too-large", bytes};
    const sensitive = detectSensitiveClipboardContent(text);
    if (sensitive.sensitive) {
        return {blocked: true, reason: "sensitive", bytes, label: sensitive.label};
    }
    return {blocked: false, bytes};
}
