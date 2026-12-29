// T-W3-09：dialog.ts 六域拆解（preview-pane 域）。函数以 this: any 绑定 CommonSearchDialog 实例，保持行为与原方法一致。
import type {DialogRuntime} from "./runtime";
import { lvNotify } from "../../libs/lv-notice-kit";
import { openConfirmDialog } from "../dialog-dom";
import { ItemType, isBlockId } from "../../model/item";
import { calculateTextMetrics, formatReadingMetrics } from "../../model/text-metrics";
import { SearchEntry } from "../../model/search";
import { askFieldTag, hasCursorToken, listAskFields, listSnippetRefs } from "../../model/variables";
import { mergeTrayContents, TraySeparatorKind } from "../../model/clipboard";
import { openPinboardDialog } from "../pinboard";
import { createGmSvg } from "../gm-icons";
import {resolveEntryBlockId, TYPE_BADGES} from "./shared";
import {formatRelativeTime} from "../../model/relative-time";

export function paintPaneMeta(this: DialogRuntime, entry: SearchEntry | undefined): void {
        const meta = this.dialog?.element.querySelector<HTMLElement>(".xlc-pane-meta");
        if (!meta) return;
        meta.textContent = "";
        if (!entry) {
            meta.style.display = "none";
            return;
        }
        const typeBadge = document.createElement("span");
        typeBadge.className = `xlc-badge xlc-badge--${entry.itemType}`;
        typeBadge.textContent = TYPE_BADGES[entry.itemType] ?? "TXT";
        meta.appendChild(typeBadge);
        if (entry.isOmni) {
            const omniBadge = document.createElement("span");
            omniBadge.className = "xlc-badge xlc-badge--omni";
            omniBadge.textContent = entry.tags?.includes("全库块") ? "思源全库块" : (entry.tags?.includes("当前文档") ? "当前文档块" : "思源文档");
            meta.appendChild(omniBadge);
        }
        const setFilter = (patch: {tag?: string; category?: string}): void => {
            const current = this.deps.getFilters();
            const next = {
                type: current.type,
                tag: patch.tag ?? current.tag,
                category: patch.category ?? current.category,
            };
            this.deps.setFilters(next);
            const tagSelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-tag-select");
            const categorySelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-category-select");
            if (tagSelect) tagSelect.value = next.tag;
            if (categorySelect) categorySelect.value = next.category;
            void this.refresh();
        };
        const toggleChip = (value: string, active: string | undefined): string => (active === value ? "" : value);
        const currentFilters = this.deps.getFilters();
        if (entry.category && !entry.isOmni) {
            const cat = document.createElement("button");
            cat.type = "button";
            cat.className = "xlc-meta-chip" + (currentFilters.category === entry.category ? " xlc-meta-chip--on" : "");
            cat.dataset.xlcControl = "preview.filter.category";
            cat.textContent = entry.category;
            cat.title = this.deps.t("category");
            cat.setAttribute("aria-pressed", String(currentFilters.category === entry.category));
            cat.addEventListener("click", () => setFilter({category: toggleChip(entry.category, this.deps.getFilters().category)}));
            meta.appendChild(cat);
        }
        // 空字符串标签防御（索引切分可能产生空段，R118）
        const cleanTags = entry.tags.filter(Boolean);
        const shownTags = cleanTags.slice(0, 3);
        for (const tag of shownTags) {
            const isSelected = currentFilters.tag === tag;
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "xlc-meta-chip xlc-meta-chip--clickable" + (isSelected ? " xlc-meta-chip--on" : "");
            chip.dataset.xlcControl = "preview.filter.tag";
            chip.textContent = `#${tag}`;
            const tip = this.deps.t(isSelected ? "clearThisTagFilter" : "filterByThisTag", tag);
            chip.title = tip;
            chip.setAttribute("aria-label", tip);
            chip.setAttribute("aria-pressed", String(isSelected));
            chip.addEventListener("click", () => this.filterByTag(tag));
            meta.appendChild(chip);
        }
        if (cleanTags.length > shownTags.length) {
            const more = document.createElement("span");
            more.className = "xlc-meta-chip xlc-meta-chip--static";
            more.textContent = `+${cleanTags.length - shownTags.length}`;
            meta.appendChild(more);
        }
        const effectiveDocPath = entry.sourceDocPath
            || (entry.isOmni && entry.category && entry.category !== "全库内容" && entry.category !== "剪贴板"
                ? entry.category.replace(/^\/+/, "").replace(/\.sy$/, "")
                : undefined);
        const hasExternalSourceDoc = !entry.isOmni && isBlockId(entry.sourceDocId) && entry.sourceDocId !== entry.libraryDocId;
        if (effectiveDocPath || hasExternalSourceDoc) {
            const pathBtn = document.createElement("button");
            pathBtn.type = "button";
            pathBtn.className = "xlc-meta-chip xlc-meta-chip--path";
            pathBtn.dataset.xlcControl = "preview.open-path";
            pathBtn.textContent = "📄 " + (effectiveDocPath || "来源文档");
            pathBtn.title = "点击在思源中打开并定位此文档或块 (Alt+D)（右键呼出原生菜单）";
            pathBtn.addEventListener("contextmenu", (e) => {
                const targetId = (entry.isOmni ? resolveEntryBlockId(entry) : entry.sourceDocId || entry.blockId) || entry.id;
                if (targetId && this.deps.openDocContextMenu) {
                    e.preventDefault();
                    e.stopPropagation();
                    void this.deps.openDocContextMenu(targetId, e);
                }
            });
            pathBtn.addEventListener("click", () => {
                if (!this.pinWindow) this.destroy(true);
                if (entry.isOmni && this.deps.openDocBlock) {
                    void this.deps.openDocBlock(resolveEntryBlockId(entry) || entry.id);
                } else {
                    void this.deps.openSource(entry.id);
                }
            });
            meta.appendChild(pathBtn);
            if (!effectiveDocPath && hasExternalSourceDoc && this.deps.getDocPath && entry.sourceDocId) {
                void this.deps.getDocPath(entry.sourceDocId).then((resolvedPath) => {
                    if (!resolvedPath) return;
                    entry.sourceDocPath = resolvedPath;
                    if (pathBtn.isConnected) {
                        pathBtn.textContent = "📄 " + resolvedPath;
                    }
                }).catch(() => {});
            }
        }
        if (!entry.isOmni && isBlockId(entry.blockId)) {
            const libBlockBtn = document.createElement("button");
            libBlockBtn.type = "button";
            libBlockBtn.className = "xlc-meta-chip xlc-meta-chip--path xlc-gm-chip-with-icon";
            libBlockBtn.dataset.xlcControl = "preview.open-lib-block";
            libBlockBtn.appendChild(createGmSvg("block", "xlc-gm-svg xlc-gm-svg--xs"));
            const libBlockLabel = document.createElement("span");
            libBlockLabel.textContent = "库内原块";
            libBlockBtn.appendChild(libBlockLabel);
            libBlockBtn.title = "点击在思源常用库文档中直接定位此条目的本体块";
            libBlockBtn.addEventListener("click", () => {
                if (!this.pinWindow) this.destroy(true);
                if (this.deps.openDocBlock) {
                    void this.deps.openDocBlock(entry.blockId);
                } else {
                    void this.deps.openSource(entry.id);
                }
            });
            meta.appendChild(libBlockBtn);
            if (this.deps.getDocPath && isBlockId(entry.libraryDocId)) {
                void this.deps.getDocPath(entry.libraryDocId).then((libPath) => {
                    if (libPath && libBlockBtn.isConnected) {
                        libBlockBtn.title = `在思源常用库文档 (${libPath}) 中定位此块`;
                    }
                }).catch(() => {});
            }
        }
        if (!entry.isOmni && isBlockId(entry.sourceBlockId) && entry.sourceBlockId !== entry.blockId) {
            if (this.deps.pullFromSource) {
                const pullBtn = document.createElement("button");
                pullBtn.type = "button";
                pullBtn.className = "xlc-meta-chip";
                pullBtn.dataset.xlcControl = "preview.pull-source";
                pullBtn.textContent = "↻ 拉取原块";
                pullBtn.title = "从思源来源块拉取最新内容并更新本条目";
                pullBtn.addEventListener("click", () => {
                    void this.deps.pullFromSource?.(entry.id);
                });
                meta.appendChild(pullBtn);
            }
            if (this.deps.pushToSource && entry.itemType !== "blockref") {
                const pushBtn = document.createElement("button");
                pushBtn.type = "button";
                pushBtn.className = "xlc-meta-chip";
                pushBtn.dataset.xlcControl = "preview.push-source";
                pushBtn.textContent = "⤴ 回写原块";
                pushBtn.title = "将本条目当前正文回写至思源来源块";
                pushBtn.addEventListener("click", () => {
                    void this.deps.pushToSource?.(entry.id);
                });
                meta.appendChild(pushBtn);
            }
        }
        if (this.deps.getAdjacentBlocks && isBlockId(resolveEntryBlockId(entry)) && isBlockId(entry.sourceDocId || entry.libraryDocId)) {
            const probeBtn = document.createElement("button");
            probeBtn.type = "button";
            probeBtn.className = "xlc-meta-chip xlc-gm-chip-with-icon";
            probeBtn.dataset.xlcControl = "preview.adjacent-probe";
            probeBtn.appendChild(createGmSvg("search", "xlc-gm-svg xlc-gm-svg--xs"));
            const probeLabel = document.createElement("span");
            probeLabel.textContent = "前后文 (Alt+J)";
            probeBtn.appendChild(probeLabel);
            probeBtn.title = "就地展开源文档中的前后相邻上下文块 (Alt+J)";
            probeBtn.addEventListener("click", () => void this.toggleAdjacentContextProbe());
            meta.appendChild(probeBtn);
        }
        // 更新日期（Raycast accessory date 惯例的详情面板版；1970 级脏值不显示）
        if (Number.isFinite(entry.updatedAt) && entry.updatedAt > 946684800000) {
            const date = document.createElement("span");
            date.className = "xlc-pane-meta-date";
            date.textContent = this.deps.t("updatedAtLabel", new Date(entry.updatedAt).toLocaleDateString());
            meta.appendChild(date);
        }
        meta.style.display = "flex";
    }

