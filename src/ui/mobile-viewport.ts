// 移动端弹窗软键盘视口守卫（零依赖，供 dialog-dom 与词库等独立浮层共用）。
// 兼容 Android adjustResize 与 iOS non-adjustResize：维护历史基线高度，
// 动态写入 --lv-vv-h / --xlc-vv-h 并切换 lv-keyboard-open，返回解绑函数。

const mobileKeyboardCleanups = new WeakMap<HTMLElement, () => void>();

export function bindMobileKeyboardViewport(
    dialogElement: HTMLElement | null | undefined,
    options?: {
        container?: HTMLElement | null;
        onKeyboardOpen?: () => void;
    },
): () => void {
    if (typeof window === "undefined" || !window.visualViewport || !dialogElement) {
        return () => {};
    }
    const prevCleanup = mobileKeyboardCleanups.get(dialogElement);
    if (prevCleanup) {
        prevCleanup();
    }
    const vv = window.visualViewport;
    let lastWidth = window.innerWidth || 0;
    let baseHeight = Math.max(window.innerHeight || 0, Math.round(vv.height || 0));
    let cleaned = false;
    const cleanup = (): void => {
        if (cleaned) return;
        cleaned = true;
        vv.removeEventListener("resize", syncKeyboardViewport);
        vv.removeEventListener("scroll", syncKeyboardViewport);
        window.removeEventListener("resize", syncKeyboardViewport);
        if (mobileKeyboardCleanups.get(dialogElement) === cleanup) {
            mobileKeyboardCleanups.delete(dialogElement);
        }
    };
    const syncKeyboardViewport = (): void => {
        if (dialogElement.isConnected === false) {
            cleanup();
            return;
        }
        const currentWidth = window.innerWidth || 0;
        const currentInner = window.innerHeight || 0;
        const currentH = Math.round(vv.height || currentInner);
        if (Math.abs(currentWidth - lastWidth) > 80) {
            lastWidth = currentWidth;
            baseHeight = Math.max(currentInner, currentH);
        } else if (Math.max(currentInner, currentH) > baseHeight) {
            baseHeight = Math.max(currentInner, currentH);
        }
        if (currentH > 0) {
            dialogElement.style?.setProperty?.("--lv-vv-h", `${currentH}px`);
            dialogElement.style?.setProperty?.("--xlc-vv-h", `${currentH}px`);
            options?.container?.style?.setProperty?.("--lv-vv-h", `${currentH}px`);
            options?.container?.style?.setProperty?.("--xlc-vv-h", `${currentH}px`);
        }
        const keyboardOpen = Math.max(baseHeight, currentInner) - currentH > 110;
        dialogElement.classList?.toggle?.("lv-keyboard-open", keyboardOpen);
        options?.container?.classList?.toggle?.("lv-keyboard-open", keyboardOpen);
        if (keyboardOpen) {
            options?.onKeyboardOpen?.();
        }
    };
    syncKeyboardViewport();
    vv.addEventListener("resize", syncKeyboardViewport);
    vv.addEventListener("scroll", syncKeyboardViewport, {passive: true});
    window.addEventListener("resize", syncKeyboardViewport, {passive: true});
    mobileKeyboardCleanups.set(dialogElement, cleanup);
    return cleanup;
}
