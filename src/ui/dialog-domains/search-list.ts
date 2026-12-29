// T-W3-09：dialog.ts 六域拆解（search-list 域）。函数以 this: any 绑定 CommonSearchDialog 实例，保持行为与原方法一致。
import type {DialogRuntime} from "./runtime";
import { lvLaunchpad, lvNotify } from "../../libs/lv-notice-kit";
import { ItemType } from "../../model/item";
import { calculateTextMetrics, formatReadingMetrics } from "../../model/text-metrics";
import { SearchEntry, SearchQuery, splitSearchTokens, parseSearchPrefix } from "../../model/search";
import { BatchTagCategoryPatch, BatchOperationReceipt } from "../../model/batch-ops";
import { hasDynamicMacros, expandMacroPreview } from "../../model/variables";
import { SearchScope } from "../empty-state";
import { findPinyinMatches } from "../../model/pinyin-tiny";
import { renderSafePreview, renderDualMacroPreview } from "../preview-renderer";

export function buildQuery(this: DialogRuntime): SearchQuery {
        const el = this.dialog?.element;
        const rawText = el?.querySelector<HTMLInputElement>(".xlc-search-input")?.value ?? "";
        const itemType = (el?.querySelector<HTMLSelectElement>(".xlc-type-select")?.value ?? "") as "" | ItemType;
        const tag = el?.querySelector<HTMLSelectElement>(".xlc-tag-select")?.value ?? "";
        const domCategory = el?.querySelector<HTMLSelectElement>(".xlc-category-select")?.value ?? "";
        const category = domCategory || this.activeCategoryPath || this.deps.getFilters().category || "";

        const explicitScopeMatch = rawText.trim().match(/(?:^|\s)scope:(all|favorites|fav|recent|clipboard|clip|current-doc|all-notes)(?:\s|$)/i);
        let explicitScope: SearchScope | undefined;
        if (explicitScopeMatch && explicitScopeMatch[1]) {
            const sc = explicitScopeMatch[1].toLowerCase();
            if (sc === "fav") explicitScope = "favorites";
            else if (sc === "clip") explicitScope = "clipboard";
            else explicitScope = sc as SearchScope;
        }
        const targetScope = explicitScope || this.currentScope;

        // 目标域为 all-notes / current-doc 时跳过 parseSearchPrefix，防止 @关键词 / type: / #标签 被误吃
        if (targetScope === "all-notes" || targetScope === "current-doc") {
            let text = rawText.trim();
            if (explicitScopeMatch) {
                text = text.replace(explicitScopeMatch[0], " ").replace(/\s+/g, " ").trim();
            }
            if (targetScope === "all-notes" && this.autoSwitchedToAllNotes) {
                const stripped = text.replace(/^(@|\/|sy:)/, "").trim();
                text = stripped || text;
            }
            return {
                text,
                itemType,
                tag,
                category,
                scope: targetScope,
            };
        }

        // 解析符号快捷前缀（#标签 / @分类 / type:类型 / scope:范围 · CAND-015 / TODO-FEAT-014）
        const parsed = parseSearchPrefix(rawText);
        const effectiveType = parsed.typeFilter || itemType;
        const effectiveTag = parsed.tagFilter || tag;
        const effectiveCategory = parsed.categoryFilter || category;
        const effectiveScope = parsed.scopeFilter || this.currentScope;

        const uncategorizedOnly = this.uncategorizedViewActive
            && effectiveScope === "all"
            && !effectiveCategory;
        if (!uncategorizedOnly) this.uncategorizedViewActive = false;
        return {
            text: parsed.cleanQuery,
            itemType: effectiveType,
            tag: effectiveTag,
            category: effectiveCategory,
            scope: effectiveScope,
            ...(uncategorizedOnly ? {uncategorizedOnly: true} : {}),
            ...(!this.deps.isMobile() ? {limit: 0} : {}),
        };
    }