export function paintPaneVars(this: DialogRuntime, text: string | null, itemType: ItemType | "provider" | undefined): void {
        const paneVars = this.dialog?.element.querySelector<HTMLElement>(".xlc-pane-vars");
        if (!paneVars) return;
        const hasCursor = Boolean(text && hasCursorToken(text));
        const isNormalTemplate = Boolean(itemType && itemType !== "code" && itemType !== "provider" && text);
        const fields = isNormalTemplate && text ? listAskFields(text) : [];
        const snippets = isNormalTemplate && text ? listSnippetRefs(text) : [];
        paneVars.textContent = "";
        if (fields.length === 0 && snippets.length === 0 && !hasCursor) {
            paneVars.style.display = "none";
            return;
        }
        if (fields.length > 0) {
            const label = document.createElement("span");
            label.textContent = this.deps.t("paneVarsLabel", String(fields.length));
            paneVars.appendChild(label);
            for (const field of fields) {
                const chip = document.createElement("code");
                chip.textContent = askFieldTag(field);
                paneVars.appendChild(chip);
            }
        }
        if (snippets.length > 0) {
            const sep = fields.length > 0 ? " · " : "";
            const label = document.createElement("span");
            label.textContent = sep + this.deps.t("paneSnippetsLabel", String(snippets.length));
            paneVars.appendChild(label);
            for (const snippetTitle of snippets) {
                const chip = document.createElement("code");
                chip.dataset.xlcControl = "preview.snippet-tag";
                chip.textContent = `{{xlc:snippet:${snippetTitle}}}`;
                paneVars.appendChild(chip);
            }
        }
        // 光标落点提示（原型屏 1：内容含 {{xlc:cursor}} 时附带说明）
        if (hasCursor) {
            const sep = document.createElement("span");
            sep.textContent = (fields.length > 0 || snippets.length > 0 ? " · " : "") + this.deps.t("cursorHint");
            paneVars.appendChild(sep);
            const chip = document.createElement("code");
            chip.textContent = "{{xlc:cursor}}";
            paneVars.appendChild(chip);
        }
        if (text && text.trim().length > 0) {
            const metrics = calculateTextMetrics(text);
            if (metrics.nonWhitespaceChars > 0) {
                const readingSpan = document.createElement("span");
                readingSpan.className = "xlc-pane-reading-metrics";
                readingSpan.dataset.xlcControl = "preview.reading-metrics";
                if (typeof readingSpan.setAttribute === "function") {
                    readingSpan.setAttribute("role", "status");
                    readingSpan.setAttribute("aria-label", `阅读度量：${formatReadingMetrics(metrics)}`);
                }
                readingSpan.textContent = (fields.length > 0 || snippets.length > 0 || hasCursor ? " · " : "") + formatReadingMetrics(metrics);
                paneVars.appendChild(readingSpan);
            }
        }
        // 样式表默认 display:none，显示需显式内联覆盖
        paneVars.style.display = "flex";
    }

