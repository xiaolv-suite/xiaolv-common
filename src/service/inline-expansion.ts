// 可选 Protyle 行内 :简码 轻量展开服务（默认关闭，按需开启）
// 严格遵守：IME 组合态让路（isComposing / keyCode === 229 / compositionstart-end）、代码块与数学公式内禁触、零 DOM 属性注入。
import {IDisposable} from "../model/disposer";
import {
    ExpansionDictionaryItem,
    ExpansionMatchResult,
    isImeComposingEvent,
    isInsideRestrictedEditorContext,
    matchInlineShortcodeAtCaret,
} from "../model/expansion";

export interface InlineShortcodeExpanderOptions {
    isEnabled: () => boolean;
    getDictionary: () => ExpansionDictionaryItem[];
    onTriggerExpand: (match: ExpansionMatchResult) => Promise<boolean> | boolean;
}

function getCaretTextBeforeInEditable(): {
    textBefore: string;
    editableEl: HTMLElement;
    range: Range;
} | null {
    if (typeof window === "undefined" || typeof document === "undefined") return null;
    const sel = window.getSelection?.();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    const container = range.startContainer;
    const hostEl = container instanceof HTMLElement ? container : container.parentElement;
    if (!hostEl || isInsideRestrictedEditorContext(hostEl)) return null;
    const editableEl = hostEl.closest?.('.protyle-wysiwyg [data-node-id] [contenteditable="true"]') as HTMLElement | null;
    if (!editableEl) return null;

    // 仅在同一可编辑块内提取光标前至多 48 字符，避免跨块污染
    if (container.nodeType === 3 /* TEXT_NODE */) {
        const text = container.textContent ?? "";
        const offset = Math.max(0, Math.min(range.startOffset, text.length));
        return {
            textBefore: text.slice(Math.max(0, offset - 48), offset),
            editableEl,
            range,
        };
    }

    try {
        const preRange = document.createRange();
        preRange.selectNodeContents(editableEl);
        preRange.setEnd(range.startContainer, range.startOffset);
        const full = preRange.toString();
        return {
            textBefore: full.slice(-48),
            editableEl,
            range,
        };
    } catch {
        return null;
    }
}

function removeTokenBeforeCaret(range: Range, matchLength: number): boolean {
    if (matchLength <= 0 || typeof document === "undefined" || typeof window === "undefined") return false;
    try {
        const container = range.startContainer;
        if (container.nodeType === 3 /* TEXT_NODE */) {
            const offset = range.startOffset;
            if (offset < matchLength) return false;
            const delRange = document.createRange();
            delRange.setStart(container, offset - matchLength);
            delRange.setEnd(container, offset);
            delRange.deleteContents();
            const sel = window.getSelection?.();
            if (sel) {
                sel.removeAllRanges();
                sel.addRange(delRange);
            }
            return true;
        }
    } catch {}
    return false;
}

export class InlineShortcodeExpander implements IDisposable {
    private disposed = false;
    private composing = false;
    private compositionEndedAt = 0;
    private busy = false;
    private cleanup: (() => void) | null = null;

    constructor(private readonly options: InlineShortcodeExpanderOptions) {}

    public start(): void {
        if (this.disposed || this.cleanup || typeof document === "undefined") return;

        const onCompositionStart = () => {
            this.composing = true;
        };
        const onCompositionEnd = () => {
            this.composing = false;
            this.compositionEndedAt = Date.now();
        };
        const onKeyDown = (ev: KeyboardEvent) => {
            if (this.disposed || this.busy || !this.options.isEnabled()) return;
            if (this.composing || isImeComposingEvent(ev)) return;
            if (Date.now() - this.compositionEndedAt < 40) return;
            if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
            if (ev.key !== " " && ev.key !== "Tab") return;

            const activeEl = document.activeElement as HTMLElement | null;
            if (activeEl && isInsideRestrictedEditorContext(activeEl)) return;

            const caretCtx = getCaretTextBeforeInEditable();
            if (!caretCtx) return;

            const dict = this.options.getDictionary();
            if (!dict || dict.length === 0) return;

            const match = matchInlineShortcodeAtCaret(caretCtx.textBefore, dict);
            if (!match) return;

            ev.preventDefault();
            ev.stopPropagation();

            const removed = removeTokenBeforeCaret(caretCtx.range, match.matchLength);
            if (!removed) return;

            this.busy = true;
            void Promise.resolve(this.options.onTriggerExpand(match)).finally(() => {
                this.busy = false;
            });
        };

        document.addEventListener("compositionstart", onCompositionStart, true);
        document.addEventListener("compositionend", onCompositionEnd, true);
        document.addEventListener("keydown", onKeyDown, true);

        this.cleanup = () => {
            document.removeEventListener("compositionstart", onCompositionStart, true);
            document.removeEventListener("compositionend", onCompositionEnd, true);
            document.removeEventListener("keydown", onKeyDown, true);
        };
    }

    public dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.cleanup?.();
        this.cleanup = null;
    }
}
