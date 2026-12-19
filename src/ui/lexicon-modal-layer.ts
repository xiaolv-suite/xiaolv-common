// 词库模态动态层级与全生态浮层栈接入（X-02）：
// 不再用固定 z-index 4000 压过系统确认框；打开时按宿主 window.siyuan.zIndex 计算，
// 上限 1349 低于 lv-kit 确认框 1350，并写回宿主 zIndex 让后续原生对话框排在其上。
import {lvSurfaceStack} from "../libs/lv-notice-kit";

export const LEXICON_MODAL_Z_BASE = 1300;
export const LEXICON_MODAL_Z_MAX = 1349;

/** 纯函数：词库模态动态层级（无宿主时回落 1300；宿主更高时 +1；永不达到确认框 1350） */
export function resolveLexiconModalZIndex(hostZIndex: unknown): number {
    const host = typeof hostZIndex === "number" && Number.isFinite(hostZIndex)
        ? Math.floor(hostZIndex)
        : 0;
    const next = host > 0 ? Math.max(LEXICON_MODAL_Z_BASE, host + 1) : LEXICON_MODAL_Z_BASE;
    return Math.min(LEXICON_MODAL_Z_MAX, next);
}

/**
 * 挂载词库模态到动态层级 + lvSurfaceStack：
 * - 写入 overlay.style.zIndex 并预留宿主 zIndex；
 * - 注册为 modal 级 surface，Esc 经栈仲裁只关最顶层词库模态，不穿透父面板；
 * - 返回释放函数，关闭时调用。
 */
export function applyLexiconModalLayer(
    overlay: HTMLElement,
    options: {idPrefix?: string; onDismiss: () => void},
): () => void {
    const host: any = typeof window !== "undefined" ? (window as any).siyuan : null;
    const prevHostZIndex: unknown = host && typeof host === "object" ? host.zIndex : undefined;
    const z = resolveLexiconModalZIndex(prevHostZIndex);
    overlay.style.zIndex = String(z);
    let hostZIndexRaised = false;
    try {
        if (host && typeof host === "object" && !(Number(host.zIndex) >= z)) {
            host.zIndex = z;
            hostZIndexRaised = true;
        }
    } catch { /* 宿主对象只读时仅使用已计算的内联层级 */ }
    let released = false;
    const id = `${options.idPrefix || "xlc-lexicon-modal"}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const unregister = lvSurfaceStack.push({
        id,
        type: "dialog",
        layer: "modal",
        dismiss: () => {
            options.onDismiss();
            return true;
        },
    });
    return () => {
        if (released) return;
        released = true;
        unregister();
        // 常用-2（doc#195）：关闭时归还打开前记录的宿主 zIndex，避免单向抬升导致后续原生 Dialog/通知层级漂移；
        // 若打开期间外部已继续抬高宿主 zIndex（与本次写入值不同），保持外部更高值不向下覆盖。
        try {
            if (hostZIndexRaised && host && typeof host === "object" && Number(host.zIndex) === z) {
                if (prevHostZIndex === undefined) delete host.zIndex;
                else host.zIndex = prevHostZIndex;
            }
        } catch { /* 宿主只读时忽略 */ }
    };
}