export async function checkClipboardSmartMatch(this: DialogRuntime): Promise<void> {
        if (!this.deps.isClipboardSmartMatchEnabled?.() || !this.smartMatchBannerEl) return;
        try {
            if (!navigator.clipboard?.readText || (typeof window !== "undefined" && !window.isSecureContext)) return;
            const clipText = (await navigator.clipboard.readText() || "").trim();
            if (this.isDestroying || !this.dialog || !this.smartMatchBannerEl) return;
            if (clipText.length < 4) {
                this.smartMatchBannerEl.style.display = "none";
                return;
            }

            const matched = this.results.find((entry) => {
                const title = (entry.title || "").trim();
                const alias = (entry.alias || "").trim();
                const content = (entry.content || entry.summary || "").trim();
                if (title && (title.toLowerCase().startsWith(clipText.toLowerCase()) || clipText.toLowerCase().startsWith(title.toLowerCase()))) return true;
                if (alias && alias.toLowerCase() === clipText.toLowerCase()) return true;
                if (content && (content.toLowerCase().startsWith(clipText.toLowerCase()) || clipText.toLowerCase().startsWith(content.slice(0, 40).toLowerCase()))) return true;
                return false;
            });

            if (!matched) {
                this.smartMatchBannerEl.style.display = "none";
                return;
            }

            this.smartMatchBannerEl.innerHTML = "";
            this.smartMatchBannerEl.style.display = "flex";

            const bannerText = document.createElement("span");
            bannerText.className = "xlc-smart-match-text";
            bannerText.textContent = this.deps.t("clipboardSmartMatchBanner", matched.title);

            const replaceBtn = document.createElement("button");
            replaceBtn.type = "button";
            replaceBtn.className = "b3-button b3-button--small xlc-btn-primary";
            replaceBtn.textContent = "一键替换";
            replaceBtn.addEventListener("click", async () => {
                lvLaunchpad.haptic(12);
                const text = await this.resolveEntryFullText(matched);
                const ok = await this.deps.copyText(text);
                if (ok) {
                    bannerText.textContent = this.deps.t("clipboardSmartMatchDone");
                    lvNotify.inline(replaceBtn, "已复制");
                    setTimeout(() => {
                        if (this.smartMatchBannerEl) this.smartMatchBannerEl.style.display = "none";
                    }, 1500);
                }
            });

            const closeBtn = document.createElement("button");
            closeBtn.type = "button";
            closeBtn.className = "xlc-banner-close";
            closeBtn.textContent = "✕";
            closeBtn.addEventListener("click", () => {
                if (this.smartMatchBannerEl) this.smartMatchBannerEl.style.display = "none";
            });

            this.smartMatchBannerEl.append(bannerText, replaceBtn, closeBtn);
        } catch {
            // 用户未授权或环境限制时静默处理
        }
    }

export function renderMobileBreadcrumbs(this: DialogRuntime): void {
        if (!this.mobileBreadcrumbsEl || !this.deps.isMobile()) return;
        const currentFilters = this.deps.getFilters();
        const category = currentFilters.category?.trim();
        if (!category || !category.includes("/")) {
            this.mobileBreadcrumbsEl.style.display = "none";
            this.mobileBreadcrumbsEl.innerHTML = "";
            return;
        }

        this.mobileBreadcrumbsEl.innerHTML = "";
        this.mobileBreadcrumbsEl.style.display = "flex";

        const parts = category.split("/").filter(Boolean);
        const allBtn = document.createElement("button");
        allBtn.type = "button";
        allBtn.className = "xlc-breadcrumb-item";
        allBtn.textContent = "全部";
        allBtn.addEventListener("click", () => {
            this.deps.setFilters({ ...currentFilters, category: "" });
            void this.refresh();
        });
        this.mobileBreadcrumbsEl.appendChild(allBtn);

        let acc = "";
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            if (!part) continue;
            const sep = document.createElement("span");
            sep.className = "xlc-breadcrumb-sep";
            sep.textContent = "›";
            this.mobileBreadcrumbsEl.appendChild(sep);

            acc = acc ? `${acc}/${part}` : part;
            const targetCat = acc;
            const partBtn = document.createElement("button");
            partBtn.type = "button";
            partBtn.className = "xlc-breadcrumb-item" + (i === parts.length - 1 ? " xlc-breadcrumb-item--active" : "");
            partBtn.textContent = part;
            if (i < parts.length - 1) {
                partBtn.addEventListener("click", () => {
                    this.deps.setFilters({ ...currentFilters, category: targetCat });
                    void this.refresh();
                });
            }
            this.mobileBreadcrumbsEl.appendChild(partBtn);
        }
    }

