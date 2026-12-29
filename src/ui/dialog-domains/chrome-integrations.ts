// T-W3-09：dialog.ts 六域拆解（chrome-integrations 域）。函数以 this: any 绑定 CommonSearchDialog 实例，保持行为与原方法一致。
import type {DialogRuntime} from "./runtime";
import { lvNotify } from "../../libs/lv-notice-kit";
import { openTextPromptDialog } from "../dialog-dom";
import { toErrorMessage } from "../../model/errors";
import { SearchEntry } from "../../model/search";
import { SearchScope } from "../empty-state";
import { createGmSvg, getGmTypeLabel, mapItemTypeToIconKind } from "../gm-icons";
import { LexiconView } from "../lexicon-view";
import { LexiconAiDialog } from "../lexicon-ai-dialog";
import { LexiconEntryDialog } from "../lexicon-entry-dialog";
import { LexiconImportDialog } from "../lexicon-import-dialog";
import { LexiconExportDialog } from "../lexicon-export-dialog";
import {formatRelativeTime} from "../../model/relative-time";

export function buildGmRail(this: DialogRuntime): HTMLElement {
        const rail = document.createElement("aside");
        rail.className = "xlc-gm-rail";
        rail.setAttribute("aria-label", "常用分类与导航");
        rail.dataset.xlcControl = "gm.rail";

        const brand = document.createElement("div");
        brand.className = "xlc-gm-rail-brand";
        const brandLeft = document.createElement("div");
        brandLeft.className = "xlc-gm-rail-brand-left";
        const mark = document.createElement("div");
        mark.className = "xlc-gm-rail-mark";
        mark.setAttribute("aria-hidden", "true");
        mark.textContent = "常";
        const brandText = document.createElement("div");
        brandText.className = "xlc-gm-rail-brand-text";
        const brandTitle = document.createElement("b");
        brandTitle.textContent = this.deps.t("pluginName") || "小驴常用";
        const brandSub = document.createElement("small");
        brandSub.textContent = this.deps.t("gm.brandSubtitle");
        brandText.append(brandTitle, brandSub);
        brandLeft.append(mark, brandText);

        const paletteSwitchBtn = document.createElement("button");
        paletteSwitchBtn.type = "button";
        paletteSwitchBtn.className = "b3-button b3-button--text xlc-gm-btn-xs";
        paletteSwitchBtn.dataset.xlcControl = "gm.rail.palette";
        paletteSwitchBtn.title = this.deps.t("gm.paletteTitle");
        paletteSwitchBtn.setAttribute("aria-label", this.deps.t("gm.paletteAria"));
        paletteSwitchBtn.appendChild(createGmSvg("search", "xlc-gm-svg xlc-gm-svg--sm"));
        paletteSwitchBtn.addEventListener("click", () => this.toggleMiniMode());
        brand.append(brandLeft, paletteSwitchBtn);
        rail.appendChild(brand);

        const quickBtn = document.createElement("button");
        quickBtn.type = "button";
        quickBtn.className = "xlc-gm-rail-quick-btn";
        quickBtn.dataset.xlcControl = "gm.rail.new";
        quickBtn.appendChild(createGmSvg("plus", "xlc-gm-svg xlc-gm-svg--sm"));
        const quickBtnLbl = document.createElement("span");
        quickBtnLbl.textContent = this.deps.t("gm.favorite");
        quickBtn.appendChild(quickBtnLbl);
        quickBtn.addEventListener("click", () => this.deps.newItem());
        rail.appendChild(quickBtn);

        const quickSecHead = document.createElement("div");
        quickSecHead.className = "xlc-gm-rail-sec-head";
        quickSecHead.textContent = this.deps.t("gm.quickViews");
        rail.appendChild(quickSecHead);

        const mkRailBtn = (
            key: string,
            icon: "all" | "star" | "clock" | "clipboard" | "folder",
            label: string,
            onClick: () => void,
        ): HTMLButtonElement => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "xlc-gm-rail-btn";
            btn.dataset.gmNav = key;
            btn.dataset.xlcControl = `gm.rail.${key}`;
            const mainSpan = document.createElement("span");
            mainSpan.className = "xlc-gm-rail-btn-main";
            mainSpan.appendChild(createGmSvg(icon, "xlc-gm-svg xlc-gm-svg--sm"));
            const textSpan = document.createElement("span");
            textSpan.textContent = label;
            mainSpan.appendChild(textSpan);
            const countSpan = document.createElement("span");
            countSpan.className = "xlc-gm-rail-count";
            countSpan.dataset.gmCountFor = key;
            btn.append(mainSpan, countSpan);
            btn.addEventListener("click", onClick);
            return btn;
        };

        const switchView = (scope: SearchScope, catPath = "", featured = false) => {
            this.hideLexiconView();
            this.featuredViewActive = featured;
            this.activeCategoryPath = catPath;
            this.currentScope = scope;
            this.deps.setFilters({ ...this.deps.getFilters(), category: catPath });
            const categorySelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-category-select");
            if (categorySelect) categorySelect.value = catPath;
            this.syncScopeChips();
            this.syncCategoryTreeActive();
            void this.refresh();
        };

        rail.appendChild(mkRailBtn("all", "all", this.deps.t("gm.all"), () => switchView("all")));
        rail.appendChild(mkRailBtn("favorites", "star", this.deps.t("gm.pinned"), () => switchView("favorites")));
        rail.appendChild(mkRailBtn("recent", "clock", this.deps.t("gm.recent"), () => switchView("recent")));
        rail.appendChild(mkRailBtn("clipboard", "clipboard", this.deps.t("gm.clipboardHistory"), () => switchView("clipboard")));
        if (this.deps.lexicon) {
            rail.appendChild(mkRailBtn("lexicon", "folder", this.deps.t("gm.lexicon"), () => { void this.showLexiconView(); }));
        }

        const groupSecRow = document.createElement("div");
        groupSecRow.className = "xlc-gm-rail-sec-row";
        const groupSecHead = document.createElement("div");
        groupSecHead.className = "xlc-gm-rail-sec-head";
        groupSecHead.textContent = this.deps.t("gm.groups");
        const groupAddBtn = document.createElement("button");
        groupAddBtn.type = "button";
        groupAddBtn.className = "xlc-gm-rail-add-btn";
        groupAddBtn.dataset.xlcControl = "gm.rail.add-group";
        groupAddBtn.title = this.deps.t("gm.newGroup");
        groupAddBtn.setAttribute("aria-label", this.deps.t("gm.newGroup"));
        groupAddBtn.textContent = "+";
        groupAddBtn.addEventListener("click", () => {
            openTextPromptDialog({
                title: this.dualT("dualPanel.addGroupTitle", "新建常用语分类"),
                label: this.dualT("dualPanel.groupNameLabel", "分类名称（支持层级路径，例如：工作模板 或 售后/退款）"),
                placeholder: this.dualT("dualPanel.groupNamePlaceholder", "例如：工作模板"),
                confirmText: this.dualT("dualPanel.createAndEnter", "创建并进入"),
                cancelText: this.dualT("dualPanel.cancel", "取消"),
                onConfirm: (catName) => {
                    const cleanName = catName.trim();
                    if (!cleanName) return false;
                    if (!this.cachedCategories.includes(cleanName)) {
                        this.cachedCategories.push(cleanName);
                    }
                    switchView("all", cleanName);
                    this.renderGmRailGroups();
                    return true;
                },
            });
        });
        groupSecRow.append(groupSecHead, groupAddBtn);
        rail.appendChild(groupSecRow);

        const groupsHost = document.createElement("div");
        groupsHost.className = "xlc-gm-rail-groups";
        this.gmRailGroupsEl = groupsHost;
        rail.appendChild(groupsHost);

        const spacer = document.createElement("div");
        spacer.className = "xlc-gm-rail-spacer";
        rail.appendChild(spacer);

        const foot = document.createElement("div");
        foot.className = "xlc-gm-rail-foot";
        const settingsBtn = document.createElement("button");
        settingsBtn.type = "button";
        settingsBtn.className = "xlc-gm-rail-btn";
        settingsBtn.dataset.xlcControl = "gm.rail.settings";
        const sMain = document.createElement("span");
        sMain.className = "xlc-gm-rail-btn-main";
        sMain.appendChild(createGmSvg("settings", "xlc-gm-svg xlc-gm-svg--sm"));
        const sTxt = document.createElement("span");
        sTxt.textContent = this.deps.t("gm.settings");
        sMain.appendChild(sTxt);
        settingsBtn.appendChild(sMain);
        settingsBtn.addEventListener("click", () => {
            this.destroy(true);
            this.deps.openSetup();
        });
        foot.appendChild(settingsBtn);
        rail.appendChild(foot);

        this.renderGmRailGroups();
        return rail;
    }

