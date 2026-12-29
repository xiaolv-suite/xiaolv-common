// T-W3-09：dialog.ts 六域拆解（mini-mode 域）。函数以 this: any 绑定 CommonSearchDialog 实例，保持行为与原方法一致。
import type {DialogRuntime} from "./runtime";
import { lvNotify } from "../../libs/lv-notice-kit";
import { resolveItemTypeLabel } from "../dialog-dom";
import { isBlockId, kramdownToPlainText, parseSnippetAnnotations } from "../../model/item";
import { SearchEntry } from "../../model/search";
import { LiteralVault, hasDynamicMacros, expandMacroPreview } from "../../model/variables";
import { renderSafePreview, renderDualMacroPreview } from "../preview-renderer";
import { isMarkdownFormattingPresent, renderSafeHtmlFromMarkdown } from "../../model/clipboard";
import { applyPlaceholders } from "../../model/placeholders";
import { MiniPosition } from "../../model/storage";
import { formatMiniHeroSnippet, buildMiniCategoryChips, calculateMiniPopoverPosition, formatCollapsedPillMarquee, reserveMiniPreviewHostZIndex } from "../../model/mini-mode";
import { isElectronFloatAvailable, openDesktopFloatWindow } from "../desktop-float-window";
import {resolveEntryBlockId, TYPE_BADGES} from "./shared";
import {formatRelativeTime} from "../../model/relative-time";

export function renderMiniHeroCard(this: DialogRuntime): void {
        if (!this.miniHeroCardEl) return;
        this.miniHeroCardEl.replaceChildren();

        const showHero = this.miniMode && !this.deps.isMobile() && this.miniViewTab === "home" && !this.lastQueryText.trim() && !this.activeCategoryPath;
        this.miniHeroCardEl.style.display = showHero ? "" : "none";
        if (!showHero) return;

        const clips = this.deps.getClipboardHistory ? this.deps.getClipboardHistory() : [];
        if (clips.length === 0 || !clips[0]?.text) {
            const emptyTip = document.createElement("div");
            emptyTip.className = "xlc-mini-hero-empty";
            emptyTip.textContent = "📋 暂无剪贴板历史（复制文本后自动呈现在此）";
            this.miniHeroCardEl.appendChild(emptyTip);
            return;
        }

        const headRow = document.createElement("div");
        headRow.className = "xlc-mini-hero-head";

        const badge = document.createElement("span");
        badge.className = "xlc-mini-hero-badge";
        badge.textContent = "⚡ 最近剪贴板";

        const allClipsBtn = document.createElement("button");
        allClipsBtn.type = "button";
        allClipsBtn.className = "xlc-mini-hero-all-btn";
        allClipsBtn.dataset.xlcControl = "search.mini.hero-all-clips";
        allClipsBtn.textContent = `全部 ${clips.length} 条 →`;
        allClipsBtn.title = "进入完整剪贴板历史专页";
        allClipsBtn.setAttribute("aria-label", `查看全部 ${clips.length} 条剪贴板历史`);
        allClipsBtn.addEventListener("click", () => {
            this.switchMiniViewTab("clipboard");
        });

        headRow.append(badge, allClipsBtn);
        this.miniHeroCardEl.appendChild(headRow);

        const listBox = document.createElement("div");
        listBox.className = "xlc-mini-hero-list";

        const topClips = clips.slice(0, 3);
        topClips.forEach((clip, idx) => {
            const itemRow = document.createElement("div");
            itemRow.className = "xlc-mini-hero-item";
            itemRow.title = clip.text;

            const snippetSpan = document.createElement("span");
            snippetSpan.className = "xlc-mini-hero-text";
            snippetSpan.textContent = formatMiniHeroSnippet(clip.text, 80).replace(/\n+/g, " ");

            const timeSpan = document.createElement("span");
            timeSpan.className = "xlc-mini-hero-time";
            timeSpan.textContent = formatRelativeTime(clip.copiedAt);

            const actionsRow = document.createElement("div");
            actionsRow.className = "xlc-mini-hero-actions";

            const insertBtn = document.createElement("button");
            insertBtn.type = "button";
            insertBtn.className = "b3-button xlc-btn-primary xlc-mini-hero-btn";
            insertBtn.dataset.xlcControl = "search.mini.hero-insert";
            if (idx > 0) insertBtn.dataset.xlcControl = `search.mini.hero-insert-${idx}`;
            insertBtn.textContent = "↵";
            insertBtn.title = "插入到当前光标处";
            insertBtn.setAttribute("aria-label", "插入剪贴板条目");
            insertBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                void this.insertClipDirect(clip.text);
            });

            const copyBtn = document.createElement("button");
            copyBtn.type = "button";
            copyBtn.className = "b3-button xlc-mini-hero-btn";
            copyBtn.dataset.xlcControl = "search.mini.hero-copy";
            if (idx > 0) copyBtn.dataset.xlcControl = `search.mini.hero-copy-${idx}`;
            copyBtn.textContent = "📋";
            copyBtn.title = "复制到剪贴板";
            copyBtn.setAttribute("aria-label", "复制剪贴板条目");
            copyBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                void this.deps.copyText(clip.text).then((ok) => {
                    if (ok) lvNotify.inline(copyBtn, "已复制");
                });
            });

            const promoteBtn = document.createElement("button");
            promoteBtn.type = "button";
            promoteBtn.className = "b3-button b3-button--text xlc-mini-hero-btn xlc-mini-hero-promote";
            promoteBtn.dataset.xlcControl = "search.mini.hero-promote";
            if (idx > 0) promoteBtn.dataset.xlcControl = `search.mini.hero-promote-${idx}`;
            promoteBtn.textContent = "＋";
            promoteBtn.title = "存为常用语";
            promoteBtn.setAttribute("aria-label", "将此剪贴板条目存为常用语");
            promoteBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                this.promoteClipToCommon(clip.text);
            });

            itemRow.addEventListener("click", () => {
                void this.insertClipDirect(clip.text);
            });

            actionsRow.append(insertBtn, copyBtn, promoteBtn);
            itemRow.append(snippetSpan, timeSpan, actionsRow);
            listBox.appendChild(itemRow);
        });

        this.miniHeroCardEl.appendChild(listBox);
    }