export function updatePasteTray(this: DialogRuntime): void {
        if (!this.pasteTrayEl) return;
        if (this.pasteTrayItems.length === 0) {
            this.pasteTrayEl.style.display = "none";
            this.pasteTrayEl.replaceChildren();
            return;
        }

        this.pasteTrayEl.style.display = "flex";
        this.pasteTrayEl.replaceChildren();

        const headRow = document.createElement("div");
        headRow.className = "xlc-paste-tray-head";

        const badge = document.createElement("span");
        badge.className = "xlc-paste-tray-badge";
        badge.textContent = `🛒 暂存托盘 (${this.pasteTrayItems.length}项)`;

        const sepGroup = document.createElement("div");
        sepGroup.className = "xlc-paste-tray-seps";
        const seps: Array<{kind: TraySeparatorKind; label: string}> = [
            {kind: "double-newline", label: "换行"},
            {kind: "hr", label: "---分割线"},
            {kind: "compact", label: "紧凑"},
        ];
        for (const s of seps) {
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = `xlc-paste-sep-chip ${this.traySeparator === s.kind ? "xlc-paste-sep-chip--active" : ""}`;
            chip.dataset.xlcControl = `paste-tray.sep.${s.kind}`;
            chip.textContent = s.label;
            chip.addEventListener("click", () => {
                this.traySeparator = s.kind;
                this.updatePasteTray();
            });
            sepGroup.appendChild(chip);
        }
        headRow.append(badge, sepGroup);

        const itemsRow = document.createElement("div");
        itemsRow.className = "xlc-paste-tray-items";
        for (const it of this.pasteTrayItems) {
            const itChip = document.createElement("span");
            itChip.className = "xlc-paste-item-chip";
            const itTitle = document.createElement("span");
            itTitle.className = "xlc-paste-item-title";
            itTitle.textContent = it.title || it.id;
            const delX = document.createElement("button");
            delX.type = "button";
            delX.className = "xlc-paste-item-del";
            delX.textContent = "×";
            delX.title = `移除「${it.title}」`;
            delX.dataset.xlcControl = `paste-tray.item-remove.${it.id}`;
            delX.addEventListener("click", () => this.removeFromPasteTray(it.id));
            itChip.append(itTitle, delX);
            itemsRow.appendChild(itChip);
        }

        const btnWrap = document.createElement("div");
        btnWrap.className = "xlc-paste-tray-actions";

        const insertBtn = document.createElement("button");
        insertBtn.type = "button";
        insertBtn.className = "b3-button xlc-btn-primary";
        insertBtn.dataset.xlcControl = "paste-tray.merge-insert";
        insertBtn.textContent = "⤓ 合并插入";
        insertBtn.title = "将托盘中的全部常用语按序拼接一次性插入到编辑器";
        insertBtn.setAttribute("aria-label", insertBtn.title);
        insertBtn.addEventListener("click", () => void this.mergeInsertPasteTray());

        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "b3-button";
        copyBtn.dataset.xlcControl = "paste-tray.merge-copy";
        copyBtn.textContent = "⧉ 合并复制";
        copyBtn.title = "将托盘中的全部常用语拼接复制到剪贴板";
        copyBtn.setAttribute("aria-label", copyBtn.title);
        copyBtn.addEventListener("click", () => void this.mergeCopyPasteTray());

        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.className = "b3-button b3-button--cancel";
        clearBtn.dataset.xlcControl = "paste-tray.clear";
        clearBtn.textContent = "清空";
        clearBtn.addEventListener("click", () => this.clearPasteTray());

        const pinboardBtn = document.createElement("button");
        pinboardBtn.type = "button";
        pinboardBtn.className = "b3-button xlc-btn-ghost";
        pinboardBtn.dataset.xlcControl = "paste-tray.pinboard";
        pinboardBtn.textContent = "⊞ 连环拼板";
        pinboardBtn.title = "将托盘中的常用语以连环拼板卡片形式展开（点击秒复并高亮变绿）";
        pinboardBtn.setAttribute("aria-label", pinboardBtn.title);
        pinboardBtn.addEventListener("click", async () => {
            if (pinboardBtn.disabled) return;
            pinboardBtn.disabled = true;
            pinboardBtn.setAttribute("aria-busy", "true");
            try {
                const resolvedItems = await Promise.all(this.pasteTrayItems.map(async (it) => {
                    let content = it.content || "";
                    const matched = this.results.find((r) => r.id === it.id);
                    if (matched) {
                        content = await this.resolveEntryFullText(matched);
                    } else if (typeof this.deps.preview === "function") {
                        try {
                            const kd = await this.deps.preview(it.id);
                            if (kd) content = kd;
                        } catch {}
                    }
                    return {...it, content};
                }));
                openPinboardDialog({
                    t: this.deps.t,
                    copyText: (t) => this.deps.copyText(t),
                    notify: this.deps.notify,
                }, "暂存常用语连环拼板", resolvedItems);
            } finally {
                pinboardBtn.disabled = false;
                pinboardBtn.removeAttribute("aria-busy");
            }
        });

        btnWrap.append(insertBtn, copyBtn, pinboardBtn, clearBtn);
        this.pasteTrayEl.append(headRow, itemsRow, btnWrap);
    }