export function renderGmRecentClipStrip(this: DialogRuntime): void {
        if (!this.gmRecentClipSectionEl || !this.gmRecentClipListEl) return;
        const typeVal = this.deps.getFilters().type;
        const showStrip = !this.miniMode
            && this.currentScope === "all"
            && !this.lastQueryText
            && !this.activeCategoryPath
            && !this.featuredViewActive
            && !typeVal;

        if (!showStrip) {
            this.gmRecentClipSectionEl.hidden = true;
            this.gmRecentClipListEl.replaceChildren();
            return;
        }

        const history = this.deps.getClipboardHistory ? this.deps.getClipboardHistory() : [];
        this.gmRecentClipSectionEl.hidden = false;
        if (this.gmRecentClipCountEl) {
            this.gmRecentClipCountEl.textContent = history.length > 0 ? `${Math.min(history.length, 3)} / ${history.length}` : "";
        }
        if (this.gmRecentClipViewAllBtn) {
            this.gmRecentClipViewAllBtn.textContent = history.length > 0 ? `查看全部 (${history.length}) →` : "查看全部 →";
        }
        if (this.gmRecentClipToggleBtn) {
            this.gmRecentClipToggleBtn.textContent = this.homeRecentClipCollapsed ? "展开 ▾" : "折叠 ▴";
            this.gmRecentClipToggleBtn.setAttribute("aria-expanded", String(!this.homeRecentClipCollapsed));
        }

        this.gmRecentClipListEl.hidden = this.homeRecentClipCollapsed;
        this.gmRecentClipListEl.replaceChildren();
        if (this.homeRecentClipCollapsed) return;

        if (history.length === 0) {
            const emptyLine = document.createElement("div");
            emptyLine.className = "xlc-gm-recent-clip-empty";
            emptyLine.dataset.xlcControl = "gm.recent-clip.empty";
            emptyLine.textContent = "暂无剪贴板记录，复制文本后将自动出现于此";
            this.gmRecentClipListEl.appendChild(emptyLine);
            return;
        }

        const latestThree = history.slice(0, 3);
        latestThree.forEach((item, idx) => {
            const row = document.createElement("div");
            row.className = "xlc-gm-recent-clip-row";
            row.dataset.xlcControl = `gm.recent-clip.row.${idx}`;

            const summaryWrap = document.createElement("div");
            summaryWrap.className = "xlc-gm-recent-clip-main";
            const textSpan = document.createElement("span");
            textSpan.className = "xlc-gm-recent-clip-text";
            const singleLine = item.text.trim().replace(/[\r\n]+/g, " ") || item.text;
            textSpan.textContent = singleLine;
            textSpan.title = item.text.length > 300 ? item.text.slice(0, 300) + "…" : item.text;
            const timeSpan = document.createElement("span");
            timeSpan.className = "xlc-gm-recent-clip-time";
            timeSpan.textContent = formatRelativeTime(item.copiedAt);
            summaryWrap.append(textSpan, timeSpan);

            const ops = document.createElement("div");
            ops.className = "xlc-gm-recent-clip-ops";
            const copyOnly = this.mobilePrimaryIsCopy();

            const insertBtn = document.createElement("button");
            insertBtn.type = "button";
            insertBtn.className = "b3-button b3-button--small xlc-gm-row-insert";
            insertBtn.dataset.xlcControl = `gm.recent-clip.insert.${idx}`;
            insertBtn.textContent = this.deps.t("insert") && this.deps.t("insert") !== "insert" ? this.deps.t("insert") : "插入";
            insertBtn.title = "直接插入到当前思源文档光标处";
            insertBtn.setAttribute("aria-label", "插入剪贴板内容");
            if (copyOnly) {
                insertBtn.style.display = "none";
                insertBtn.disabled = true;
            }
            insertBtn.addEventListener("click", (ev) => {
                ev.stopPropagation();
                void this.insertClipDirect(item.text);
            });

            const copyBtn = document.createElement("button");
            copyBtn.type = "button";
            copyBtn.className = copyOnly
                ? "b3-button b3-button--small xlc-gm-row-insert"
                : "b3-button b3-button--text b3-button--small xlc-gm-row-copy";
            copyBtn.dataset.xlcControl = `gm.recent-clip.copy.${idx}`;
            copyBtn.textContent = this.deps.t("copy") && this.deps.t("copy") !== "copy" ? this.deps.t("copy") : "复制";
            copyBtn.title = "复制到系统剪贴板";
            copyBtn.setAttribute("aria-label", "复制剪贴板内容");
            copyBtn.addEventListener("click", async (ev) => {
                ev.stopPropagation();
                const ok = await this.deps.copyText(item.text);
                if (ok) {
                    lvNotify.inline(copyBtn, "已复制");
                } else {
                    this.deps.notify?.("error", this.deps.t("copyFailed") || "复制失败");
                }
            });

            const saveBtn = document.createElement("button");
            saveBtn.type = "button";
            saveBtn.className = "b3-button b3-button--text b3-button--small xlc-gm-recent-clip-save";
            saveBtn.dataset.xlcControl = `gm.recent-clip.save.${idx}`;
            saveBtn.textContent = "存为常用";
            saveBtn.title = "打开捕获表单并预填该剪贴板正文";
            saveBtn.setAttribute("aria-label", "存为常用");
            saveBtn.addEventListener("click", (ev) => {
                ev.stopPropagation();
                this.saveClipToCommonViaForm(item.text);
            });

            ops.append(insertBtn, copyBtn, saveBtn);
            row.append(summaryWrap, ops);
            this.gmRecentClipListEl!.appendChild(row);
        });
    }