export function showMiniPreviewPopover(this: DialogRuntime, entry: SearchEntry, anchorEl: HTMLElement): void {
        if (!this.miniMode || this.miniCollapsed || !this.dialog?.element) return;
        // 触屏设备（仅当纯触屏且无任何鼠标 hover 硬件时防护；桌面触屏/触控笔笔电一律允许鼠标 hover）
        if (typeof window !== "undefined" && window.matchMedia) {
            const noHover = window.matchMedia("(hover: none)").matches;
            const canHover = window.matchMedia("(hover: hover)").matches;
            if (noHover && !canHover) return;
        }

        // 清理离开隐藏延时器
        if (this.miniPreviewHideTimer) {
            clearTimeout(this.miniPreviewHideTimer);
            this.miniPreviewHideTimer = null;
        }

        // 防同一条目内鼠标子元素抖动重复触发
        if (this.miniPreviewActiveEntryId === entry.id && (this.miniPreviewPopoverEl || this.miniPreviewTimer)) {
            return;
        }

        this.miniPreviewActiveEntryId = entry.id;

        // 若切换到新条目，重置定时器
        if (this.miniPreviewTimer) {
            clearTimeout(this.miniPreviewTimer);
            this.miniPreviewTimer = null;
        }

        // 轻量去抖（100ms，既保证丝滑即时响应，又避免鼠标掠过整列时的无谓 DOM 抖动）
        this.miniPreviewTimer = setTimeout(async () => {
            this.miniPreviewTimer = null;
            if (!this.miniMode || this.miniCollapsed || !this.dialog?.element) return;
            if (this.miniPreviewActiveEntryId !== entry.id) return;

            // 移除已有旧气泡 DOM
            this.hideMiniPreviewPopoverDOM();

            const popover = document.createElement("div");
            popover.className = "xlc-mini-preview-popover xlc-gm-surface";
            popover.dataset.xlcControl = "search.mini.popover";
            // 跟随并预留宿主层级栈：写回 siyuan.zIndex，保证下一个 ++Dialog 高于预览
            popover.style.zIndex = String(reserveMiniPreviewHostZIndex((window as any).siyuan));

            const head = document.createElement("div");
            head.className = "xlc-mini-popover-head";

            const titleEl = document.createElement("div");
            titleEl.className = "xlc-mini-popover-title";
            titleEl.textContent = entry.title || "未命名常用语";
            head.appendChild(titleEl);

            const badges = document.createElement("div");
            badges.className = "xlc-mini-popover-badges";
            if (entry.category) {
                const b = document.createElement("span");
                b.className = "xlc-mini-popover-badge";
                b.textContent = `📁 ${entry.category}`;
                badges.appendChild(b);
            }
            if (entry.alias) {
                const b = document.createElement("span");
                b.className = "xlc-mini-popover-badge";
                b.textContent = `:${entry.alias}`;
                badges.appendChild(b);
            } else if (entry.shortcode) {
                const b = document.createElement("span");
                b.className = "xlc-mini-popover-badge";
                b.textContent = entry.shortcode;
                badges.appendChild(b);
            }
            if (entry.itemType) {
                const b = document.createElement("span");
                b.className = "xlc-mini-popover-badge";
                b.textContent = (TYPE_BADGES[entry.itemType] ?? entry.itemType).toUpperCase();
                badges.appendChild(b);
            }
            if ((entry.varCount ?? 0) > 0) {
                const b = document.createElement("span");
                b.className = "xlc-mini-popover-badge xlc-mini-popover-badge--var";
                b.textContent = `${entry.varCount}个变量`;
                badges.appendChild(b);
            }
            if (entry.tags && entry.tags.length > 0) {
                for (const tg of entry.tags.slice(0, 3)) {
                    const b = document.createElement("span");
                    b.className = "xlc-mini-popover-badge";
                    b.textContent = `#${tg}`;
                    badges.appendChild(b);
                }
            }
            head.appendChild(badges);
            popover.appendChild(head);

            const body = document.createElement("div");
            body.className = "xlc-mini-popover-body";

            // 内容富文本渲染：优先从内存缓存读取完整正文；若无缓存则先呈现 summary，并异步拉取完整 preview
            const renderContent = (rawText: string) => {
                body.replaceChildren();
                if (!rawText) {
                    body.textContent = this.deps.t("previewUnavailable") || "暂无内容";
                    return;
                }
                try {
                    const parsed = (entry.itemType !== "code") ? parseSnippetAnnotations(rawText) : null;
                    const cleanText = parsed && parsed.cleanText ? parsed.cleanText : rawText;
                    if (entry.itemType !== "code" && hasDynamicMacros(cleanText)) {
                        const expanded = expandMacroPreview(cleanText);
                        renderDualMacroPreview(
                            body,
                            cleanText,
                            expanded,
                            entry.itemType,
                            {
                                templateSource: this.deps.t("previewTemplateSource") || "模板源码",
                                expandedEffect: this.deps.t("previewExpandedEffect") || "展开后真实效果",
                                truncateNotice: this.deps.t("previewTruncatedNotice"),
                            }
                        );
                    } else {
                        renderSafePreview(body, cleanText, entry.itemType, undefined, {truncateNotice: this.deps.t("previewTruncatedNotice")});
                    }
                    if (parsed && parsed.tags.length > 0) {
                        const annotHint = document.createElement("div");
                        annotHint.className = "xlc-form-hint";
                        annotHint.style.marginTop = "6px";
                        annotHint.style.fontSize = "var(--xlc-font-xs, 12px)";
                        annotHint.style.color = "var(--b3-theme-primary)";
                        annotHint.textContent = this.deps.t("previewAnnotHintShort", parsed.tags.map((tag) => `@${tag}`).join(" "));
                        body.appendChild(annotHint);
                    }
                } catch {
                    body.textContent = rawText;
                }
            };

            const cachedText = this.miniPreviewCache.get(entry.id);
            if (cachedText !== undefined) {
                renderContent(cachedText);
            } else {
                const initialText = entry.content || entry.summary || "";
                renderContent(initialText);
                if (typeof this.deps.preview === "function") {
                    void this.deps.preview(entry.id).then((fetched) => {
                        const textToCache = fetched || entry.content || entry.summary || "";
                        this.miniPreviewCache.set(entry.id, textToCache);
                        if (this.miniPreviewActiveEntryId === entry.id && popover.isConnected) {
                            renderContent(textToCache);
                        }
                    }).catch(() => {});
                }
            }

            popover.appendChild(body);

            const foot = document.createElement("div");
            foot.className = "xlc-mini-popover-foot";
            const index = Number(anchorEl.dataset.xlcIndex ?? "-1");
            const numStr = (index >= 0 && index < 9) ? String(index + 1) : "";
            foot.textContent = numStr
                ? `快捷直达：按 ${numStr} 插入 · Shift+${numStr} 复制 · Alt+${numStr} 穿透`
                : "快捷直达：↵ 插入 · Ctrl+Enter 复制 · Esc 关闭";
            popover.appendChild(foot);

            // 悬停进气泡时保持展示（支持滚动与长文细阅），离开气泡时延时隐藏
            popover.addEventListener("mouseenter", () => {
                if (this.miniPreviewHideTimer) {
                    clearTimeout(this.miniPreviewHideTimer);
                    this.miniPreviewHideTimer = null;
                }
            });
            popover.addEventListener("mouseleave", () => {
                this.scheduleHideMiniPreviewPopover();
            });

            const container = this.dialog?.element?.querySelector<HTMLElement>(".b3-dialog__container") ?? this.dialog?.element;
            const containerRect = container?.getBoundingClientRect() ?? {left: 100, right: 480};
            const anchorRect = anchorEl.getBoundingClientRect();
            const viewport = {
                width: typeof window !== "undefined" ? window.innerWidth : 1024,
                height: typeof window !== "undefined" ? window.innerHeight : 768,
            };

            const popoverSize = {width: 340, height: 320};
            const pos = calculateMiniPopoverPosition(containerRect, anchorRect, viewport, popoverSize);
            popover.style.left = `${pos.left}px`;
            popover.style.top = `${pos.top}px`;

            this.miniPreviewPopoverEl = popover;
            document.body.appendChild(popover);
            // 点击预览外部（含弹窗其他区域）立即卸载，避免 hover 浮层滞留压住确认框
            this.miniPreviewOutsideHandler = (ev: PointerEvent) => {
                const target = ev.target as Node | null;
                if (target && popover.contains(target)) return;
                this.hideMiniPreviewPopover();
            };
            document.addEventListener("pointerdown", this.miniPreviewOutsideHandler, true);
        }, 100);
    }

