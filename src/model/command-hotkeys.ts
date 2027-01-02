// 命令默认热键单一真源（T-W2-11）：
// 1. 只保留 3 个高频默认热键，避免 ⌥⇧* 占用过多系统/应用快捷键；
// 2. 所有 UI 提示文案都从这里读取实际注册绑定，未绑定的命令不显示过期按键提示。
import {formatPlatformShortcut} from "./hotkeys";

export const DEFAULT_COMMAND_HOTKEYS = {
    open: "⌥⇧A",
    quickCapture: "⌥⇧V",
    /* T-P1-04：避开 Slashtype 等占用的 ⌥⇧S，改为 ⌥⇧⌘S；老用户已在思源 keymap 自配的按键由宿主保留，不被本插件覆盖。 */
    captureBlock: "⌥⇧⌘S",
} as const;


export type CommandHotkeyId = keyof typeof DEFAULT_COMMAND_HOTKEYS;

export interface RegisteredCommandHotkey {
    langKey?: string;
    hotkey?: string;
}

let activeCommandHotkeys: Record<string, string> = {...DEFAULT_COMMAND_HOTKEYS};

/** 由命令注册器在调用 addCommand 后同步真实注册结果；未带 hotkey 的命令会从提示表中移除。 */
export function syncRegisteredCommandHotkeys(commands: readonly RegisteredCommandHotkey[]): void {
    const next: Record<string, string> = {};
    for (const cmd of commands) {
        if (typeof cmd.langKey !== "string" || typeof cmd.hotkey !== "string") continue;
        const hotkey = cmd.hotkey.trim();
        if (cmd.langKey && hotkey) next[cmd.langKey] = hotkey;
    }
    activeCommandHotkeys = next;
}

/** 返回命令当前真实绑定的原始热键（如 "⌥⇧A"）；未绑定返回空串。 */
export function getCommandHotkey(langKey: string): string {
    return activeCommandHotkeys[langKey] ?? "";
}

/** 返回按当前平台格式化的命令热键（Windows/Linux: Alt + Shift + A；macOS: ⌥⇧A）。 */
export function getCommandHotkeyLabel(langKey: string, isApple?: boolean): string {
    const hotkey = getCommandHotkey(langKey);
    return hotkey ? formatPlatformShortcut(hotkey, isApple) : "";
}

/** 若命令当前有绑定，则在标签后追加平台化热键提示；未绑定保持原标签不变。 */
export function appendCommandHotkeyHint(label: string, langKey: string, isApple?: boolean): string {
    const hint = getCommandHotkeyLabel(langKey, isApple);
    return hint ? `${label} (${hint})` : label;
}