export function syncGmChrome(this: DialogRuntime): void {
        const allMeta: [string, string] = [this.deps.t("gm.all"), this.deps.t("gm.mainSubtitle")];
        const headingMap: Record<string, [string, string]> = {
            all: allMeta,
            favorites: [this.deps.t("gm.pinned"), this.deps.t("gm.subFavorites")],
            recent: [this.deps.t("gm.recent"), this.deps.t("gm.subRecent")],
            clipboard: [this.deps.t("gm.clipboardHistory"), this.deps.t("gm.subClipboard")],
            "current-doc": [this.deps.t("scopeCurrentDoc"), this.deps.t("gm.subCurrentDoc")],
            "all-notes": [this.deps.t("scopeAllNotes"), this.deps.t("gm.subAllNotes")],
            lexicon: [this.deps.t("gm.lexicon"), this.deps.t("gm.subLexicon")],
        };
        const [headingText, subText]: [string, string] = this.lexiconActive
            ? headingMap.lexicon ?? allMeta
            : this.activeCategoryPath
                ? [this.activeCategoryPath, this.deps.t("gm.subCategory")]
                : this.uncategorizedViewActive && this.currentScope === "all"
                    ? [this.deps.t("categoryTreeUncategorized"), this.deps.t("gm.subCategory")]
                    : (headingMap[this.currentScope] ?? allMeta);

        if (this.gmMainHeadingEl) this.gmMainHeadingEl.textContent = headingText;
        if (this.gmMainSubEl) this.gmMainSubEl.textContent = subText;
        if (this.gmPhoneTitleEl) this.gmPhoneTitleEl.textContent = headingText;
        const filtering = this.hasLibraryFilterActive();
        if (this.gmListLabelEl) {
            this.gmListLabelEl.textContent = (this.currentScope === "all" && !this.activeCategoryPath && !this.lastQueryText)
                ? this.deps.t("gm.listAllGroups")
                : headingText;
        }
        if (this.gmListCountEl) {
            const totalCount = this.getLibraryTotalCount();
            if (filtering && this.currentScope === "all" && totalCount !== null) {
                this.gmListCountEl.textContent = this.deps.t("gm.matchCount", String(this.results.length), String(totalCount));
            } else {
                this.gmListCountEl.textContent = this.deps.t("gm.listCount", String(this.currentScope === "all" && totalCount !== null ? totalCount : this.results.length));
            }
        }

        if (this.gmTypeSelectEl) {
            this.gmTypeSelectEl.value = this.deps.getFilters().type || "";
        }
        if (this.gmSortSelectEl) {
            this.gmSortSelectEl.value = this.deps.getSort();
        }

        if (this.gmRailEl) {
            this.gmRailEl.querySelectorAll<HTMLButtonElement>(".xlc-gm-rail-btn").forEach((btn) => {
                const nav = btn.dataset.gmNav;
                const cat = btn.dataset.gmCat;
                let active = false;
                if (nav === "lexicon") {
                    active = this.lexiconActive;
                } else if (this.lexiconActive) {
                    active = false;
                } else if (cat) {
                    active = this.currentScope === "all" && this.activeCategoryPath === cat;
                } else if (nav === "all") {
                    active = this.currentScope === "all" && !this.activeCategoryPath && !this.featuredViewActive;
                } else if (nav) {
                    active = this.currentScope === nav;
                }
                btn.classList.toggle("is-active", active);
            });
            const clipsCount = this.deps.getClipboardHistory ? this.deps.getClipboardHistory().length : 0;
            const clipBadge = this.gmRailEl.querySelector<HTMLElement>('[data-gm-count-for="clipboard"]');
            if (clipBadge) clipBadge.textContent = clipsCount > 0 ? String(clipsCount) : "";
            const lexBadge = this.gmRailEl.querySelector<HTMLElement>('[data-gm-count-for="lexicon"]');
            if (lexBadge) {
                const count = this.deps.lexicon?.bridge?.getEntries?.().length ?? 0;
                lexBadge.textContent = count > 0 ? String(count) : "";
            }
            const allEntries = this.safeGetAllEntries();
            const totalCount = this.getLibraryTotalCount();
            if (totalCount !== null) {
                const allBadge = this.gmRailEl.querySelector<HTMLElement>('[data-gm-count-for="all"]');
                if (allBadge) allBadge.textContent = String(totalCount);
            }
            let favCount: number | null = null;
            if (allEntries !== undefined) {
                favCount = allEntries.filter((r) => !r.isOmni && this.deps.isFavorite(r.id)).length;
            } else if (this.cachedLibraryEntries.length > 0) {
                favCount = this.cachedLibraryEntries.filter((r) => !r.isOmni && this.deps.isFavorite(r.id)).length;
            } else if (this.currentScope === "favorites" && !this.hasLibraryFilterActive()) {
                favCount = this.results.filter((r) => !r.isOmni).length;
            }
            if (favCount !== null) {
                const favBadge = this.gmRailEl.querySelector<HTMLElement>('[data-gm-count-for="favorites"]');
                if (favBadge) favBadge.textContent = favCount > 0 ? String(favCount) : "";
            }
        }

        if (this.gmPhoneNavEl) {
            const key = this.lexiconActive
                ? "lexicon"
                : this.quickSearchActive
                    ? "search"
                    : this.currentScope === "favorites"
                        ? "favorites"
                        : (this.currentScope === "clipboard" ? "clipboard" : "all");
            this.gmPhoneNavEl.querySelectorAll<HTMLButtonElement>(".xlc-gm-phone-nav-item").forEach((b) => {
                const active = b.dataset.gmPhoneNav === key;
                b.classList.toggle("is-active", active);
                b.setAttribute("aria-selected", active ? "true" : "false");
            });
        }

        this.renderGmPinnedStrip();
        this.renderGmRecentClipStrip();
    }

