// 常用命令注册器（CommandsSetup · S10）
import {outputNextPasteQueueItem} from "./paste-queue";
import type {XiaolvCommonPluginContext} from "./plugin-context";
import {
    DEFAULT_COMMAND_HOTKEYS,
    appendCommandHotkeyHint,
    getCommandHotkeyLabel,
    syncRegisteredCommandHotkeys,
    type RegisteredCommandHotkey,
} from "../model/command-hotkeys";

type PluginCommand = Parameters<XiaolvCommonPluginContext["addCommand"]>[0];

export function setupPluginCommands(plugin: XiaolvCommonPluginContext): void {
    const registered: RegisteredCommandHotkey[] = [];
    const add = (command: PluginCommand): void => {
        registered.push(command as RegisteredCommandHotkey);
        plugin.addCommand(command);
    };

    add({
        langKey: "open",
        langText: plugin.i18nFn()("openSearch"),
        hotkey: DEFAULT_COMMAND_HOTKEYS.open,
        callback: () => plugin.openSearch(),
    });
    add({
        langKey: "globalQuickMini",
        globalCallback: () => plugin.handleGlobalQuickMini(),
        callback: () => plugin.handleGlobalQuickMini(),
    });
    add({
        langKey: "toggleDock",
        callback: () => {
            if (plugin.host?.isMobile?.()) {
                const openHint = getCommandHotkeyLabel("open");
                plugin.notify("info", `移动端模式暂不支持侧边栏，请使用 ${openHint || "…"} 呼出搜索面板`);
                return;
            }
            const dockBtn = typeof document !== "undefined"
                ? document.querySelector<HTMLElement>('[data-type$="xiaolv-common-dock"]')
                : null;
            if (dockBtn) {
                dockBtn.click();
            } else {
                plugin.notify("info", "侧边栏按钮未在当前布局显示，请在右侧面板栏或外观设置中启用「小驴常用」Dock");
            }
        },
    });
    add({
        langKey: "pasteQueueNext",
        callback: async () => {
            const result = await outputNextPasteQueueItem(plugin.host);
            if (result.reason === "empty") {
                plugin.notify("info", plugin.i18nFn()("pasteQueueEmpty"));
                return;
            }
            if (!result.ok) {
                if (result.reason !== "busy") plugin.notify("error", result.reason === "queue-changed"
                    ? "输出期间队列已变化，请核实已输出内容；没有移除新队首。"
                    : "输出失败，条目仍在队首，请核实编辑器或剪贴板后重试。");
                return;
            }
            plugin.notify("info", plugin.i18nFn()("pasteQueuePopped", result.item!.title, String(result.remaining)));
        },
    });
    add({
        langKey: "surroundSelection",
        callback: () => {
            const sel = typeof window !== "undefined" ? window.getSelection()?.toString().trim() : "";
            if (!sel) {
                plugin.notify("info", plugin.i18nFn()("surroundNoSelection"));
                return;
            }
            plugin.openSearch(undefined, undefined, sel);
        },
    });
    add({
        langKey: "saveSelection",
        callback: () => void plugin.captureCoordinator.saveSelection(),
    });
    add({
        langKey: "saveClipboard",
        callback: () => void plugin.captureCoordinator.captureFromClipboard(),
    });
    add({
        langKey: "quickCapture",
        langText: appendCommandHotkeyHint(plugin.i18nFn()("quickCapture"), "quickCapture"),
        hotkey: DEFAULT_COMMAND_HOTKEYS.quickCapture,
        callback: () => void plugin.captureCoordinator.quickCaptureFromClipboard(),
    });
    add({
        langKey: "newItem",
        callback: () => void plugin.captureCoordinator.newManual(),
    });
    add({
        langKey: "captureBlock",
        hotkey: DEFAULT_COMMAND_HOTKEYS.captureBlock,
        callback: () => void plugin.captureCoordinator.captureCurrentBlock(),
    });
    add({
        langKey: "captureDoc",
        callback: () => void plugin.captureCoordinator.captureCurrentDoc(),
    });
    add({
        langKey: "insertCmd",
        callback: () => plugin.openSearch(undefined, undefined, undefined, "insert"),
    });
    add({
        langKey: "copyCmd",
        callback: () => plugin.openSearch(undefined, undefined, undefined, "copy"),
    });
    add({
        langKey: "openSourceCmd",
        callback: () => plugin.openSearch(undefined, undefined, undefined, "openSource"),
    });
    add({
        langKey: "openClipboardHistory",
        callback: () => plugin.openSearch(undefined, undefined, undefined, undefined, "clipboard"),
    });
    add({
        langKey: "discoverCurrentDocument",
        callback: () => plugin.openDiscoveryForCurrentDocument(),
    });
    add({
        langKey: "discoverCurrentNotebook",
        callback: () => plugin.openDiscoveryForCurrentDocument("notebook"),
    });
    add({
        langKey: "openLibraryDoc",
        callback: () => {
            plugin.openLibraryDocument();
        },
    });

    // 提示文案只读取这里真实注册的 hotkey，未绑定的命令不会继续展示已移除的快捷键。
    syncRegisteredCommandHotkeys(registered);
}