export async function mergeInsertPasteTray(this: DialogRuntime): Promise<void> {
        if (this.primaryBusy || this.pasteTrayItems.length === 0) return;
        this.primaryBusy = true;
        this.syncPaneActions();
        const trayInsertBtn = this.pasteTrayEl?.querySelector<HTMLButtonElement>("[data-xlc-control='paste-tray.merge-insert']");
        if (trayInsertBtn) {
            trayInsertBtn.disabled = true;
            trayInsertBtn.setAttribute("aria-busy", "true");
        }
        try {
            const contents: string[] = [];
            for (const it of this.pasteTrayItems) {
                let text = it.content || "";
                if (typeof this.deps.preview === "function") {
                    try {
                        const kd = await this.deps.preview(it.id);
                        if (kd) text = kd;
                    } catch {}
                }
                if (text.trim()) contents.push(text.trim());
            }
            const merged = mergeTrayContents(contents.map((c) => ({content: c})), this.traySeparator);
            const ok = await this.deps.insertRaw(merged, this.insertTarget ?? undefined);
            if (ok) {
                this.deps.notify?.("info", `已合并插入 ${this.pasteTrayItems.length} 项常用语`);
                this.clearPasteTray();
                if (!this.pinWindow) this.destroy();
            } else if (this.deps.isMobile?.()) {
                const copied = await this.deps.copyText(merged);
                if (copied) {
                    this.deps.notify?.("info", `已合并复制 ${this.pasteTrayItems.length} 项常用语`);
                    this.clearPasteTray();
                    if (!this.pinWindow) this.destroy();
                } else {
                    this.deps.notify?.("error", "合并插入失败");
                }
            } else {
                this.deps.notify?.("error", "合并插入失败");
            }
        } finally {
            this.primaryBusy = false;
            if (trayInsertBtn) {
                trayInsertBtn.disabled = false;
                trayInsertBtn.setAttribute("aria-busy", "false");
            }
            this.syncPaneActions();
        }
    }

export async function mergeCopyPasteTray(this: DialogRuntime): Promise<void> {
        if (this.pasteTrayItems.length === 0) return;
        const contents: string[] = [];
        for (const it of this.pasteTrayItems) {
            let text = it.content || "";
            if (typeof this.deps.preview === "function") {
                try {
                    const kd = await this.deps.preview(it.id);
                    if (kd) text = kd;
                } catch {}
            }
            if (text.trim()) contents.push(text.trim());
        }
        const merged = mergeTrayContents(contents.map((c) => ({content: c})), this.traySeparator);
        const ok = await this.deps.copyText(merged);
        if (ok) {
            const copyBtn = this.pasteTrayEl?.querySelector<HTMLButtonElement>("[data-xlc-control='paste-tray.merge-copy']");
            if (copyBtn) lvNotify.inline(copyBtn, "已合并复制");
            this.scheduleAutoClose(350);
        } else {
            this.deps.notify?.("error", this.deps.t("copyFailed"));
        }
    }