export function destroy(this: DialogRuntime, suppressReturnToBackground = false): void {
        if (this.isDestroying) return;
        this.isDestroying = true;
        ++this.searchSeq;
        ++this.previewSeq;
        ++this.filterOptionsSeq;
        ++this.quickLookSeq;
        if (this.autoCloseTimer) {
            clearTimeout(this.autoCloseTimer);
            this.autoCloseTimer = null;
        }
        if (this.desktopFloatHandle) {
            try { this.desktopFloatHandle.close(); } catch {}
            this.desktopFloatHandle = null;
        }
        this.cleanupSemanticThinking();
        this.cleanupTransformThinking();
        this.hideMiniPreviewPopover();
        this.miniPreviewCache.clear();
        this.instantPlainCache.clear();
        this.clipboardPauseButtons.clear();
        this.mobileScrollBound = false;
        if (this.inputDebounce) {
            clearTimeout(this.inputDebounce);
            this.inputDebounce = null;
        }
        this.virtualListCleanup?.();
        this.virtualListCleanup = null;
        this.virtualEnsureIndex = null;
        this.visualViewportCleanup?.();
        this.visualViewportCleanup = null;
        this.syncMobileFilterToggleRef = null;
        this.longPressCancel?.();
        this.longPressCancel = null;
        this.dropCleanup?.();
        this.dropCleanup = null;
        if (this.dragOverlay) {
            this.dragOverlay.remove();
            this.dragOverlay = null;
        }
        if (this.menuDismiss) {
            this.menuDismiss();
            this.menuDismiss = null;
        }
        this.surfaceUnregister?.();
        this.surfaceUnregister = undefined;
        this.headerDragCleanup?.();
        this.headerDragCleanup = null;
        this.miniDragCleanup?.();
        this.miniDragCleanup = null;
        this.gmHeaderMoreCleanup?.();
        this.gmHeaderMoreCleanup = null;
        this.gmHeaderMoreDismiss?.();
        this.gmHeaderMoreDismiss = null;
        this.gmRailEl = null;
        this.gmRailGroupsEl = null;
        this.gmPinnedSectionEl = null;
        this.gmPinnedGridEl = null;
        this.gmRecentClipSectionEl = null;
        this.gmRecentClipListEl = null;
        this.gmRecentClipCountEl = null;
        this.gmRecentClipToggleBtn = null;
        this.gmRecentClipViewAllBtn = null;
        this.gmListCountEl = null;
        this.gmListLabelEl = null;
        this.gmMainHeadingEl = null;
        this.gmMainSubEl = null;
        this.gmPhoneTitleEl = null;
        this.gmPhoneNavEl = null;
        this.lexiconAiDialog?.destroy();
        this.lexiconAiDialog = null;
        this.lexiconEntryDialog?.destroy();
        this.lexiconEntryDialog = null;
        this.lexiconImportDialog?.destroy();
        this.lexiconImportDialog = null;
        this.lexiconExportDialog?.destroy();
        this.lexiconExportDialog = null;
        this.lexiconView?.destroy();
        this.lexiconView = null;
        this.lexiconHost = null;
        this.lexiconActive = false;
        this.quickSearchActive = false;
        this.lexiconTrapDetached = false;
        this.gmTypeSelectEl = null;
        this.gmSortSelectEl = null;
        this.categoryTreeEl = null;
        this.categoryTreeBodyEl = null;
        const wasNonModal = this.isNonModalMode();
        this.hostTrapDetached = false;
        const dlg = this.dialog;
        this.dialog = null;
        dlg?.destroy();
        if (this.deps.autoMinimizeOnDone && !suppressReturnToBackground) {
            this.deps.onReturnToBackground?.();
        }
        try {
            // 插入/复制动作已把焦点与光标交给编辑器；此时再 focus 旧节点会把光标拉回文首/末尾。
            if (!this.actionDispatched && !(wasNonModal && this.prevActiveElement?.closest?.(".protyle-wysiwyg"))) {
                this.prevActiveElement?.focus();
            }
        } catch {}
        this.prevActiveElement = null;
        this.isDestroying = false;
    }