export function appendHighlighted(this: DialogRuntime, parent: HTMLElement, text: string, query: string): void {
        const tokens = splitSearchTokens(query).map((t) => t.toLowerCase());

        if (tokens.length === 0) {
            parent.appendChild(document.createTextNode(text));
            return;
        }

        const lowerText = text.toLowerCase();
        // 收集所有 token 在 text 中的命中区间 [start, end)
        const intervals: Array<[number, number]> = [];
        for (const token of tokens) {
            let cursor = 0;
            while (cursor <= lowerText.length - token.length) {
                const at = lowerText.indexOf(token, cursor);
                if (at < 0) break;
                intervals.push([at, at + token.length]);
                cursor = at + Math.max(1, token.length);
            }
            // 拼音首字母与全拼对应汉字字符级定位高亮（ADR 0038 / T-0065）
            const pyMatches = findPinyinMatches(text, token);
            for (const pm of pyMatches) {
                intervals.push(pm);
            }
        }

        if (intervals.length === 0) {
            parent.appendChild(document.createTextNode(text));
            return;
        }

        // 合并重叠与相邻区间（Merge Intervals）
        intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        const merged: Array<[number, number]> = [];
        for (const [start, end] of intervals) {
            const prev = merged[merged.length - 1];
            if (prev && start <= prev[1]) {
                prev[1] = Math.max(prev[1], end);
            } else {
                merged.push([start, end]);
            }
        }

        // 渲染文本节点与高亮 mark
        let cursor = 0;
        for (const [start, end] of merged) {
            if (start > cursor) {
                parent.appendChild(document.createTextNode(text.slice(cursor, start)));
            }
            const mark = document.createElement("mark");
            mark.className = "xlc-hit";
            mark.textContent = text.slice(start, end);
            parent.appendChild(mark);
            cursor = end;
        }
        if (cursor < text.length) {
            parent.appendChild(document.createTextNode(text.slice(cursor)));
        }
    }

export function showCopyComboBanner(this: DialogRuntime, entry: SearchEntry, count: number): void {
        if (!this.copyComboBannerEl) return;
        this.copyComboBannerEl.innerHTML = "";
        this.copyComboBannerEl.style.display = "flex";

        const textSpan = document.createElement("span");
        textSpan.className = "xlc-combo-text";
        textSpan.textContent = this.deps.t("copyComboCount", String(count));

        const multiBtn = document.createElement("button");
        multiBtn.type = "button";
        multiBtn.className = "b3-button b3-button--small xlc-btn-primary";
        multiBtn.textContent = this.deps.t("enterMultiSelect");
        multiBtn.addEventListener("click", () => {
            this.multiSelectMode = true;
            this.selectedIds.add(entry.id);
            this.copyComboBannerEl!.style.display = "none";
            this.renderBatchBar();
            if (this.listEl) this.renderList(this.listEl);
        });

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "xlc-banner-close";
        closeBtn.textContent = "✕";
        closeBtn.addEventListener("click", () => {
            this.copyComboBannerEl!.style.display = "none";
        });

        this.copyComboBannerEl.append(textSpan, multiBtn, closeBtn);
    }