export function applyMiniMode(this: DialogRuntime): void {
        const isMobile = this.deps.isMobile();
        const effectiveMini = this.miniMode && !isMobile;
        const dialogWrap = this.dialog?.element;
        const innerDialogEl = dialogWrap?.querySelector<HTMLElement>(".b3-dialog");
        const containerEl = dialogWrap?.querySelector<HTMLElement>(".b3-dialog__container") ?? dialogWrap;
        const rootEl = dialogWrap?.querySelector<HTMLElement>(".xlc-dialog");
        if (dialogWrap) {
            dialogWrap.classList.toggle("xlc-dialog--mini", effectiveMini);
        }
        if (innerDialogEl && innerDialogEl !== dialogWrap) {
            innerDialogEl.classList.toggle("xlc-dialog--mini", effectiveMini);
        }
        if (containerEl && containerEl !== dialogWrap) {
            containerEl.classList.toggle("xlc-dialog--mini", effectiveMini);
        }
        if (rootEl) {
            rootEl.classList.toggle("xlc-dialog--mini", effectiveMini);
        }
        if (containerEl) {
            if (effectiveMini) {
                containerEl.style.width = "min(520px, 94vw)";
                containerEl.style.maxWidth = "520px";
                containerEl.style.minWidth = "0";
                containerEl.style.height = "min(580px, 84vh)";
                containerEl.style.position = "fixed";
                if (this.miniPosition) {
                    const vw = typeof window !== "undefined" && typeof window.innerWidth === "number" && window.innerWidth > 0 ? window.innerWidth : 1280;
                    const vh = typeof window !== "undefined" && typeof window.innerHeight === "number" && window.innerHeight > 0 ? window.innerHeight : 720;
                    const estW = Math.min(520, Math.round(vw * 0.94));
                    const estH = Math.min(580, Math.round(vh * 0.84));
                    const maxX = Math.max(0, vw - estW);
                    const maxY = Math.max(0, vh - estH);
                    const clampedX = Math.max(0, Math.min(this.miniPosition.x, maxX > 0 ? maxX : Math.max(0, vw - 80)));
                    const clampedY = Math.max(0, Math.min(this.miniPosition.y, maxY > 0 ? maxY : Math.max(0, vh - 40)));
                    this.miniPosition = {x: Math.round(clampedX), y: Math.round(clampedY)};
                    containerEl.style.left = `${this.miniPosition.x}px`;
                    containerEl.style.top = `${this.miniPosition.y}px`;
                    containerEl.style.right = "auto";
                } else {
                    containerEl.style.right = "24px";
                    containerEl.style.top = "72px";
                    containerEl.style.left = "auto";
                }
                containerEl.style.margin = "0";
                containerEl.style.transform = "none";
            } else {
                containerEl.style.width = isMobile ? "100vw" : "min(1280px, 95vw)";
                containerEl.style.maxWidth = "";
                containerEl.style.minWidth = "";
                containerEl.style.height = isMobile ? "100dvh" : "min(880px, 94vh)";
                containerEl.style.position = "";
                containerEl.style.left = "";
                containerEl.style.right = "";
                containerEl.style.top = "";
                containerEl.style.margin = "";
                containerEl.style.transform = "";
            }
        }

        // 非模态穿透协同（CAND-021 / TODO-FEAT-019）：
        // 迷你模式或固定窗口下开启背景遮罩穿透，用户可自由在底层编辑器中点击与打字
        this.syncPassthroughMask();

        if (this.miniModeBtn) {
            this.miniModeBtn.classList.toggle("xlc-search-mini-btn--active", this.miniMode);
            this.miniModeBtn.title = this.miniMode ? "已开启极窄迷你模式（Alt+M 恢复双栏）" : "迷你悬浮浮条模式（极窄单列无遮挡，Alt+M 切换）";
            this.miniModeBtn.setAttribute("aria-pressed", String(this.miniMode));
        }

        // R432 真机实证：mini 切换只切类不重渲染，行内 1-9 直达数字徽标要等下一次
        // refresh 才出现——与「按键直达可用」不同步。列表已有内容时立即重渲染。
        const miniListEl = this.listEl;
        if (miniListEl && miniListEl.childElementCount > 0 && !this.miniCollapsed) {
            this.renderList(miniListEl);
        }

        this.renderMiniHeroCard();
        this.renderMiniCategoryChips();
        if (!this.miniMode) {
            this.hideMiniPreviewPopover();
        }

        this.applyMiniCollapse();
        this.syncGmChrome();
    }

