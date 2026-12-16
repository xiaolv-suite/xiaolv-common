// 剪贴板监听器与历史记录管理服务
// 封装 5s 静默启动、copy/cut/focus 节流去抖、环形历史记录、高敏隐私盾与 15 分钟暂停开关。
import {ClipboardHistoryEntry, pushClipboardHistory} from "../model/storage";
import {detectSensitiveClipboardContent, SensitiveClipboardReason} from "../model/clipboard-privacy";
import {IDisposable} from "../model/disposer";

export const DEFAULT_CLIPBOARD_PAUSE_MS = 15 * 60 * 1000;

export interface ClipboardMonitorOptions {
    isEnabled: () => boolean;
    getHistory: () => ClipboardHistoryEntry[];
    setHistory: (history: ClipboardHistoryEntry[]) => void;
    getLimit: () => number;
    persistSoon: () => void;
    /** 仅当搜索弹窗打开或侧栏 Dock 可见时才在 focus 时主动读取系统剪贴板，消除后台权限弹窗 */
    shouldReadOnFocus?: () => boolean;
    /** 拦截高敏内容时的可选回调（用于轻提示，绝不透传原敏感正文） */
    onSensitiveBlocked?: (reason: SensitiveClipboardReason, label: string) => void;
    /** 自动读取被系统权限拒绝时的回调（只用于首次提示） */
    onReadError?: () => void;
}

export class ClipboardMonitor implements IDisposable {
    private readonly isEnabled: () => boolean;
    private readonly getHistory: () => ClipboardHistoryEntry[];
    private readonly setHistory: (history: ClipboardHistoryEntry[]) => void;
    private readonly getLimit: () => number;
    private readonly persistSoon: () => void;
    private readonly shouldReadOnFocus?: () => boolean;
    private readonly onSensitiveBlocked?: (reason: SensitiveClipboardReason, label: string) => void;
    private readonly onReadError?: () => void;

    private trackingTimer: ReturnType<typeof setTimeout> | null = null;
    private listenerCleanup: (() => void) | null = null;
    private disposed = false;
    private lastFocusReadAt = 0;
    private lastReadText = "";
    private pausedUntil = 0;

    constructor(options: ClipboardMonitorOptions) {
        this.isEnabled = options.isEnabled;
        this.getHistory = options.getHistory;
        this.setHistory = options.setHistory;
        this.getLimit = options.getLimit;
        this.persistSoon = options.persistSoon;
        this.shouldReadOnFocus = options.shouldReadOnFocus;
        this.onSensitiveBlocked = options.onSensitiveBlocked;
        this.onReadError = options.onReadError;
    }

    public pauseRecording(durationMs = DEFAULT_CLIPBOARD_PAUSE_MS, now = Date.now()): number {
        const ms = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : DEFAULT_CLIPBOARD_PAUSE_MS;
        this.pausedUntil = now + ms;
        return this.pausedUntil;
    }

    public resumeRecording(): void {
        this.pausedUntil = 0;
    }

    public isPaused(now = Date.now()): boolean {
        if (this.pausedUntil <= 0) return false;
        if (now >= this.pausedUntil) {
            this.pausedUntil = 0;
            return false;
        }
        return true;
    }

    public getPausedUntil(): number {
        return this.pausedUntil;
    }

    public getPausedRemainingMs(now = Date.now()): number {
        if (!this.isPaused(now)) return 0;
        return Math.max(0, this.pausedUntil - now);
    }

    /**
     * 写入剪贴板历史记录队列（有界环形栈，入库前先经高敏隐私盾过滤）。
     */
    public recordClipboard(text: string): boolean {
        if (this.disposed || !this.isEnabled() || this.isPaused() || !text || typeof text !== "string") {
            return false;
        }
        const clean = text.trim();
        if (clean.length < 2) return false;
        // 先对全文做敏感检测，再做 8000 字展示截断：防止跨界/截断后的密钥、手机号漏检落盘。
        const sensitiveCheck = detectSensitiveClipboardContent(clean);
        if (sensitiveCheck.sensitive) {
            try {
                this.onSensitiveBlocked?.(sensitiveCheck.reason ?? "api-key", sensitiveCheck.label ?? "高敏内容");
            } catch {}
            return false;
        }
        const bounded = clean.length > 8000 ? clean.slice(0, 8000) : clean;
        const limit = this.getLimit() || 30;
        const current = this.getHistory();
        const updated = pushClipboardHistory(current, bounded, limit);
        this.setHistory(updated);
        this.persistSoon();
        return true;
    }

    /**
     * 启动剪贴板监听：支持默认 5 秒静默期（避免在插件启动时争抢 CPU/剪贴板）。
     */
    public start(delayMs = 5000): void {
        if (this.disposed) return;
        this.stop();

        if (delayMs <= 0) {
            this.setupListeners();
            return;
        }

        this.trackingTimer = setTimeout(() => {
            this.trackingTimer = null;
            if (this.disposed) return;
            this.setupListeners();
        }, delayMs);
    }

    /**
     * 挂载 copy/cut/focus 监听器。
     */
    private setupListeners(): void {
        if (typeof window === "undefined" || this.disposed) return;

        const onCopyCut = (e: ClipboardEvent) => {
            if (this.disposed || !this.isEnabled() || this.isPaused()) return;
            try {
                const text = e.clipboardData?.getData("text/plain") || window.getSelection()?.toString();
                if (text) {
                    this.lastReadText = text;
                    this.recordClipboard(text);
                }
            } catch {
                // ignore
            }
        };

        const onWindowFocus = async () => {
            if (this.disposed || !this.isEnabled() || this.isPaused()) return;
            if (this.shouldReadOnFocus && !this.shouldReadOnFocus()) return;
            const now = Date.now();
            if (now - this.lastFocusReadAt < 1500) return;
            this.lastFocusReadAt = now;
            try {
                if (navigator.clipboard?.readText && window.isSecureContext) {
                    const txt = await navigator.clipboard.readText();
                    if (this.disposed || this.isPaused()) return;
                    if (txt && txt !== this.lastReadText) {
                        this.lastReadText = txt;
                        this.recordClipboard(txt);
                    }
                }
            } catch {
                this.onReadError?.();
            }
        };

        window.addEventListener("copy", onCopyCut as any);
        window.addEventListener("cut", onCopyCut as any);
        window.addEventListener("focus", onWindowFocus);

        this.listenerCleanup = () => {
            window.removeEventListener("copy", onCopyCut as any);
            window.removeEventListener("cut", onCopyCut as any);
            window.removeEventListener("focus", onWindowFocus);
        };
    }

    /**
     * 按需读取并同步系统剪贴板最新文本。
     */
    public async syncSystemClipboard(): Promise<string | null> {
        if (this.disposed || !this.isEnabled() || this.isPaused()) return null;
        try {
            if (typeof window !== "undefined" && navigator.clipboard?.readText && window.isSecureContext) {
                const txt = await navigator.clipboard.readText();
                if (txt && this.recordClipboard(txt)) {
                    return txt;
                }
            }
        } catch {
            // ignore
        }
        return null;
    }

    /**
     * 停止监听并清理事件绑定与计时器。
     */
    public stop(): void {
        if (this.trackingTimer) {
            clearTimeout(this.trackingTimer);
            this.trackingTimer = null;
        }
        if (this.listenerCleanup) {
            this.listenerCleanup();
            this.listenerCleanup = null;
        }
    }

    /**
     * 释放服务：满足 IDisposable 契约与幂等性。
     */
    public dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.stop();
    }
}

