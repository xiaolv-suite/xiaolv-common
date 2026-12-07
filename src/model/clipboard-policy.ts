/** 打开常用主界面时是否自动读取剪贴板；只有显式 false 才跳过。 */
export function shouldAutoReadClipboardOnOpen(autoRead: boolean | undefined): boolean {
    return autoRead !== false;
}