export function togglePasteTrayItem(this: DialogRuntime, entry: SearchEntry): void {
        const idx = this.pasteTrayItems.findIndex((it) => it.id === entry.id);
        if (idx >= 0) {
            this.pasteTrayItems.splice(idx, 1);
            this.deps.notify?.("info", `已从暂存托盘移除「${entry.title}」`);
        } else {
            this.pasteTrayItems.push({
                id: entry.id,
                title: entry.title,
                content: entry.content || entry.summary || "",
            });
            if (!entry.content && !(entry as any).isSample && typeof this.deps.preview === "function") {
                void this.deps.preview(entry.id).then((kd) => {
                    const target = this.pasteTrayItems.find((it) => it.id === entry.id);
                    if (target && kd) target.content = kd;
                }).catch(() => undefined);
            }
            this.deps.notify?.("info", `已加入暂存托盘 (当前共 ${this.pasteTrayItems.length} 项)`);
        }
        this.updatePasteTray();
    }

export function renderClipPanelContent(this: DialogRuntime): void {
        if (!this.clipPanelBodyEl) return;
        const body = this.clipPanelBodyEl;
        body.replaceChildren();

        const history = this.deps.getClipboardHistory ? this.deps.getClipboardHistory() : [];
        if (history.length === 0) {
            const emptyBox = document.createElement("div");
            emptyBox.className = "xlc-clip-empty";

            const emptyIcon = document.createElement("div");
            emptyIcon.className = "xlc-clip-empty-icon";
            emptyIcon.textContent = "📋";

            const emptyText = document.createElement("div");
            emptyText.className = "xlc-clip-empty-text";
            emptyText.textContent = this.dualT("dualPanel.clipEmpty", "剪贴板暂无内容");

            const emptySub = document.createElement("div");
            emptySub.className = "xlc-clip-empty-sub";
            emptySub.textContent = this.dualT("dualPanel.clipEmptyHint", "在系统或文档中复制文本即可在此秒级调用");

            const syncNowBtn = document.createElement("button");
            syncNowBtn.type = "button";
            syncNowBtn.className = "b3-button b3-button--outline xlc-btn-small xlc-clip-sync-btn";
            syncNowBtn.textContent = this.dualT("dualPanel.readClipBtn", "⟳ 读取系统剪贴板");
            syncNowBtn.addEventListener("click", async () => {
                if (syncNowBtn.disabled) return;
                syncNowBtn.disabled = true;
                syncNowBtn.setAttribute("aria-busy", "true");
                try {
                    const txt = await this.deps.syncSystemClipboard?.();
                    if (txt) {
                        this.deps.notify?.("info", this.dualT("dualPanel.clipReadDone", "已读取剪贴板内容"));
                        this.renderClipPanelContent();
                    } else {
                        this.deps.notify?.("info", this.dualT("dualPanel.clipNoText", "系统剪贴板暂无文本"));
                    }
                } finally {
                    syncNowBtn.disabled = false;
                    syncNowBtn.removeAttribute("aria-busy");
                }
            });

            emptyBox.append(emptyIcon, emptyText, emptySub, syncNowBtn);
            body.appendChild(emptyBox);
            return;
        }

        // 1. 当前最新剪贴板专属高光卡片
        const latest = history[0];
        if (!latest) return;
        const currentCard = document.createElement("div");
        currentCard.className = "xlc-clip-current-card";

        const badgeRow = document.createElement("div");
        badgeRow.className = "xlc-clip-badge-row";

        const nowBadge = document.createElement("span");
        nowBadge.className = "xlc-badge xlc-badge--primary";
        nowBadge.textContent = this.dualT("dualPanel.clipLatestBadge", "⚡ 当前最新剪贴板");

        const timeBadge = document.createElement("span");
        timeBadge.className = "xlc-clip-time-badge";
        timeBadge.textContent = formatRelativeTime(latest.copiedAt);

        badgeRow.append(nowBadge, timeBadge);
        currentCard.appendChild(badgeRow);

        const contentPreview = document.createElement("div");
        contentPreview.className = "xlc-clip-preview-box";
        contentPreview.textContent = latest.text.length > 240 ? latest.text.slice(0, 240) + "…" : latest.text;
        contentPreview.title = latest.text.length > 240 ? latest.text : "";
        currentCard.appendChild(contentPreview);

        const actionsBar = document.createElement("div");
        actionsBar.className = "xlc-clip-actions-bar";

        // ⤓ 插入当前位置（首选主按钮）
        const insertBtn = document.createElement("button");
        insertBtn.type = "button";
        insertBtn.className = "b3-button xlc-btn-primary xlc-clip-act-btn";
        insertBtn.textContent = this.dualT("dualPanel.insertCurrentBtn", "⤓ 插入当前");
        insertBtn.title = this.dualT("dualPanel.insertCurrentTip", "直接插入到思源当前文档光标位置 (Enter)");
        insertBtn.addEventListener("click", () => void this.insertClipDirect(latest.text));

        // ⭐ 存为常用语
        const promoteBtn = document.createElement("button");
        promoteBtn.type = "button";
        promoteBtn.className = "b3-button b3-button--outline xlc-clip-act-btn";
        promoteBtn.textContent = this.dualT("dualPanel.promoteBtn", "⭐ 存常用");
        promoteBtn.title = this.dualT("dualPanel.promoteTip", "将此剪贴板内容保存沉淀为常用语片段");
        promoteBtn.addEventListener("click", () => this.promoteClipToCommon(latest.text));

        // 🧼 清洗
        const cleanBtn = document.createElement("button");
        cleanBtn.type = "button";
        cleanBtn.className = "b3-button b3-button--text xlc-clip-act-btn";
        cleanBtn.textContent = this.dualT("dualPanel.cleanBtn", "🧼 清洗");
        cleanBtn.title = this.dualT("dualPanel.cleanTip", "去空行/换行/去跟踪参数/转Markdown表格");
        cleanBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.showClipCleanMenu(latest.text, cleanBtn);
        });

        // 📋 复制
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "b3-button b3-button--text xlc-clip-act-btn";
        copyBtn.textContent = this.dualT("dualPanel.copyBtn", "📋 复制");
        copyBtn.title = this.dualT("dualPanel.copyTip", "重新复制到系统剪贴板");
        copyBtn.addEventListener("click", async () => {
            await this.deps.copyText(latest.text);
            this.deps.notify?.("info", this.dualT("dualPanel.copied", "已复制到剪贴板"));
        });

        actionsBar.append(insertBtn, promoteBtn, cleanBtn, copyBtn);
        currentCard.appendChild(actionsBar);
        body.appendChild(currentCard);

        // 2. 剪贴板历史记录流
        if (history.length > 1) {
            const historyHead = document.createElement("div");
            historyHead.className = "xlc-clip-history-head";
            historyHead.textContent = this.dualT("dualPanel.recentHistory", "近期历史 ({n})", {n: history.length});
            body.appendChild(historyHead);

            const historyList = document.createElement("div");
            historyList.className = "xlc-clip-history-list";

            for (let i = 1; i < history.length; i++) {
                const item = history[i];
                if (!item) continue;
                const itemRow = document.createElement("div");
                itemRow.className = "xlc-clip-history-item";

                const metaRow = document.createElement("div");
                metaRow.className = "xlc-clip-item-meta";

                const timeSpan = document.createElement("span");
                timeSpan.className = "xlc-clip-item-time";
                timeSpan.textContent = formatRelativeTime(item.copiedAt);

                const lenSpan = document.createElement("span");
                lenSpan.className = "xlc-clip-item-len";
                lenSpan.textContent = this.dualT("dualPanel.charCount", "{n}字", {n: item.text.length});

                metaRow.append(timeSpan, lenSpan);

                const textSnippet = document.createElement("div");
                textSnippet.className = "xlc-clip-item-text";
                const firstLine = item.text.trim().split(/[\r\n]+/)[0]?.slice(0, 70) || item.text.slice(0, 70);
                textSnippet.textContent = firstLine;
                textSnippet.title = item.text;

                const itemActions = document.createElement("div");
                itemActions.className = "xlc-clip-item-actions";

                const actInsert = document.createElement("button");
                actInsert.type = "button";
                actInsert.className = "b3-button b3-button--small xlc-clip-mini-btn";
                actInsert.textContent = this.dualT("dualPanel.insertBtn", "⤓ 插入");
                actInsert.title = this.dualT("dualPanel.insertTip", "直接插入当前光标处");
                actInsert.addEventListener("click", (e) => {
                    e.stopPropagation();
                    void this.insertClipDirect(item.text);
                });

                const actPromote = document.createElement("button");
                actPromote.type = "button";
                actPromote.className = "b3-button b3-button--small xlc-clip-mini-btn";
                actPromote.textContent = "⭐";
                actPromote.title = this.dualT("dualPanel.promoteMiniTip", "存为常用语");
                actPromote.addEventListener("click", (e) => {
                    e.stopPropagation();
                    this.promoteClipToCommon(item.text);
                });

                const actClean = document.createElement("button");
                actClean.type = "button";
                actClean.className = "b3-button b3-button--small xlc-clip-mini-btn";
                actClean.textContent = "🧼";
                actClean.title = this.dualT("dualPanel.cleanMiniTip", "清洗格式后插入或复制");
                actClean.addEventListener("click", (e) => {
                    e.stopPropagation();
                    this.showClipCleanMenu(item.text, actClean);
                });

                const actCopy = document.createElement("button");
                actCopy.type = "button";
                actCopy.className = "b3-button b3-button--small xlc-clip-mini-btn";
                actCopy.textContent = "📋";
                actCopy.title = "复制";
                actCopy.addEventListener("click", async (e) => {
                    e.stopPropagation();
                    await this.deps.copyText(item.text);
                    this.deps.notify?.("info", this.dualT("dualPanel.copied", "已复制到剪贴板"));
                });

                itemActions.append(actInsert, actPromote, actClean, actCopy);
                itemRow.append(metaRow, textSnippet, itemActions);
                historyList.appendChild(itemRow);
            }

            body.appendChild(historyList);
        }
    }