export function trackCopyCombo(this: DialogRuntime, entry: SearchEntry): void {
        const now = Date.now();
        if (this.copyCombo.itemId === entry.id && (now - this.copyCombo.lastTime) <= 30_000) {
            this.copyCombo.count++;
        } else {
            this.copyCombo.itemId = entry.id;
            this.copyCombo.count = 1;
        }
        this.copyCombo.lastTime = now;

        if (this.copyCombo.count >= 2) {
            this.showCopyComboBanner(entry, this.copyCombo.count);
        }
    }

export function cleanupSemanticThinking(this: DialogRuntime): void {
        if (this.semanticAbort) {
            this.semanticAbort.abort();
            this.semanticAbort = null;
        }
        if (this.semanticThinkingHandle) {
            this.semanticThinkingHandle.destroy();
            this.semanticThinkingHandle = null;
        }
        if (this.semanticWaitHost) {
            this.semanticWaitHost.remove();
            this.semanticWaitHost = null;
        }
    }

export function cleanupTransformThinking(this: DialogRuntime): void {
        if (this.transformAbort) {
            this.transformAbort.abort();
            this.transformAbort = null;
        }
        if (this.transformThinkingHandle) {
            this.transformThinkingHandle.destroy();
            this.transformThinkingHandle = null;
        }
    }

export function finishSearchLoad(this: DialogRuntime, list: HTMLElement): void {
        list.classList.remove("xlc-list--loading");
        list.removeAttribute("aria-busy");
    }

export function clearPasteTray(this: DialogRuntime): void {
        this.pasteTrayItems = [];
        this.updatePasteTray();
    }

export function removeFromPasteTray(this: DialogRuntime, id: string): void {
        const idx = this.pasteTrayItems.findIndex((it) => it.id === id);
        if (idx >= 0) {
            this.pasteTrayItems.splice(idx, 1);
            this.updatePasteTray();
            if (this.listEl) this.renderList(this.listEl);
        }
    }

export function filterByTag(this: DialogRuntime, tag: string): void {
        const current = this.deps.getFilters();
        const nextTag = current.tag === tag ? "" : tag;
        this.deps.setFilters({
            type: current.type,
            tag: nextTag,
            category: current.category,
        });
        const tagSelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-tag-select");
        if (tagSelect) tagSelect.value = nextTag;
        void this.refresh().then(() => this.restoreFocusToSearch());
    }

export function refreshAfterExternalChange(this: DialogRuntime): void {
        if (this.isComposing || this.inputDebounce !== null) {
            // 用户正在打字或中文组词输入中，延迟到输入稳定后再执行差量同步，防丢失用户心流
            return;
        }
        void this.refreshPreservingPosition();
    }

export function syncActiveContextAfterTabSwitch(this: DialogRuntime): void {
        this.deps.onSyncEditorContext?.();
        this.syncPaneActions();
        if (this.currentScope === "current-doc" && !this.isComposing) {
            if (this.inputDebounce) {
                clearTimeout(this.inputDebounce);
                this.inputDebounce = null;
            }
            void this.refresh();
        }
    }

export async function refreshPreservingPosition(this: DialogRuntime): Promise<void> {
        const list = this.dialog?.element.querySelector<HTMLElement>(".xlc-list");
        const scrollTop = list?.scrollTop ?? 0;
        const selectedId = this.results[this.activeIndex]?.id;
        await this.refreshFilterOptions();
        await this.refresh();
        if (selectedId) {
            const next = this.results.findIndex((entry) => entry.id === selectedId);
            if (next >= 0 && next !== this.activeIndex) {
                this.activeIndex = next;
                if (list) this.renderList(list);
                this.updatePreview();
            }
        }
        if (list) {
            list.scrollTop = scrollTop;
        }
    }

