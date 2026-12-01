// 可选 Protyle 行内 :简码 轻量展开服务（默认关闭，按需开启）
// 严格遵守：IME 组合态让路（isComposing / keyCode === 229 / compositionstart-end）、代码块与数学公式内禁触、零 DOM 属性注入。
import {IDisposable} from "../model/disposer";
import {
    ExpansionDictionaryItem,
    ExpansionMatchResult,
    isImeComposingEvent,
    isInsideRestrictedEditorContext,
    isRestrictedHostElement,
    matchInlineShortcodeAtCaret,
} from "../model/expansion";

export interface InlineExpansionControls {
    commitTokenRemoval: () => boolean;
    deferTokenRemoval: () => void;
    restoreToken: () => void;
    getCollapsedCaretRange?: () => Range | null;
}

export interface InlineShortcodeExpanderOptions {
    isEnabled: () => boolean;
    getDictionary: () => ExpansionDictionaryItem[];
    onTriggerExpand: (match: ExpansionMatchResult, controls?: InlineExpansionControls) => Promise<boolean> | boolean;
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
    const hostEl = container.nodeType === 1 ? (container as HTMLElement) : container.parentElement;
    if (!hostEl || isInsideRestrictedEditorContext(hostEl)) return null;
    const editableEl = hostEl.closest?.('.protyle-wysiwyg [data-node-id] [contenteditable="true"]') as HTMLElement | null;
    if (!editableEl) return null;

    // 优先提取同一可编辑块内从块起点到光标处的文本（支持多文本节点与 Element 落点）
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
        if (container.nodeType === 3 /* TEXT_NODE */) {
            const text = container.textContent ?? "";
            const offset = Math.max(0, Math.min(range.startOffset, text.length));
            return {
                textBefore: text.slice(Math.max(0, offset - 48), offset),
                editableEl,
                range,
            };
        }
        return null;
    }
}