export function buildClipPanel(this: DialogRuntime): HTMLElement {
        const panel = document.createElement("aside");
        panel.className = "xlc-clip-panel" + (this.clipPanelCollapsed ? " xlc-clip-panel--collapsed" : "");
        panel.setAttribute("aria-label", this.dualT("dualPanel.clipPanelAria", "剪贴板专属快调面板"));
        panel.dataset.xlcControl = "panel.clipboard";
        this.clipPanelEl = panel;

        // 折叠侧条（收起状态下只占极窄宽度，点击一键展开）
        const collapsedStrip = document.createElement("div");
        collapsedStrip.className = "xlc-clip-collapsed-strip";
        collapsedStrip.title = this.dualT("dualPanel.expandClipPanel", "展开剪贴板面板");
        collapsedStrip.setAttribute("aria-label", this.dualT("dualPanel.expandClipPanel", "展开剪贴板面板"));
        const stripIcon = document.createElement("span");
        stripIcon.className = "xlc-clip-collapsed-icon";
        stripIcon.textContent = "📋";
        const stripText = document.createElement("span");
        stripText.className = "xlc-clip-collapsed-text";
        stripText.textContent = "剪贴板";
        const stripArrow = document.createElement("span");
        stripArrow.className = "xlc-clip-collapsed-arrow";
        stripArrow.textContent = "▶";
        collapsedStrip.append(stripIcon, stripText, stripArrow);
        collapsedStrip.addEventListener("click", () => this.toggleClipPanelCollapse(false));
        panel.appendChild(collapsedStrip);

        // 展开容器
        const expandWrap = document.createElement("div");
        expandWrap.className = "xlc-clip-expand-wrap";

        // 头部
        const head = document.createElement("div");
        head.className = "xlc-clip-panel-head";

        const titleWrap = document.createElement("div");
        titleWrap.className = "xlc-clip-head-title";
        const titleIcon = document.createElement("span");
        titleIcon.className = "xlc-clip-head-icon";
        titleIcon.textContent = "📋";
        const titleText = document.createElement("strong");
        titleText.textContent = this.dualT("dualPanel.clipPanelTitle", "剪贴板快调");
        titleWrap.append(titleIcon, titleText);

        const toolsWrap = document.createElement("div");
        toolsWrap.className = "xlc-clip-head-tools";

        // 刷新按钮
        const refreshBtn = document.createElement("button");
        refreshBtn.type = "button";
        refreshBtn.className = "b3-button b3-button--text xlc-clip-tool-btn";
        refreshBtn.textContent = "⟳";
        refreshBtn.title = this.dualT("dualPanel.syncClipTip", "从操作系统同步最新剪贴板");
        refreshBtn.setAttribute("aria-label", this.dualT("dualPanel.syncClipAria", "同步系统剪贴板"));
        refreshBtn.addEventListener("click", async () => {
            refreshBtn.classList.add("xlc-spinning");
            try {
                const txt = await this.deps.syncSystemClipboard?.();
                if (txt) {
                    this.deps.notify?.("info", this.dualT("dualPanel.clipSynced", "已同步最新系统剪贴板内容"));
                } else {
                    this.deps.notify?.("info", this.dualT("dualPanel.clipNoNewText", "剪贴板暂无新文本"));
                }
                this.renderClipPanelContent();
            } catch {
                this.deps.notify?.("error", this.dualT("dualPanel.clipReadError", "读取系统剪贴板失败，请检查浏览器权限"));
            } finally {
                setTimeout(() => refreshBtn.classList.remove("xlc-spinning"), 300);
            }
        });

        // 清空按钮
        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.className = "b3-button b3-button--text xlc-clip-tool-btn";
        clearBtn.textContent = "🗑";
        clearBtn.title = this.dualT("dualPanel.clearHistoryTip", "清空剪贴板暂存历史");
        clearBtn.setAttribute("aria-label", this.dualT("dualPanel.clearHistoryTip", "清空剪贴板暂存历史"));
        clearBtn.addEventListener("click", () => {
            openConfirmDialog({
                title: this.dualT("dualPanel.clearHistoryTitle", "⚠️ 清空暂存"),
                message: this.dualT("dualPanel.clearHistoryConfirm", "确定清空全部剪贴板暂存记录？"),
                confirmText: this.deps.t("delete") || "清空",
                cancelText: this.deps.t("cancel") || "取消",
                danger: true,
                onConfirm: () => {
                    this.deps.clearClipboardHistory?.();
                    this.deps.notify?.("info", this.dualT("dualPanel.historyCleared", "已清空剪贴板历史暂存"));
                    this.renderClipPanelContent();
                    this.updateHistoryBarRef?.();
                },
            });
        });

        // 收起按钮
        const collapseBtn = document.createElement("button");
        collapseBtn.type = "button";
        collapseBtn.className = "b3-button b3-button--text xlc-clip-tool-btn";
        collapseBtn.textContent = "◀";
        collapseBtn.title = this.dualT("dualPanel.collapseClipPanel", "收起剪贴板面板");
        collapseBtn.setAttribute("aria-label", this.dualT("dualPanel.collapseClipPanel", "收起剪贴板面板"));
        collapseBtn.addEventListener("click", () => this.toggleClipPanelCollapse(true));

        if (this.deps.toggleClipboardPause15m) {
            toolsWrap.append(this.buildClipboardPauseButton(true), refreshBtn, clearBtn, collapseBtn);
        } else {
            toolsWrap.append(refreshBtn, clearBtn, collapseBtn);
        }
        head.append(titleWrap, toolsWrap);
        expandWrap.appendChild(head);

        // 面板主体列表
        const body = document.createElement("div");
        body.className = "xlc-clip-panel-body";
        this.clipPanelBodyEl = body;
        expandWrap.appendChild(body);

        panel.appendChild(expandWrap);
        this.renderClipPanelContent();
        return panel;
    }