export function setNav(this: DialogRuntime, pos: number): void {
        if (pos < this.results.length) {
            this.activeIndex = pos;
            this.activeProvider = -1;
        } else {
            this.activeIndex = Math.max(Math.min(pos, Math.max(this.results.length - 1, 0)), 0);
            this.activeProvider = pos - this.results.length;
        }
    }

export function navPosition(this: DialogRuntime): number {
        return this.activeProvider >= 0 ? this.results.length + this.activeProvider : this.activeIndex;
    }

export function schedulePreview(this: DialogRuntime, entry: SearchEntry): void {
        this.updatePreview(entry.id);
    }

export function paintActive(this: DialogRuntime): void {
        const list = this.dialog?.element.querySelector<HTMLElement>(".xlc-list");
        if (!list) return;
        // 分组头不参与导航（F4-lite）：只遍历真实行
        const rows = Array.from(list.children).filter((el) => {
            const node = el as HTMLElement;
            return !node.dataset.xlcHead && !node.dataset.xlcSpacer;
        }) as HTMLElement[];
        // 键盘移动到窗口外的条目时先把它带入窗口，再重新绘制活动态。
        if (this.activeProvider < 0 && !rows.some((row) => row.dataset.xlcIndex === String(this.activeIndex))) {
            this.virtualEnsureIndex?.(this.activeIndex);
            return;
        }
        rows.forEach((child) => {
            // 虚拟窗口中的 rows 只是当前可见片段，不能用局部数组序号匹配全局 activeIndex。
            // 提供方行没有 data-xlc-index，使用稳定的 provider id 单独匹配。
            const resultIndex = child.dataset.xlcIndex;
            const active = resultIndex !== undefined
                ? this.activeProvider < 0 && Number(resultIndex) === this.activeIndex
                : this.activeProvider >= 0 && child.id === `xlc-provider-${this.activeProvider}`;
            child.classList.toggle("xlc-row--active", active);
            child.setAttribute("aria-current", active ? "true" : "false");
        });
        const active = this.activeProvider >= 0
            ? rows.find((row) => row.id === `xlc-provider-${this.activeProvider}`)
            : rows.find((row) => row.dataset.xlcIndex === String(this.activeIndex));
        const input = this.dialog?.element.querySelector<HTMLInputElement>(".xlc-search-input");
        if (active?.id) input?.setAttribute("aria-activedescendant", active.id);
        else input?.removeAttribute("aria-activedescendant");
        active?.scrollIntoView({block: "nearest"});
    }

export function showKernelAccessIssue(this: DialogRuntime, kind: "auth" | "permission", message: string): void {
        ++this.searchSeq;
        ++this.previewSeq;
        if (this.inputDebounce) clearTimeout(this.inputDebounce);
        this.inputDebounce = null;
        this.accessIssueMessage = message;
        this.emptyMessage = message;
        this.results = [];
        this.providerRows = [];
        this.activeIndex = 0;
        this.activeProvider = -1;
        this.lastPreviewId = null;

        const status = this.dialog?.element.querySelector<HTMLElement>(".xlc-status");
        if (status) {
            status.textContent = this.deps.t(kind === "auth" ? "kernelAuthStatus" : "kernelPermissionStatus");
            status.classList.add("xlc-status--error");
            status.setAttribute("role", "alert");
        }
        const list = this.dialog?.element.querySelector<HTMLElement>(".xlc-list");
        if (list) {
            list.classList.remove("xlc-list--loading");
            list.setAttribute("aria-busy", "false");
            this.renderList(list);
        }
        const count = this.dialog?.element.querySelector<HTMLElement>(".xlc-footer-count");
        if (count) count.textContent = "";
        this.updatePreview();
        // keep kind in the API so UI variants may differentiate auth recovery from permission recovery.
        this.dialog?.element.setAttribute("data-xlc-access-issue", kind);
    }

export function toggleMultiSelectMode(this: DialogRuntime): void {
        this.multiSelectMode = !this.multiSelectMode;
        if (!this.multiSelectMode) {
            this.selectedIds.clear();
        }
        this.renderBatchBar();
        const list = this.dialog?.element.querySelector<HTMLElement>(".xlc-list");
        if (list) this.renderList(list);
    }