export function openDesktopFloatPalette(this: DialogRuntime): void {
        if (this.deps.isMobile()) return;
        const isDark = typeof document !== "undefined" && (
            document.documentElement?.dataset?.themeMode === "dark"
            || document.body?.classList?.contains?.("body--dark") === true
        );
        const clips = this.deps.getClipboardHistory ? this.deps.getClipboardHistory() : [];
        const fullEntries = this.getPromoteLibraryEntries();
        const sourceEntries = fullEntries.length > 0 ? fullEntries : this.results;
        const entries = sourceEntries
            .filter((e) => !e.isOmni)
            .map((e) => ({
                id: e.id,
                title: e.title,
                summary: e.summary,
                content: e.content,
                category: e.category,
                tags: e.tags,
                itemType: e.itemType,
                shortcode: e.shortcode,
                varCount: e.varCount,
            }));
        const categories = Array.from(new Set(entries.map((e) => (e.category || "").split("/")[0]?.trim()).filter((c): c is string => Boolean(c))));

        if (!isElectronFloatAvailable()) {
            // 非 Electron 环境（浏览器端）平滑降级为思源内无遮罩置顶悬浮窗
            if (!this.miniMode) this.toggleMiniMode();
            if (!this.pinWindow) this.togglePinWindow();
            this.deps.notify?.("info", "当前为网页端，已自动切换为思源内无遮罩悬浮窗");
            return;
        }

        const handle = openDesktopFloatWindow({
            entries,
            clips,
            categories: categories.length > 0 ? categories : this.cachedCategories,
            isDark,
            t: (key, ...args) => this.deps.t(key, ...args),
            resolveAndCopyItem: async (itemId) => {
                const target = this.results.find((r) => r.id === itemId)
                    ?? this.getPromoteLibraryEntries().find((r) => r.id === itemId);
                if (target) {
                    let text = await this.resolveEntryFullText(target);
                    const isLibItem = !target.isOmni && !(target as any).isSample;
                    if (isLibItem && (hasDynamicMacros(text) || text.includes("{{xlc:snippet:"))) {
                        if (this.deps.expandMacrosForCopy) {
                            text = await this.deps.expandMacrosForCopy(target, text);
                        } else {
                            const vault = new LiteralVault(text);
                            const enabled = this.deps.placeholdersEnabled?.() ?? true;
                            const expanded = applyPlaceholders(
                                text,
                                new Date(),
                                enabled,
                                null,
                                (v) => vault.seal(v),
                                (v) => vault.unseal(v),
                            );
                            text = vault.unseal(expanded);
                        }
                    }
                    const html = (target.itemType === "markdown" || (target.itemType === "text" && isMarkdownFormattingPresent(text)))
                        ? renderSafeHtmlFromMarkdown(text)
                        : undefined;
                    const ok = await this.deps.copyText(text);
                    if (ok && isLibItem) {
                        try { this.deps.recordUsage?.(target.id); } catch {}
                    }
                    return {ok, text, ...(html ? {html} : {})};
                }
                const res = await this.deps.runAction(itemId, "copy");
                return {ok: res.ok};
            },
            copyPlainText: (text) => this.deps.copyText(text),
            onClosed: () => {
                this.desktopFloatHandle = null;
            },
        });
        if (handle) {
            this.desktopFloatHandle = handle;
            this.deps.notify?.("info", "已打开桌面独立置顶悬浮窗：最小化思源后依然浮在外部窗口之上");
        }
    }