export function toggleClipPanelCollapse(this: DialogRuntime, collapse?: boolean): void {
        this.clipPanelCollapsed = collapse !== undefined ? collapse : !this.clipPanelCollapsed;
        if (this.clipPanelEl) {
            this.clipPanelEl.classList.toggle("xlc-clip-panel--collapsed", this.clipPanelCollapsed);
            if (!this.clipPanelCollapsed) {
                this.clipPanelEl.style.width = `${this.columnWidths.clip}px`;
                this.clipPanelEl.style.flex = `0 0 ${this.columnWidths.clip}px`;
            } else {
                this.clipPanelEl.style.width = "";
                this.clipPanelEl.style.flex = "";
            }
        }
        if (this.clipResizerEl) {
            this.clipResizerEl.classList.toggle("xlc-col-resizer--disabled", this.clipPanelCollapsed);
            if (this.clipPanelCollapsed) {
                this.clipResizerEl.setAttribute("tabindex", "-1");
                this.clipResizerEl.setAttribute("aria-hidden", "true");
            } else {
                this.clipResizerEl.setAttribute("tabindex", "0");
                this.clipResizerEl.removeAttribute("aria-hidden");
            }
        }
        this.deps.onClipPanelCollapsedChange?.(this.clipPanelCollapsed);
    }