export function exitMultiSelectMode(this: DialogRuntime): void {
        if (!this.multiSelectMode) return;
        this.multiSelectMode = false;
        this.selectedIds.clear();
        this.renderBatchBar();
        const list = this.dialog?.element.querySelector<HTMLElement>(".xlc-list");
        if (list) this.renderList(list);
    }

export async function applyBatchUpdate(this: DialogRuntime, patch: BatchTagCategoryPatch): Promise<BatchOperationReceipt | null> {
        if (this.selectedIds.size === 0 || !this.deps.batchUpdateMetadata) return null;
        const ids = Array.from(this.selectedIds);
        const receipt = await this.deps.batchUpdateMetadata(ids, patch);
        this.exitMultiSelectMode();
        await this.refresh();
        return receipt;
    }

export function renderBatchBar(this: DialogRuntime): void {
        if (!this.batchBarEl) return;
        this.batchBarEl.style.display = this.multiSelectMode ? "flex" : "none";
        const countSpan = this.batchBarEl.querySelector(".xlc-batch-count");
        if (countSpan) {
            countSpan.textContent = `已选 ${this.selectedIds.size} 项`;
        }
        const actionBtns = this.batchBarEl.querySelectorAll<HTMLButtonElement>("button:not([data-xlc-control='search.batch.exit'])");
        actionBtns.forEach((b) => {
            b.disabled = this.selectedIds.size === 0;
        });

        const batchCaptureBtn = this.batchBarEl.querySelector<HTMLButtonElement>("[data-xlc-control='search.batch.capture-omni']");
        const batchMergeBtn = this.batchBarEl.querySelector<HTMLButtonElement>("[data-xlc-control='search.batch.merge-omni']");
        const hasManagedSelected = this.results.some((r) => this.selectedIds.has(r.id) && !r.isOmni);
        const addTagBtn = this.batchBarEl.querySelector<HTMLButtonElement>("[data-xlc-control='search.batch.add-tags']");
        const removeTagBtn = this.batchBarEl.querySelector<HTMLButtonElement>("[data-xlc-control='search.batch.remove-tags']");
        const setCatBtn = this.batchBarEl.querySelector<HTMLButtonElement>("[data-xlc-control='search.batch.set-category']");
        if (addTagBtn) addTagBtn.style.display = hasManagedSelected ? "" : "none";
        if (removeTagBtn) removeTagBtn.style.display = hasManagedSelected ? "" : "none";
        if (setCatBtn) setCatBtn.style.display = hasManagedSelected ? "" : "none";

        const omniSelected = this.results.filter((r) => this.selectedIds.has(r.id) && r.isOmni);
        if (batchCaptureBtn) {
            if (omniSelected.length > 0) {
                batchCaptureBtn.style.display = "";
                batchCaptureBtn.textContent = `✦ 批量收录 (${omniSelected.length}项)`;
                batchCaptureBtn.disabled = false;
            } else {
                batchCaptureBtn.style.display = "none";
            }
        }
        if (batchMergeBtn) {
            if (omniSelected.length >= 2) {
                batchMergeBtn.style.display = "";
                batchMergeBtn.textContent = `⊞ 合并收录 (${omniSelected.length}项)`;
                batchMergeBtn.disabled = false;
            } else {
                batchMergeBtn.style.display = "none";
            }
        }
    }

export function dualT(this: DialogRuntime, key: string, fallback: string, vars?: Record<string, string | number>): string {
        let v = this.deps.t(key);
        if (!v || v === key) v = fallback;
        if (vars) for (const [name, value] of Object.entries(vars)) v = v.split(`{${name}}`).join(String(value));
        return v;
    }