export async function toggleAdjacentContextProbe(this: DialogRuntime): Promise<void> {
        const entry = this.results[this.activeIndex];
        if (!entry) return;
        const targetBlockId = resolveEntryBlockId(entry);
        const sourceDocId = entry.sourceDocId || entry.libraryDocId;
        if (!isBlockId(targetBlockId) || !isBlockId(sourceDocId) || !this.deps.getAdjacentBlocks) {
            this.deps.notify?.("info", "当前条目未关联思源源文档，无法调取上下文");
            return;
        }

        const paneBody = this.dialog?.element.querySelector<HTMLElement>(".xlc-pane-body");
        if (!paneBody) return;

        let host = paneBody.querySelector<HTMLElement>(".xlc-adjacent-context-box");
        if (host) {
            host.remove();
            return;
        }

        host = document.createElement("div");
        host.className = "xlc-adjacent-context-box";
        host.style.cssText = "margin-top:16px; padding:12px; background:var(--xlc-soft); border:1px solid var(--b3-border-color); border-radius:8px; font-size:12px; display:flex; flex-direction:column; gap:8px;";
        const loadingTitle = document.createElement("div");
        loadingTitle.style.cssText = "font-weight:600; opacity:0.8;";
        loadingTitle.textContent = this.deps.t("adjacentLoadingTitle");
        const loadingBody = document.createElement("div");
        loadingBody.textContent = this.deps.t("adjacentLoadingBody");
        host.append(loadingTitle, loadingBody);
        paneBody.appendChild(host);

        const buildBlockRow = (tagLabel: string, contentText: string, isCurrent: boolean): HTMLDivElement => {
            const rowEl = document.createElement("div");
            rowEl.style.cssText = isCurrent
                ? "padding:8px; background:var(--b3-theme-background); border-left:3px solid var(--b3-theme-primary); border-radius:4px; font-weight:500;"
                : "padding:6px 8px; background:var(--b3-list-hover); border-left:2px solid var(--b3-border-color); opacity:0.75; font-size:var(--xlc-font-xs, 12px);";
            const strongEl = document.createElement("strong");
            strongEl.style.cssText = isCurrent ? "color:var(--b3-theme-primary);" : "opacity:0.6;";
            strongEl.textContent = tagLabel;
            rowEl.append(strongEl, document.createTextNode(" " + contentText));
            return rowEl;
        };

        try {
            const data = await this.deps.getAdjacentBlocks(targetBlockId, sourceDocId);
            if (!data) {
                host.textContent = "";
                const emptyEl = document.createElement("div");
                emptyEl.style.opacity = "0.7";
                emptyEl.textContent = this.deps.t("adjacentEmpty");
                host.appendChild(emptyEl);
                return;
            }
            host.textContent = "";
            const headRow = document.createElement("div");
            headRow.style.cssText = "font-weight:600; color:var(--b3-theme-primary); display:flex; align-items:center; justify-content:space-between;";
            const headTitle = document.createElement("span");
            headTitle.textContent = this.deps.t("adjacentTitle");
            const headSrc = document.createElement("span");
            headSrc.style.cssText = "font-size:var(--xlc-font-xs, 12px); opacity:0.7; font-weight:normal;";
            headSrc.textContent = this.deps.t("adjacentSource", entry.sourceDocPath || this.deps.t("adjacentSourceFallback"));
            headRow.append(headTitle, headSrc);
            host.appendChild(headRow);

            if (data.prev) {
                host.appendChild(buildBlockRow(this.deps.t("adjacentPrevLabel"), kramdownToPlainText(data.prev.content) || this.deps.t("adjacentEmptyBlock"), false));
            }

            host.appendChild(buildBlockRow(this.deps.t("adjacentCurrentLabel"), kramdownToPlainText(data.current.content) || this.deps.t("adjacentCurrentFallback"), true));

            if (data.next) {
                host.appendChild(buildBlockRow(this.deps.t("adjacentNextLabel"), kramdownToPlainText(data.next.content) || this.deps.t("adjacentEmptyBlock"), false));
            }
        } catch {
            host.textContent = "";
            const errEl = document.createElement("div");
            errEl.style.color = "var(--b3-theme-error)";
            errEl.textContent = this.deps.t("adjacentError");
            host.appendChild(errEl);
        }
    }

