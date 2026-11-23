// 常用命令注册器（CommandsSetup · S10）
export function setupPluginCommands(plugin: any): void {
    const cmds: Array<[string, string | undefined, () => void]> = [
        ["openSearch", "⌥⇧A", () => plugin.openSearch()],
        ["saveSelection", "⌥⇧S", () => void plugin.captureCoordinator.saveSelection()],
        ["captureClipboard", "⌥⇧C", () => void plugin.captureCoordinator.captureFromClipboard()],
        ["quickCapture", "⌥⇧V", () => void plugin.captureCoordinator.quickCaptureFromClipboard()],
        ["newManual", undefined, () => void plugin.captureCoordinator.newManual()],
        ["openClipboardHistory", "⌥⇧H", () => plugin.openSearch(undefined, undefined, undefined, undefined, "clipboard")],
        ["discoverCurrentDocument", undefined, () => plugin.openDiscoveryForCurrentDocument()],
        ["discoverCurrentNotebook", undefined, () => plugin.openDiscoveryForCurrentDocument("notebook")],
        ["openLibraryDoc", undefined, () => { plugin.openLibraryDocument(); }],
    ];
    for (const [langKey, hotkey, callback] of cmds) {
        plugin.addCommand({langKey, hotkey, callback});
    }
}