function removeTokenBeforeCaret(
    range: Range,
    matchLength: number,
    editableEl: HTMLElement,
): {ok: true; caretRange: Range; restore: (triggerText: string) => void} | {ok: false} {
    if (matchLength <= 0 || typeof document === "undefined" || typeof window === "undefined") return {ok: false};
    try {
        const container = range.startContainer;
        if (container.nodeType === 3 /* TEXT_NODE */ && range.startOffset >= matchLength) {
            const offset = range.startOffset;
            const startOff = offset - matchLength;
            const delRange = document.createRange();
            delRange.setStart(container, startOff);
            delRange.setEnd(container, offset);
            delRange.deleteContents();
            delRange.collapse(true);
            const sel = window.getSelection?.();
            if (sel) {
                sel.removeAllRanges();
                sel.addRange(delRange);
            }
            let restored = false;
            return {
                ok: true,
                caretRange: delRange.cloneRange(),
                restore: (triggerText: string) => {
                    if (restored || !triggerText) return;
                    restored = true;
                    try {
                        const text = container.textContent ?? "";
                        const safePos = Math.max(0, Math.min(startOff, text.length));
                        container.textContent = text.slice(0, safePos) + triggerText + text.slice(safePos);
                        const r = document.createRange();
                        r.setStart(container, safePos + triggerText.length);
                        r.setEnd(container, safePos + triggerText.length);
                        const s = window.getSelection?.();
                        if (s) {
                            s.removeAllRanges();
                            s.addRange(r);
                        }
                    } catch {}
                },
            };
        }

        // 兼容 Element 选区落点或跨多个 Text 节点的情况：沿可编辑块内文本节点回溯删除精确字符数
        if (typeof document.createTreeWalker === "function") {
            const walker = document.createTreeWalker(editableEl, 4 /* NodeFilter.SHOW_TEXT */);
            const preRange = document.createRange();
            preRange.selectNodeContents(editableEl);
            preRange.setEnd(range.startContainer, range.startOffset);

            const segments: Array<{node: Text; startOffset: number; endOffset: number}> = [];
            let node: Node | null;
            while ((node = walker.nextNode()) !== null) {
                const textNode = node as Text;
                const len = textNode.textContent?.length ?? 0;
                if (len === 0) continue;
                const cmpStart = preRange.comparePoint(textNode, 0);
                if (cmpStart > 0) break;
                const cmpEnd = preRange.comparePoint(textNode, len);
                const endOffset = cmpEnd <= 0 ? len : (textNode === range.startContainer ? range.startOffset : 0);
                if (endOffset > 0) {
                    segments.push({node: textNode, startOffset: 0, endOffset});
                }
                if (cmpEnd >= 0) break;
            }

            let remaining = matchLength;
            let caretRange: Range | null = null;
            for (let i = segments.length - 1; i >= 0 && remaining > 0; i--) {
                const seg = segments[i]!;
                const take = Math.min(remaining, seg.endOffset);
                const delStart = seg.endOffset - take;
                const delRange = document.createRange();
                delRange.setStart(seg.node, delStart);
                delRange.setEnd(seg.node, seg.endOffset);
                delRange.deleteContents();
                delRange.collapse(true);
                caretRange = delRange;
                remaining -= take;
            }
            if (remaining === 0 && caretRange) {
                const sel = window.getSelection?.();
                if (sel) {
                    sel.removeAllRanges();
                    sel.addRange(caretRange);
                }
                let restored = false;
                const savedCaret = caretRange;
                return {
                    ok: true,
                    caretRange: caretRange.cloneRange(),
                    restore: (triggerText: string) => {
                        if (restored || !triggerText) return;
                        restored = true;
                        try {
                            const txtNode = document.createTextNode(triggerText);
                            savedCaret.insertNode(txtNode);
                            const r = document.createRange();
                            r.setStart(txtNode, triggerText.length);
                            r.setEnd(txtNode, triggerText.length);
                            const s = window.getSelection?.();
                            if (s) {
                                s.removeAllRanges();
                                s.addRange(r);
                            }
                        } catch {}
                    },
                };
            }
        }
    } catch {}
    return {ok: false};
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
            if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
            if (ev.key !== " " && ev.key !== "Tab") return;

            const activeEl = document.activeElement as HTMLElement | null;
            if (activeEl && isRestrictedHostElement(activeEl)) return;

            const caretCtx = getCaretTextBeforeInEditable();
            if (!caretCtx) return;

            const dict = this.options.getDictionary();
            if (!dict || dict.length === 0) return;

            const match = matchInlineShortcodeAtCaret(caretCtx.textBefore, dict);
            if (!match) return;

            ev.preventDefault();
            ev.stopPropagation();

            let deferred = false;
            let tokenCommitted = false;
            let restoreFn: ((triggerText: string) => void) | null = null;
            let collapsedCaretRange: Range | null = null;
            const controls: InlineExpansionControls = {
                commitTokenRemoval: () => {
                    if (tokenCommitted) return true;
                    const res = removeTokenBeforeCaret(caretCtx.range, match.matchLength, caretCtx.editableEl);
                    if (!res.ok) return false;
                    tokenCommitted = true;
                    restoreFn = res.restore;
                    collapsedCaretRange = res.caretRange;
                    return true;
                },
                deferTokenRemoval: () => {
                    deferred = true;
                },
                restoreToken: () => {
                    if (tokenCommitted && restoreFn) {
                        tokenCommitted = false;
                        collapsedCaretRange = null;
                        const fn = restoreFn;
                        restoreFn = null;
                        fn(match.trigger);
                    }
                },
                getCollapsedCaretRange: () => (collapsedCaretRange ? collapsedCaretRange.cloneRange() : null),
            };

            this.busy = true;
            void Promise.resolve(this.options.onTriggerExpand(match, controls)).then((ok) => {
                if (!deferred && !tokenCommitted && ok) {
                    controls.commitTokenRemoval();
                } else if (tokenCommitted && ok === false) {
                    controls.restoreToken();
                }
            }).catch(() => {
                controls.restoreToken();
            }).finally(() => {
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