export function setupDragAndPaste(this: DialogRuntime, root: HTMLElement): void {
        let dragDepth = 0;

        const showOverlay = (): void => {
            if (this.dragOverlay) return;
            const overlay = document.createElement("div");
            overlay.className = "xlc-drop-overlay";
            overlay.dataset.xlcControl = "search.drop";
            const text = document.createElement("span");
            text.className = "xlc-drop-text";
            text.textContent = "📥 " + this.deps.t("dropToAdd");
            overlay.appendChild(text);
            root.appendChild(overlay);
            this.dragOverlay = overlay;
        };

        const hideOverlay = (): void => {
            if (this.dragOverlay) {
                this.dragOverlay.remove();
                this.dragOverlay = null;
            }
        };

        const onDragEnter = (e: DragEvent): void => {
            const types = e.dataTransfer?.types;
            if (types && (types.includes("text/plain") || types.includes("text/uri-list") || types.includes("Files"))) {
                e.preventDefault();
                dragDepth++;
                showOverlay();
            }
        };

        const onDragOver = (e: DragEvent): void => {
            const types = e.dataTransfer?.types;
            if (types && (types.includes("text/plain") || types.includes("text/uri-list") || types.includes("Files"))) {
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
            }
        };

        const onDragLeave = (e: DragEvent): void => {
            e.preventDefault();
            dragDepth--;
            if (dragDepth <= 0) {
                dragDepth = 0;
                hideOverlay();
            }
        };

        const onDragEnd = (): void => {
            dragDepth = 0;
            hideOverlay();
        };

        const onDrop = (e: DragEvent): void => {
            e.preventDefault();
            dragDepth = 0;
            hideOverlay();
            const text = e.dataTransfer?.getData("text/plain") || e.dataTransfer?.getData("text/uri-list");
            if (text && text.trim() && this.deps.newWithContent) {
                this.destroy(true);
                this.deps.newWithContent(text.trim());
            }
        };

        const onPaste = (e: ClipboardEvent): void => {
            const active = document.activeElement as HTMLElement | null;
            // 焦点处于输入框（搜索框/筛选框/textarea 等）时，保留原生粘贴行为，供用户粘贴搜索关键词
            if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)) {
                return;
            }
            const text = e.clipboardData?.getData("text/plain");
            if (text && text.trim() && this.deps.newWithContent) {
                e.preventDefault();
                this.destroy(true);
                this.deps.newWithContent(text.trim());
            }
        };

        root.addEventListener("dragenter", onDragEnter);
        root.addEventListener("dragover", onDragOver);
        root.addEventListener("dragleave", onDragLeave);
        root.addEventListener("drop", onDrop);
        root.addEventListener("paste", onPaste);
        if (typeof window !== "undefined") {
            window.addEventListener("dragend", onDragEnd);
        }

        this.dropCleanup = () => {
            hideOverlay();
            root.removeEventListener("dragenter", onDragEnter);
            root.removeEventListener("dragover", onDragOver);
            root.removeEventListener("dragleave", onDragLeave);
            root.removeEventListener("drop", onDrop);
            root.removeEventListener("paste", onPaste);
            if (typeof window !== "undefined") {
                window.removeEventListener("dragend", onDragEnd);
            }
        };
    }

