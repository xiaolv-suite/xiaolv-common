// T-W3-09：clipboard-cleaner 按需懒分包。只有打开动作菜单、剪贴板清洗或剪贴板历史时才加载，
// 不再随主弹窗首包静态加载。
export type ClipboardTools = typeof import("../../model/clipboard-cleaner");

let clipboardToolsPromise: Promise<ClipboardTools> | null = null;

export function loadClipboardTools(): Promise<ClipboardTools> {
    clipboardToolsPromise ??= import(/* webpackChunkName: "clipboard-cleaner" */ "../../model/clipboard-cleaner");
    return clipboardToolsPromise;
}
