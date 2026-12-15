// 移动端二级弹窗软键盘视口守卫（设置/捕获表单/变量表单共用）：
// 兼容 Android adjustResize 与 iOS non-adjustResize，维护基线高度，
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
    let revealTimer: ReturnType<typeof setTimeout> | null = null;
    let revealRaf = 0;

    // 键盘收缩后把当前聚焦的输入控件滚入可视区（并为底部 sticky 操作栏留出空间）。
    const revealFocused = (): void => {
        if (cleaned || typeof document === "undefined") return;
        const active = document.activeElement as HTMLElement | null;
        if (!active || !dialogElement.contains(active)) return;
        const tag = active.tagName;
        if (!(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || active.isContentEditable)) return;
        let scroller: HTMLElement | null = active.parentElement;
        while (scroller && scroller !== dialogElement) {
            const cs = getComputedStyle(scroller);
            if (/(auto|scroll)/.test(cs.overflowY) && scroller.scrollHeight > scroller.clientHeight + 2) break;
            scroller = scroller.parentElement;
        }
        if (!scroller || scroller === dialogElement) return;
        const scRect = scroller.getBoundingClientRect();
        const activeRect = active.getBoundingClientRect();
        let reserveBottom = 0;
        const actions = dialogElement.querySelector<HTMLElement>(".xlc-form-actions, .xlc-varform-foot");
        if (actions && !actions.contains(active)) {
            const actionsRect = actions.getBoundingClientRect();
            if (actionsRect.height > 0 && actionsRect.bottom <= scRect.bottom + 4 && actionsRect.top >= scRect.top) {
                reserveBottom = scRect.bottom - actionsRect.top + 8;
            }
        }
        const visibleBottom = scRect.bottom - reserveBottom;
        const visibleTop = scRect.top + 8;
        let delta = 0;
        if (activeRect.bottom > visibleBottom) delta = activeRect.bottom - visibleBottom + 4;
        else if (activeRect.top < visibleTop) delta = activeRect.top - visibleTop - 4;
        if (Math.abs(delta) > 1) scroller.scrollTop += delta;
    };
    const scheduleReveal = (): void => {
        if (cleaned) return;
        if (revealTimer) clearTimeout(revealTimer);
        revealTimer = setTimeout(() => {
            revealTimer = null;
            revealFocused();
        }, 60);
        if (typeof requestAnimationFrame === "function") {
            if (revealRaf) cancelAnimationFrame(revealRaf);
            revealRaf = requestAnimationFrame(() => {
                revealRaf = 0;
                revealFocused();
            });
        }
    };
    const onFocusIn = (): void => {
        scheduleReveal();
    };
    const cleanup = (): void => {
        if (cleaned) return;
        cleaned = true;
        if (revealTimer) clearTimeout(revealTimer);
        revealTimer = null;
        if (revealRaf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(revealRaf);
        revealRaf = 0;
        vv.removeEventListener("resize", syncKeyboardViewport);
        vv.removeEventListener("scroll", syncKeyboardViewport);
        window.removeEventListener("resize", syncKeyboardViewport);
        if (typeof dialogElement.removeEventListener === "function") {
            dialogElement.removeEventListener("focusin", onFocusIn);
        }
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
            scheduleReveal();
        }
    };
    syncKeyboardViewport();
    vv.addEventListener("resize", syncKeyboardViewport);
    vv.addEventListener("scroll", syncKeyboardViewport, {passive: true});
    window.addEventListener("resize", syncKeyboardViewport, {passive: true});
    if (typeof dialogElement.addEventListener === "function") {
        dialogElement.addEventListener("focusin", onFocusIn);
    }
    mobileKeyboardCleanups.set(dialogElement, cleanup);
    return cleanup;
}