export function renderGmPinnedStrip(this: DialogRuntime): void {
        if (!this.gmPinnedSectionEl || !this.gmPinnedGridEl) return;
        const typeVal = this.deps.getFilters().type;
        const showPinned = !this.miniMode
            && this.currentScope === "all"
            && !this.lastQueryText
            && !this.activeCategoryPath
            && !this.featuredViewActive
            && !typeVal;

        const pinnedEntries = showPinned
            ? this.results.filter((e) => !e.isOmni && this.deps.isFavorite(e.id)).slice(0, 6)
            : [];

        if (!showPinned || pinnedEntries.length === 0) {
            this.gmPinnedSectionEl.hidden = true;
            this.gmPinnedGridEl.replaceChildren();
            return;
        }

        this.gmPinnedSectionEl.hidden = false;
        this.gmPinnedGridEl.replaceChildren();
        for (const entry of pinnedEntries) {
            const idx = this.results.indexOf(entry);
            const card = document.createElement("div");
            card.className = "xlc-gm-pin-card" + (idx === this.activeIndex ? " is-selected" : "");
            card.dataset.xlcControl = `gm.pinned.${entry.id}`;

            const left = document.createElement("div");
            left.className = "xlc-gm-pin-card-left";
            const icBox = document.createElement("div");
            icBox.className = "xlc-gm-type-ic-box";
            icBox.appendChild(createGmSvg(mapItemTypeToIconKind(entry.itemType), "xlc-gm-svg xlc-gm-svg--sm"));
            const textWrap = document.createElement("div");
            textWrap.className = "xlc-gm-pin-card-text";
            const titleEl = document.createElement("div");
            titleEl.className = "xlc-gm-pin-card-title";
            titleEl.textContent = entry.title || this.deps.t("unknownType");
            const subEl = document.createElement("div");
            subEl.className = "xlc-gm-pin-card-sub";
            if (entry.shortcode) {
                const scTag = document.createElement("span");
                scTag.className = "xlc-gm-code-tag";
                scTag.textContent = entry.shortcode;
                subEl.appendChild(scTag);
            }
            const useCount = this.usageCounts.get(entry.id) ?? 0;
            const subParts = [entry.alias || entry.category || getGmTypeLabel(entry.itemType)];
            if (useCount > 0) subParts.push(`${useCount} 次`);
            const subTxt = document.createElement("span");
            subTxt.textContent = subParts.filter(Boolean).join(" · ");
            subEl.appendChild(subTxt);
            textWrap.append(titleEl, subEl);
            left.append(icBox, textWrap);

            const insertBtn = document.createElement("button");
            insertBtn.type = "button";
            insertBtn.className = "b3-button b3-button--text xlc-gm-btn-xs";
            insertBtn.textContent = this.mobilePrimaryIsCopy() ? "复制" : "插入";
            insertBtn.title = "一键使用";
            insertBtn.addEventListener("click", (ev) => {
                ev.stopPropagation();
                void this.runPrimary(entry);
            });

            card.append(left, insertBtn);
            card.addEventListener("click", () => {
                if (idx >= 0) {
                    this.activeIndex = idx;
                    this.activeProvider = -1;
                    this.paintActive();
                    this.updatePreview(entry.id);
                    this.renderGmPinnedStrip();
                }
            });
            this.gmPinnedGridEl.appendChild(card);
        }
    }

export function renderGmRailGroups(this: DialogRuntime): void {
        if (!this.gmRailGroupsEl) return;
        this.gmRailGroupsEl.replaceChildren();
        const cats = this.cachedCategories || [];
        if (cats.length === 0) {
            const emptyHint = document.createElement("div");
            emptyHint.className = "xlc-cat-empty-hint";
            emptyHint.textContent = this.dualT("dualPanel.emptyGroups", "暂无自定义分组");
            this.gmRailGroupsEl.appendChild(emptyHint);
            this.syncGmChrome();
            return;
        }
        for (const cat of cats) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "xlc-gm-rail-btn";
            btn.dataset.gmCat = cat;
            btn.dataset.xlcControl = `gm.rail.cat.${cat}`;
            const mainSpan = document.createElement("span");
            mainSpan.className = "xlc-gm-rail-btn-main";
            mainSpan.appendChild(createGmSvg("folder", "xlc-gm-svg xlc-gm-svg--sm"));
            const textSpan = document.createElement("span");
            textSpan.textContent = cat;
            textSpan.title = cat;
            mainSpan.appendChild(textSpan);
            btn.appendChild(mainSpan);
            btn.addEventListener("click", () => {
                this.featuredViewActive = false;
                this.activeCategoryPath = cat;
                this.currentScope = "all";
                this.deps.setFilters({ ...this.deps.getFilters(), category: cat });
                const categorySelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-category-select");
                if (categorySelect) categorySelect.value = cat;
                this.syncScopeChips();
                this.syncCategoryTreeActive();
                void this.refresh();
            });
            this.gmRailGroupsEl.appendChild(btn);
        }
        this.syncGmChrome();
    }