export function refreshQuickLookContent(this: DialogRuntime): void {
        const root = this.dialog?.element;
        const overlay = root?.querySelector<HTMLElement>(".xlc-quicklook");
        const entry = this.getActiveEntry();
        if (!overlay || !entry || !this.quickLookOpen) return;

        const seq = ++this.quickLookSeq;
        overlay.setAttribute("aria-label", entry.title || "");
        const title = overlay.querySelector<HTMLElement>(".xlc-quicklook-title");
        const meta = overlay.querySelector<HTMLElement>(".xlc-quicklook-meta");
        const hints = overlay.querySelector<HTMLElement>(".xlc-quicklook-hints");
        const body = overlay.querySelector<HTMLElement>(".xlc-quicklook-body");
        if (!title || !meta || !hints || !body) return;

        title.textContent = entry.title || "";
        const localizedType = this.getTypeLabel(entry.itemType);
        meta.setAttribute("aria-label", `条目元数据：${localizedType}`);
        const baseMeta = `${localizedType}${entry.varCount ? ` · {${entry.varCount}} 变量` : ""}${entry.alias ? ` · 别名: ${entry.alias}` : ""}`;
        meta.textContent = baseMeta;
        hints.textContent = entry.isOmni
            ? "Space / Esc 关闭　Enter 插入　Alt+S 收录到常用库"
            : "Space / Esc 关闭　Enter 插入　Alt+C 复制";

        const paintBody = (text: string) => {
            body.innerHTML = "";
            if (text) {
                const metrics = calculateTextMetrics(text);
                if (metrics.nonWhitespaceChars > 0) {
                    meta.textContent = `${baseMeta} · ${formatReadingMetrics(metrics)}`;
                }
            }
            if (entry.itemType !== "code" && hasDynamicMacros(text)) {
                renderDualMacroPreview(
                    body,
                    text,
                    expandMacroPreview(text),
                    entry.itemType,
                    {
                        templateSource: this.deps.t("previewTemplateSource") || "模板源码",
                        expandedEffect: this.deps.t("previewExpandedEffect") || "展开后真实效果",
                        truncateNotice: this.deps.t("previewTruncatedNotice"),
                    },
                );
            } else {
                renderSafePreview(body, text, entry.itemType === "code" ? "code" : entry.itemType, undefined, {truncateNotice: this.deps.t("previewTruncatedNotice")});
            }
        };

        if (entry.isOmni) {
            paintBody(entry.content || entry.summary || "");
        } else {
            body.innerHTML = "";
            const loading = document.createElement("div");
            loading.className = "xlc-quicklook-loading";
            loading.textContent = "加载中…";
            body.appendChild(loading);
            void this.deps.preview(entry.id).then((text) => {
                if (this.quickLookSeq !== seq || !this.quickLookOpen) return;
                paintBody(text || "");
            }).catch(() => {
                if (this.quickLookSeq !== seq || !this.quickLookOpen) return;
                loading.textContent = "预览加载失败";
            });
        }
    }

export function closeQuickLook(this: DialogRuntime): void {
        if (!this.quickLookOpen) return;
        this.quickLookOpen = false;
        this.quickLookSeq++;
        this.dialog?.element.querySelector(".xlc-quicklook")?.remove();
        const back = this.quickLookReturnFocus;
        this.quickLookReturnFocus = null;
        if (back && typeof back.focus === "function" && back.isConnected) {
            back.focus();
        }
    }

