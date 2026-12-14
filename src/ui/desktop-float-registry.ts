// 桌面浮窗的共享状态：主包只保留插件卸载时的同步关闭入口，
// 浮窗 HTML 模板与打开逻辑随搜索对话框懒分包加载，避免首屏携带整段模板。
// 状态放在主包，保证卸载时即使懒分包尚未加载也能同步关闭所有已打开窗口。

export interface DesktopFloatState {
    windows: Set<any>;
    handle: any;
    win: any;
}

export const desktopFloatState: DesktopFloatState = {
    windows: new Set<any>(),
    handle: null,
    win: null,
};

export function closeAllDesktopFloatWindows(): void {
    desktopFloatState.handle = null;
    desktopFloatState.win = null;
    for (const win of Array.from(desktopFloatState.windows)) {
        desktopFloatState.windows.delete(win);
        try {
            if (typeof win?.isDestroyed === "function" && win.isDestroyed()) continue;
            if (typeof win?.close === "function") win.close();
            else if (typeof win?.destroy === "function") win.destroy();
        } catch {
            // ignore
        }
    }
}