export function createLexiconView(this: DialogRuntime): void {
        const integration = this.deps.lexicon;
        if (!integration || !this.lexiconHost) return;
        const bridge = integration.bridge;
        this.lexiconView = new LexiconView(this.lexiconHost, {
            getEntries: () => bridge.getEntries(),
            isBound: () => bridge.isBound(),
            getDocPath: () => bridge.getDocPathLabel(),
            onInsert: async (entry) => {
                const text = (entry.kind === "term" ? entry.title : (entry.bodyPreview || entry.title) || "").trim();
                if (!text) throw new Error("条目没有可插入的内容");
                const ok = await this.deps.insertRaw(text);
                if (!ok) throw new Error("插入失败，请确认当前有打开的文档");
                this.deps.recordUsage?.(entry.id);
                bridge.refreshUsage();
                this.lexiconView?.refresh();
            },
            onCopy: async (entry) => {
                const text = (entry.kind === "term" ? entry.title : (entry.bodyPreview || entry.title) || "").trim();
                if (!text) throw new Error("条目没有可复制的内容");
                const ok = await this.deps.copyText(text);
                if (!ok) throw new Error("复制失败");
                this.deps.recordUsage?.(entry.id);
                bridge.refreshUsage();
                this.lexiconView?.refresh();
            },
            onOpenSource: async (entry) => {
                if (entry.blockId && this.deps.openDocBlock) {
                    await this.deps.openDocBlock(entry.blockId);
                    return;
                }
                bridge.openDoc(entry.blockId);
            },
            onPreviewMetaEdit: (entry, patch) => bridge.previewMetaEdit(entry, patch),
            onApplyMetaEdit: (entry, patch, token) => bridge.applyMetaEdit(entry, patch, token),
            onRequestAi: () => this.openLexiconAiDialog(),
            onCreateEntry: (kind) => this.openLexiconEntryDialog(kind),
            onCreateFromClipboard: () => { void this.openLexiconEntryFromClipboard(); },
            onImportEntries: () => this.openLexiconImportDialog(),
            onRequestExport: () => this.openLexiconExportDialog(),
            onOpenDoc: () => { bridge.openDoc(); },
            onClose: () => { this.dialog?.destroy(); },
            onRefresh: async () => {
                await bridge.refresh();
            },
            getLoadError: () => integration.bridge.getLastError(),
            onBindDoc: async () => {
                const result = await bridge.bindCurrentDoc();
                if (!result.ok) throw new Error(result.message || "绑定失败");
                await bridge.refresh();
            },
            onCreateDoc: async () => {
                const result = await bridge.createDefaultDoc();
                if (!result.ok) throw new Error(result.message || "新建失败");
                await bridge.refresh();
            },
            onNotify: this.deps.notify ? (message, kind) => this.deps.notify?.(kind, message) : undefined,
            t: this.deps.t,
        });
    }

export async function showLexiconView(this: DialogRuntime): Promise<void> {
        const integration = this.deps.lexicon;
        if (!integration || !this.lexiconHost) {
            this.deps.notify?.("error", "个人词库尚未接线");
            return;
        }
        this.lexiconActive = true;
        this.quickSearchActive = false;
        this.lexiconHost.parentElement?.classList.add("xlc-gm-lexicon-active");
        // 先挂载视图并显示加载态，再异步读取词库：大词库读取期间不再出现整页空白。
        if (!this.lexiconView) this.createLexiconView();
        this.syncGmChrome();
        this.lexiconView?.setLoading(true);
        try {
            await integration.bridge.refresh();
            const error = integration.bridge.getLastError();
            this.lexiconView?.setLoading(false, error);
            this.syncGmChrome();
            if (error) this.deps.notify?.("error", "词库读取失败，请检查绑定的《个人词库》文档是否可读。");
        } catch (err) {
            const message = toErrorMessage(err);
            this.lexiconView?.setLoading(false, message);
            this.deps.notify?.("error", message);
        }
    }

export function hideLexiconView(this: DialogRuntime): void {
        if (!this.lexiconActive) return;
        this.lexiconAiDialog?.close();
        this.lexiconEntryDialog?.close();
        this.lexiconImportDialog?.close();
        this.lexiconExportDialog?.close();
        this.lexiconActive = false;
        this.lexiconHost?.parentElement?.classList.remove("xlc-gm-lexicon-active");
        this.syncGmChrome();
    }

export function openLexiconAiDialog(this: DialogRuntime): void {
        const integration = this.deps.lexicon;
        if (!integration) return;
        if (!integration.bridge.isBound()) {
            this.deps.notify?.("error", "请先在词库空态或设置中绑定《个人词库》");
            return;
        }
        this.lexiconAiDialog?.destroy();
        this.lexiconAiDialog = new LexiconAiDialog({
            service: integration.createAiService(),
            getSource: integration.getSource,
            dedupe: (candidate) => integration.bridge.dedupeCandidate({title: candidate.text, aliases: candidate.aliases}),
            onConfirm: async (candidates) => {
                const result = await integration.bridge.addCandidates(candidates);
                if (result.ok) {
                    this.lexiconView?.refresh();
                    this.syncGmChrome();
                }
                return {ok: result.ok, added: result.added, skipped: result.skipped, message: result.message};
            },
            onNotify: (message, kind) => this.deps.notify?.(kind, message),
            onOpen: () => this.detachLexiconHostTrap(),
            onClose: () => this.attachLexiconHostTrap(),
            t: this.deps.t,
        });
        this.lexiconAiDialog.open();
    }

export function openLexiconEntryDialog(this: DialogRuntime, kind: "term" | "phrase", initial: {title?: string; body?: string; sourceLabel?: string} = {}): void {
        const integration = this.deps.lexicon;
        if (!integration) return;
        if (!integration.bridge.isBound()) {
            this.deps.notify?.("error", "请先绑定《个人词库》后再新建词条。");
            return;
        }
        this.lexiconEntryDialog?.destroy();
        this.lexiconEntryDialog = new LexiconEntryDialog({
            onSave: async (draft) => {
                const result = await integration.bridge.addDrafts([draft]);
                if (result.ok) this.lexiconView?.refresh();
                return result;
            },
            onClose: () => {
                this.lexiconEntryDialog = null;
            },
            t: this.deps.t,
        });
        this.lexiconEntryDialog.open({kind, ...initial});
    }