export function syncPassthroughMask(this: DialogRuntime): void {
        const dialogWrap = this.dialog?.element;
        if (!dialogWrap) return;
        const passthrough = this.isNonModalMode();
        // 防御性清理：早期逻辑曾误将 xlc-dialog-mask--passthrough 加到 document.body，导致全页不可点
        try {
            if (typeof document !== "undefined") {
                document.body?.classList?.remove("xlc-dialog-mask--passthrough");
                document.documentElement?.classList?.remove("xlc-dialog-mask--passthrough");
            }
        } catch {
            // ignore
        }
        dialogWrap.classList.toggle("xlc-dialog-mask--passthrough", passthrough);
        dialogWrap.classList.toggle("xlc-dialog--pinned", this.pinWindow);
        // 真实思源 3.8.x 中 dialog.element 为外层 .b3-dialog--open，内部才包含 .b3-dialog 与 .b3-dialog__scrim
        const innerDialogEl = dialogWrap.querySelector<HTMLElement>(".b3-dialog");
        if (innerDialogEl && innerDialogEl !== dialogWrap) {
            innerDialogEl.classList.toggle("xlc-dialog-mask--passthrough", passthrough);
            innerDialogEl.classList.toggle("xlc-dialog--pinned", this.pinWindow);
        }
        const maskEl = dialogWrap.parentElement;
        if (maskEl && maskEl.tagName !== "BODY" && maskEl.tagName !== "HTML") {
            maskEl.classList.toggle("xlc-dialog-mask--passthrough", passthrough);
        }
        const containerEl = dialogWrap.querySelector<HTMLElement>(".b3-dialog__container");
        if (containerEl) {
            containerEl.classList.toggle("xlc-dialog--pinned", this.pinWindow);
            if (typeof containerEl.setAttribute === "function") {
                if (!containerEl.getAttribute?.("role")) containerEl.setAttribute("role", "dialog");
                if (!containerEl.getAttribute?.("aria-label")) containerEl.setAttribute("aria-label", this.deps.t("pluginName"));
                containerEl.setAttribute?.("aria-modal", passthrough ? "false" : "true");
            }
        }
        // 非模态下临时摘除宿主原生 Dialog.trapFocus，避免 Tab 在编辑器中被宿主拉回浮窗或被首尾锁死
        try {
            const hostTrap = (this.dialog as unknown as {trapFocus?: EventListener})?.trapFocus;
            if (typeof hostTrap === "function" && typeof document !== "undefined" && typeof document.removeEventListener === "function") {
                if (passthrough && !this.hostTrapDetached) {
                    document.removeEventListener("keydown", hostTrap, true);
                    this.hostTrapDetached = true;
                } else if (!passthrough && this.hostTrapDetached) {
                    document.addEventListener("keydown", hostTrap, true);
                    this.hostTrapDetached = false;
                }
            }
        } catch {
            // ignore
        }
    }

export function mobilePrimaryIsCopy(this: DialogRuntime): boolean {
        if (!this.deps.isMobile()) return false;
        if (this.insertTarget) return false;
        const hasEditor = this.deps.hasActiveEditor?.() ?? false;
        const hasTarget = this.deps.hasInsertTarget?.() ?? false;
        return !(hasEditor && hasTarget);
    }

export function restoreFocusToSearch(this: DialogRuntime): void {
        this.dialog?.element.querySelector<HTMLElement>(".xlc-search-input")?.focus();
    }

export function focusInput(this: DialogRuntime): void {
        this.dialog?.element?.querySelector<HTMLInputElement>(".xlc-search-input")?.focus();
    }