export function renderMiniCategoryChips(this: DialogRuntime): void {
        if (!this.miniCategoryChipsEl) return;
        this.miniCategoryChipsEl.replaceChildren();

        const showCats = this.miniMode && !this.deps.isMobile() && this.miniViewTab === "home";
        if (this.miniCategoryChipsWrapEl) {
            this.miniCategoryChipsWrapEl.style.display = showCats ? "flex" : "none";
        }
        if (!showCats) return;

        const chips = buildMiniCategoryChips(
            this.cachedCategories,
            this.cachedCategories.length > 0 ? [] : undefined
        ).filter((c) => c.type === "category" || c.key === "all");
        const currentCatFilter = this.activeCategoryPath || this.deps.getFilters().category;
        const catCount = chips.filter((c) => c.type === "category").length;
        this.syncMiniChipsExpandButton(catCount);

        for (const chip of chips) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "xlc-mini-chip";
            btn.dataset.xlcControl = `search.mini.chip.${chip.key}`;
            btn.textContent = chip.label;
            btn.title = chip.key === "all" ? "查看全部分类" : `立刻筛选并跳转到「${chip.label}」`;
            btn.setAttribute("aria-label", chip.key === "all" ? "查看全部分类" : `按${chip.label}过滤`);

            let isActive = false;
            if (chip.type === "scope") {
                isActive = this.currentScope === chip.scopeVal && !currentCatFilter;
            } else if (chip.type === "category") {
                isActive = this.currentScope === "all" && currentCatFilter === chip.catVal;
            }

            if (isActive) {
                btn.classList.add("xlc-mini-chip--active");
                btn.setAttribute("aria-pressed", "true");
            } else {
                btn.setAttribute("aria-pressed", "false");
            }

            btn.addEventListener("focus", () => {
                btn.scrollIntoView?.({ behavior: "smooth", block: "nearest", inline: "nearest" });
            });

            btn.addEventListener("click", () => {
                const categorySelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-category-select");
                if (chip.type === "scope") {
                    this.currentScope = (chip.scopeVal as any) || "all";
                    this.uncategorizedViewActive = false;
                    this.activeCategoryPath = "";
                    if (categorySelect) categorySelect.value = "";
                    this.deps.setFilters({ ...this.deps.getFilters(), category: "" });
                } else if (chip.type === "category") {
                    const nextCat = currentCatFilter === chip.catVal ? "" : (chip.catVal || "");
                    this.uncategorizedViewActive = false;
                    this.currentScope = "all";
                    if (this.miniViewTab === "clipboard" || this.miniViewTab === "favorites") {
                        this.miniViewTab = "home";
                    }
                    this.activeCategoryPath = nextCat;
                    if (categorySelect) categorySelect.value = nextCat;
                    this.deps.setFilters({ ...this.deps.getFilters(), category: nextCat });
                }
                this.syncScopeChips();
                this.syncMiniViewTabs();
                this.renderMiniHeroCard();
                this.renderMiniCategoryChips();
                void this.refresh().then(() => {
                    if (this.listEl) this.listEl.scrollTop = 0;
                    const activeChip = this.miniCategoryChipsEl?.querySelector<HTMLElement>(".xlc-mini-chip--active");
                    activeChip?.scrollIntoView?.({ behavior: "smooth", block: "nearest", inline: "center" });
                });
            });

            this.miniCategoryChipsEl.appendChild(btn);
        }
    }

export function updateCollapsedPillText(this: DialogRuntime): void {
        if (!this.collapsedPillEl) return;
        const pillIcon = this.collapsedPillEl.querySelector<HTMLElement>(".xlc-pill-icon");
        const pillMarquee = this.collapsedPillEl.querySelector<HTMLElement>(".xlc-pill-marquee");
        const pillText = this.collapsedPillEl.querySelector<HTMLElement>(".xlc-pill-text");
        if (!pillIcon || !pillMarquee || !pillText) return;

        const clips = this.deps.getClipboardHistory ? this.deps.getClipboardHistory() : [];
        const latest = clips[0];
        const marqueeInfo = formatCollapsedPillMarquee(latest?.text);

        if (marqueeInfo.hasContent) {
            pillIcon.textContent = "🐴";
            pillText.textContent = marqueeInfo.text;
            pillMarquee.style.display = "block";
            this.collapsedPillEl.title = `最新剪贴板: ${latest!.text.trim()}\n点击或按 Alt+M 展开常用语`;
        } else {
            pillIcon.textContent = "🐴 常用语";
            pillText.textContent = "";
            pillMarquee.style.display = "none";
            this.collapsedPillEl.title = "点击展开常用语悬浮条 (Alt+M)";
        }
    }

export function togglePinWindow(this: DialogRuntime): boolean {
        this.pinWindow = !this.pinWindow;
        if (this.pinWindow && this.autoCloseTimer) {
            clearTimeout(this.autoCloseTimer);
            this.autoCloseTimer = null;
        }
        const pinTitle = this.pinWindow
            ? "已开启应用内固定（悬浮于思源编辑区之上，底层笔记可自由点击编辑，连续复制/插入不关闭，Alt+P 切换）"
            : "应用内固定（悬浮于思源编辑区之上，连续复制/插入不关闭，Alt+P 切换）";
        const pinBtn = this.dialog?.element.querySelector<HTMLElement>(".xlc-search-pin");
        if (pinBtn) {
            pinBtn.classList.toggle("xlc-search-pin--active", this.pinWindow);
            pinBtn.setAttribute("aria-pressed", String(this.pinWindow));
            pinBtn.title = pinTitle;
        }
        if (this.miniPinBtn) {
            this.miniPinBtn.classList.toggle("xlc-mini-bar-btn--active", this.pinWindow);
            this.miniPinBtn.setAttribute("aria-pressed", String(this.pinWindow));
            this.miniPinBtn.title = pinTitle;
        }
        this.syncPassthroughMask();
        this.syncPaneActions();
        this.deps.notify?.("info", this.pinWindow
            ? "已开启应用内固定：悬浮于思源编辑区之上，底层笔记可自由点击编辑，连续复制或插入保持窗口打开 (Alt+P 切换)"
            : "已关闭应用内固定");
        return this.pinWindow;
    }