export function attachLongPress(this: DialogRuntime, list: HTMLElement, isMobile: boolean): void {
        let pressTimer: ReturnType<typeof setTimeout> | undefined;
        let startY = 0;
        let startX = 0;
        const cancel = (): void => {
            if (pressTimer) clearTimeout(pressTimer);
            pressTimer = undefined;
        };
        this.longPressCancel = cancel;
        // 桌面 contextmenu 与长按定时器会先后各开一次菜单——先到者取消后者（R138）
        list.addEventListener("contextmenu", cancel);
        list.addEventListener("touchstart", (e) => {
            startY = e.touches[0]?.clientY ?? 0;
            startX = e.touches[0]?.clientX ?? 0;
            const row = (e.target as HTMLElement).closest<HTMLElement>("[data-xlc-index]");
            if (!row) return;
            const entry = this.results[Number(row.dataset.xlcIndex)];
            if (!entry) return;
            cancel();
            pressTimer = setTimeout(() => void this.showActionMenu(entry), 550);
        }, {passive: true});
        list.addEventListener("touchmove", (e) => {
            const dy = Math.abs((e.touches[0]?.clientY ?? 0) - startY);
            const dx = Math.abs((e.touches[0]?.clientX ?? 0) - startX);
            if (Math.max(dx, dy) > 10) cancel();
        }, {passive: true});
        list.addEventListener("touchend", cancel, {passive: true});
        list.addEventListener("touchcancel", cancel, {passive: true});
        list.addEventListener("pointercancel", cancel, {passive: true});
        list.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            const row = (e.target as HTMLElement).closest<HTMLElement>("[data-xlc-index]");
            const entry = row ? this.results[Number(row.dataset.xlcIndex)] : this.results[this.activeIndex];
            if (entry) void this.showActionMenu(entry);
        });
        void isMobile;
    }

export function syncScopeChips(this: DialogRuntime): void {
        this.dialog?.element.querySelectorAll<HTMLElement>(".xlc-scope-chip").forEach((chip) => {
            const on = chip.dataset.scope === this.currentScope;
            chip.classList.toggle("xlc-chip--on", on);
            chip.classList.toggle("xlc-scope-chip--on", on);
        });
        const clipFormatTrack = this.dialog?.element.querySelector<HTMLElement>(".xlc-clip-format-pills");
        if (clipFormatTrack) {
            clipFormatTrack.style.display = this.currentScope === "clipboard" ? "inline-flex" : "none";
        }
        const searchBox = this.dialog?.element.querySelector<HTMLElement>(".xlc-search");
        if (searchBox) {
            searchBox.classList.toggle("xlc-search--omni-mode", this.currentScope === "all-notes");
        }
        const input = this.dialog?.element.querySelector<HTMLInputElement>(".xlc-search-input");
        if (input) {
            const isMob = this.deps.isMobile();
            let ph = isMob ? (this.deps.t("searchPlaceholderMobile") || "搜索常用语、标签或 @全库") : this.deps.t("searchPlaceholder");
            if (this.currentScope === "all-notes") {
                ph = isMob ? "搜全库块与文档..." : (this.deps.t("scopeAllNotesPlaceholder") || "搜索思源全库内容块与文档...");
            } else if (this.currentScope === "clipboard") {
                ph = isMob ? "搜剪贴板..." : (this.deps.t("scopeClipboardPlaceholder") || "搜索剪贴板历史暂存...");
            } else if (this.currentScope === "current-doc") {
                ph = isMob ? "搜当前文档..." : (this.deps.t("scopeCurrentDocPlaceholder") || "搜索当前打开文档中的内容块...");
            } else if (this.currentScope === "favorites") {
                ph = this.deps.t("filterFavorites") || "收藏常用语";
            } else if (this.currentScope === "recent") {
                ph = this.deps.t("filterRecent") || "最近使用常用语";
            } else if (!isMob) {
                ph = this.deps.t("searchPlaceholder") + " (@ / 检索全库)";
            }
            input.placeholder = ph;
            input.setAttribute("aria-label", ph);
        }
        this.updateHistoryBarRef?.();
        this.syncMiniCategoryChips();
    }

export function isMultiSelectMode(this: DialogRuntime): boolean {
        return this.multiSelectMode;
    }

export function getSelectedCount(this: DialogRuntime): number {
        return this.selectedIds.size;
    }

export function getSelectedIds(this: DialogRuntime): string[] {
        return Array.from(this.selectedIds);
    }