export async function openLexiconEntryFromClipboard(this: DialogRuntime): Promise<void> {
        const sync = this.deps.syncSystemClipboard;
        const text = sync ? await sync().catch(() => null) : null;
        if (!text || !text.trim()) {
            this.deps.notify?.("info", "剪贴板里没有可用的文本，或读取权限被拒绝。");
            return;
        }
        const lines = text.trim().split(/\r?\n/);
        const title = (lines[0] || "").trim().slice(0, 60);
        const body = lines.length > 1 ? lines.slice(1).join("\n").trim() : text.trim();
        this.openLexiconEntryDialog("phrase", {title, body, sourceLabel: "剪贴板"});
    }

export function openLexiconImportDialog(this: DialogRuntime): void {
        const integration = this.deps.lexicon;
        if (!integration) return;
        if (!integration.bridge.isBound()) {
            this.deps.notify?.("error", "请先绑定《个人词库》后再批量导入。");
            return;
        }
        this.lexiconImportDialog?.destroy();
        this.lexiconImportDialog = new LexiconImportDialog({
            preview: (drafts) => integration.bridge.previewDrafts(drafts),
            save: (drafts) => integration.bridge.addDrafts(drafts),
            onSaved: (added) => {
                this.lexiconView?.refresh();
                this.deps.notify?.("info", `已导入 ${added} 条词条。`);
            },
            onClose: () => { this.lexiconImportDialog = null; },
            t: this.deps.t,
        });
        this.lexiconImportDialog.open();
    }

export function openLexiconExportDialog(this: DialogRuntime): void {
        const integration = this.deps.lexicon;
        if (!integration) return;
        if (!integration.bridge.isBound()) {
            this.deps.notify?.("error", "请先绑定《个人词库》");
            return;
        }
        this.lexiconExportDialog?.destroy();
        this.lexiconExportDialog = new LexiconExportDialog({
            build: (target, options) => integration.bridge.buildExport(target, options),
            getEntryCount: () => integration.bridge.getEntries().length,
            getFilteredEntryIds: () => this.lexiconView?.getVisibleIds() ?? [],
            onAfterSave: (result) => integration.bridge.recordExportBaseline(result),
            onNotify: (message, kind) => this.deps.notify?.(kind, message),
            onOpen: () => this.detachLexiconHostTrap(),
            onClose: () => this.attachLexiconHostTrap(),
            t: this.deps.t,
        });
        this.lexiconExportDialog.open();
    }

export async function syncClipboardFromHeader(this: DialogRuntime): Promise<void> {
        try {
            const latest = await this.deps.syncSystemClipboard?.();
            if (latest) {
                this.deps.notify?.("info", "已读取最新系统剪贴板内容");
                if (this.clipPanelEl) this.renderClipPanelContent();
                if (this.gmRecentClipSectionEl) this.renderGmRecentClipStrip();
            } else {
                this.deps.notify?.("info", "剪贴板暂无新文本，或读取权限被拒绝");
            }
        } catch {
            this.deps.notify?.("error", "读取系统剪贴板失败，请检查浏览器权限");
        }
    }

export function detachLexiconHostTrap(this: DialogRuntime): void {
        if (this.lexiconTrapDetached) return;
        if (this.hostTrapDetached) {
            this.lexiconTrapDetached = true;
            return;
        }
        const trap = (this.dialog as unknown as {trapFocus?: EventListener})?.trapFocus;
        if (typeof trap === "function" && typeof document !== "undefined" && this.dialog?.element?.isConnected) {
            document.removeEventListener("keydown", trap, true);
            this.lexiconTrapDetached = true;
        }
    }

export function attachLexiconHostTrap(this: DialogRuntime): void {
        if (!this.lexiconTrapDetached) return;
        if (this.hostTrapDetached) {
            this.lexiconTrapDetached = false;
            return;
        }
        const trap = (this.dialog as unknown as {trapFocus?: EventListener})?.trapFocus;
        if (typeof trap === "function" && typeof document !== "undefined" && this.dialog?.element?.isConnected) {
            document.addEventListener("keydown", trap, true);
        }
        this.lexiconTrapDetached = false;
    }

export function hasLibraryFilterActive(this: DialogRuntime): boolean {
        const filters = this.deps.getFilters?.();
        return Boolean(
            (this.lastQueryText || "").trim()
            || this.activeCategoryPath
            || this.uncategorizedViewActive
            || (filters && (filters.type || filters.tag || filters.category)),
        );
    }

export function getLibraryTotalCount(this: DialogRuntime): number | null {
        const all = this.safeGetAllEntries();
        if (all) return all.length;
        if (this.cachedLibraryEntries.length > 0) return this.cachedLibraryEntries.length;
        if (this.currentScope === "all" && !this.hasLibraryFilterActive()) {
            return this.results.filter((r) => !r.isOmni).length;
        }
        return null;
    }

export function safeGetAllEntries(this: DialogRuntime): readonly SearchEntry[] | undefined {
        try {
            const all = this.deps.getAllEntries?.();
            return Array.isArray(all) ? all : undefined;
        } catch {
            return undefined;
        }
    }

export function getColumnResizers(this: DialogRuntime): { clip: HTMLElement | null; cat: HTMLElement | null; list: HTMLElement | null } {
        return { clip: this.clipResizerEl, cat: this.catResizerEl, list: this.listResizerEl };
    }

export function getPasteTrayItems(this: DialogRuntime): Array<{id: string; title: string; content?: string}> {
        return [...this.pasteTrayItems];
    }

export function isOpen(this: DialogRuntime): boolean {
        return Boolean(this.dialog && !this.isDestroying && this.dialog.element?.isConnected !== false);
    }

export function getPromoteLibraryEntries(this: DialogRuntime): readonly SearchEntry[] {
        const fromDeps = this.safeGetAllEntries() ?? [];
        if (fromDeps.length > 0) return fromDeps;
        return this.cachedLibraryEntries;
    }