export function switchMiniViewTab(this: DialogRuntime, tab: "home" | "clipboard" | "favorites"): void {
        this.miniViewTab = tab;
        const categorySelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-category-select");
        this.activeCategoryPath = "";
        this.featuredViewActive = false;
        if (categorySelect) categorySelect.value = "";
        this.deps.setFilters({ ...this.deps.getFilters(), category: "" });
        if (tab === "clipboard") {
            this.currentScope = "clipboard";
        } else if (tab === "favorites") {
            this.currentScope = "favorites";
        } else {
            this.currentScope = "all";
        }
        this.syncScopeChips();
        this.syncMiniViewTabs();
        this.renderMiniHeroCard();
        this.renderMiniCategoryChips();
        void this.refresh().then(() => {
            if (this.listEl) this.listEl.scrollTop = 0;
        });
    }

export function syncMiniCategoryChips(this: DialogRuntime): void {
        if (!this.miniCategoryChipsEl) return;
        const currentCatFilter = this.deps.getFilters().category;
        this.miniCategoryChipsEl.querySelectorAll<HTMLButtonElement>(".xlc-mini-chip").forEach((btn) => {
            const ctrl = btn.dataset.xlcControl || "";
            let isActive = false;
            if (ctrl === "search.mini.chip.all") {
                isActive = this.currentScope === "all" && !currentCatFilter && !this.activeCategoryPath;
            } else if (ctrl === "search.mini.chip.clipboard") {
                isActive = this.currentScope === "clipboard";
            } else if (ctrl === "search.mini.chip.favorites") {
                isActive = this.currentScope === "favorites";
            } else if (ctrl.startsWith("search.mini.chip.cat-")) {
                const cat = ctrl.replace("search.mini.chip.cat-", "");
                isActive = this.currentScope === "all" && (currentCatFilter === cat || this.activeCategoryPath === cat);
            }
            btn.classList.toggle("xlc-mini-chip--active", isActive);
            btn.setAttribute("aria-pressed", String(isActive));
        });
    }

export function applyMiniCollapse(this: DialogRuntime): void {
        const dialogWrap = this.dialog?.element;
        if (!dialogWrap) return;
        const isCollapsed = this.miniMode && this.miniCollapsed;
        dialogWrap.classList.toggle("xlc-dialog--collapsed", isCollapsed);
        const containerEl = dialogWrap.querySelector<HTMLElement>(".b3-dialog__container");
        if (containerEl) {
            containerEl.classList.toggle("xlc-dialog--collapsed", isCollapsed);
        }
        if (isCollapsed) {
            this.updateCollapsedPillText();
            this.hideMiniPreviewPopover();
        }
    }

export function hideMiniPreviewPopoverDOM(this: DialogRuntime): void {
        if (this.miniPreviewOutsideHandler) {
            document.removeEventListener("pointerdown", this.miniPreviewOutsideHandler, true);
            this.miniPreviewOutsideHandler = null;
        }
        if (this.miniPreviewPopoverEl) {
            this.miniPreviewPopoverEl.remove();
            this.miniPreviewPopoverEl = null;
        }
        if (typeof document !== "undefined") {
            document.querySelectorAll(".xlc-mini-preview-popover").forEach((el) => el.remove());
        }
    }

export function scheduleAutoClose(this: DialogRuntime, delayMs = 350): void {
        if (this.pinWindow) return;
        if (this.autoCloseTimer) {
            clearTimeout(this.autoCloseTimer);
            this.autoCloseTimer = null;
        }
        this.autoCloseTimer = setTimeout(() => {
            this.autoCloseTimer = null;
            if (this.pinWindow || this.isDestroying || !this.dialog) return;
            this.destroy();
        }, delayMs);
    }

export function applyDensity(this: DialogRuntime): void {
        const isCompact = this.density === "compact";
        if (this.listEl) {
            this.listEl.classList.toggle("xlc-list--compact", isCompact);
        }
        if (this.densityBtn) {
            this.densityBtn.classList.toggle("xlc-search-density-btn--compact", isCompact);
            this.densityBtn.textContent = isCompact ? "☰" : "☷";
            this.densityBtn.title = isCompact ? "当前为紧凑单行视图（点击或 Alt+V 切换为舒适卡片）" : "当前为舒适卡片视图（点击或 Alt+V 切换为紧凑单行）";
            this.densityBtn.setAttribute("aria-pressed", String(isCompact));
        }
    }

export function toggleMiniMode(this: DialogRuntime): boolean {
        // 移动端护栏：迷你单列只对桌面生效，手机端点了也不进入（避免窄屏二次压缩）。
        if (this.deps.isMobile()) {
            this.deps.notify?.("info", "移动端使用全屏单列，无需迷你模式");
            return this.miniMode;
        }
        this.miniMode = !this.miniMode;
        this.applyMiniMode();
        this.deps.onMiniModeChange?.(this.miniMode);
        this.deps.notify?.("info", this.miniMode ? "已开启极窄迷你模式（单列无遮挡，Alt+M 切换）" : "已切换为标准模式");
        return this.miniMode;
    }

export function syncMiniViewTabs(this: DialogRuntime): void {
        if (!this.miniViewTabsEl) return;
        if (this.currentScope === "clipboard") this.miniViewTab = "clipboard";
        else if (this.currentScope === "favorites") this.miniViewTab = "favorites";
        else if (this.miniViewTab === "clipboard" || this.miniViewTab === "favorites") this.miniViewTab = "home";

        this.miniViewTabsEl.querySelectorAll<HTMLButtonElement>(".xlc-mini-view-tab").forEach((btn) => {
            const active = btn.dataset.miniTab === this.miniViewTab;
            btn.classList.toggle("xlc-mini-view-tab--active", active);
            btn.setAttribute("aria-selected", String(active));
        });
    }

export function scheduleHideMiniPreviewPopover(this: DialogRuntime): void {
        if (this.miniPreviewTimer) {
            clearTimeout(this.miniPreviewTimer);
            this.miniPreviewTimer = null;
        }
        if (this.miniPreviewHideTimer) {
            clearTimeout(this.miniPreviewHideTimer);
        }
        this.miniPreviewHideTimer = setTimeout(() => {
            this.hideMiniPreviewPopover();
        }, 160);
    }

export function hideMiniPreviewPopover(this: DialogRuntime): void {
        if (this.miniPreviewTimer) {
            clearTimeout(this.miniPreviewTimer);
            this.miniPreviewTimer = null;
        }
        if (this.miniPreviewHideTimer) {
            clearTimeout(this.miniPreviewHideTimer);
            this.miniPreviewHideTimer = null;
        }
        this.miniPreviewActiveEntryId = null;
        this.hideMiniPreviewPopoverDOM();
    }

export function syncMiniChipsExpandButton(this: DialogRuntime, catCount?: number): void {
        if (!this.miniChipsExpandBtn) return;
        const count = catCount ?? (this.miniCategoryChipsEl?.querySelectorAll('[data-xlc-control^="search.mini.chip.cat-"]').length ?? 0);
        if (count === 0) {
            this.miniChipsExpandBtn.style.display = "none";
            return;
        }
        this.miniChipsExpandBtn.style.display = "";
        this.miniChipsExpandBtn.textContent = this.miniChipsExpanded ? "收起 ▴" : `全部 ${count} 类 ▾`;
    }

export function setMiniCollapsed(this: DialogRuntime, collapsed: boolean): boolean {
        this.miniCollapsed = collapsed;
        this.applyMiniCollapse();
        this.deps.onMiniCollapsedChange?.(this.miniCollapsed);
        if (!collapsed) {
            this.focusInput();
        }
        return this.miniCollapsed;
    }

export function toggleMiniCollapse(this: DialogRuntime): boolean {
        return this.setMiniCollapsed(!this.miniCollapsed);
    }

export function getMiniMode(this: DialogRuntime): boolean {
        return this.miniMode;
    }

export function getMiniCollapsed(this: DialogRuntime): boolean {
        return this.miniCollapsed;
    }

export function getMiniPosition(this: DialogRuntime): MiniPosition | undefined {
        return this.miniPosition;
    }

export function getCollapsedPillElement(this: DialogRuntime): HTMLElement | null {
        return this.collapsedPillEl;
    }

export function toggleDensity(this: DialogRuntime): "comfortable" | "compact" {
        this.density = this.density === "compact" ? "comfortable" : "compact";
        this.applyDensity();
        this.deps.onDensityChange?.(this.density);
        this.deps.notify?.("info", this.density === "compact" ? "已切换为紧凑单行视图 (Alt+V 切换)" : "已切换为舒适卡片视图 (Alt+V 切换)");
        return this.density;
    }

export function toggleQuickLook(this: DialogRuntime): boolean {
        if (this.quickLookOpen) {
            this.closeQuickLook();
            return true;
        }
        return this.openQuickLook();
    }

export function toggleQuickLookPublic(this: DialogRuntime): boolean {
        return this.toggleQuickLook();
    }

export function isQuickLookOpen(this: DialogRuntime): boolean {
        return this.quickLookOpen;
    }

export function getDensity(this: DialogRuntime): "comfortable" | "compact" {
        return this.density;
    }

export function getTypeLabel(this: DialogRuntime, itemType: string | undefined): string {
        return resolveItemTypeLabel(itemType, this.deps.t);
    }

export function isPinWindow(this: DialogRuntime): boolean {
        return this.pinWindow;
    }

export function hasActiveEntry(this: DialogRuntime): boolean {
        return this.activeIndex >= 0 && this.activeIndex < this.results.length;
    }

export function getActiveEntry(this: DialogRuntime): SearchEntry | null {
        return this.results[this.activeIndex] ?? null;
    }

export function getEntryById(this: DialogRuntime, itemId: string): SearchEntry | null {
        return this.results.find((r) => r.id === itemId) ?? null;
    }

export function isNonModalMode(this: DialogRuntime): boolean {
        return Boolean((!this.deps.isMobile() && (this.miniMode || this.pinWindow || this.desktopFloating)) || (this.miniMode && !this.deps.isMobile()) || this.pinWindow);
    }
