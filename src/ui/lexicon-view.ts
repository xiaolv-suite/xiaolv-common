/**
 * 个人词库 · 独立列表 / 详情视图（Batch 1 · Line E）
 *
 * 只负责渲染与交互；条目来源、插入/复制、元信息差异预览与写回都由 Batch 2 注入。
 * 不修改思源原文，不写存储，不引用导出/AI 实现。
 */

import type {
    LexiconAssetKind,
    LexiconEntry,
    LexiconFilterScope,
    LexiconFilterState,
    LexiconMetaDiffRow,
    LexiconMetaPatch,
    LexiconViewDeps,
} from "./lexicon-types";
import {toErrorMessage} from "../model/errors";
import {formatLexiconDocPath} from "../model/lexicon-path";

const SVG_NS = "http://www.w3.org/2000/svg";
const UNCATEGORIZED_LABEL = "未分类";
/** 词库可能上千条：每次只渲染一页，滚动到底或点击「加载更多」继续追加，并在顶部显示真实总数。 */
const PAGE_SIZE = 50;

export interface LexiconMetaFormValues {
    shortcode: string;
    alias: string;
    category: string;
    tags: readonly string[];
}

/**
 * 只把用户实际改过的字段带进 patch：详情里的“未分类”只是展示占位符，
 * 未改动时不得写回成真实子分类；清空分类表示回到 词库/词条 根分类。
 */
export function buildMetaPatchFromForm(entry: LexiconEntry, values: LexiconMetaFormValues): LexiconMetaPatch {
    const patch: LexiconMetaPatch = {};
    const shortcode = values.shortcode.trim();
    if (shortcode !== (entry.shortcode ?? "")) patch.shortcode = shortcode;
    const alias = values.alias.trim();
    if (alias !== (entry.alias ?? "")) patch.alias = alias;
    const baselineCategory = entry.category === UNCATEGORIZED_LABEL ? "" : (entry.category ?? "");
    const category = values.category.trim();
    if (category !== baselineCategory) patch.category = category;
    const nextTags = [...values.tags].map((tag) => tag.trim()).filter(Boolean).sort();
    const currentTags = [...(entry.tags ?? [])].map((tag) => tag.trim()).filter(Boolean).sort();
    if (nextTags.join("\u0001") !== currentTags.join("\u0001")) patch.tags = nextTags;
    return patch;
}

type IconName = "search" | "sparkle" | "export" | "plus" | "copy" | "edit" | "open" | "refresh" | "close";

const ICON_PATHS: Record<IconName, string> = {
    search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm5 11.5L20 20",
    sparkle: "M12 3.5c.4 3.9 1.9 5.4 5.8 5.8-3.9.4-5.4 1.9-5.8 5.8-.4-3.9-1.9-5.4-5.8-5.8 3.9-.4 5.4-1.9 5.8-5.8ZM18.4 15.1c.2 1.8.9 2.5 2.7 2.7-1.8.2-2.5.9-2.7 2.7-.2-1.8-.9-2.5-2.7-2.7 1.8-.2 2.5-.9 2.7-2.7Z",
    export: "M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3",
    plus: "M12 5v14M5 12h14",
    copy: "M9 9h10v10H9zM5 15V5h10",
    edit: "m4 20 4-1 10-10-3-3L5 16l-1 4Z",
    open: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
    refresh: "M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5",
    close: "m6 6 12 12M18 6 6 18",
};

function makeIcon(doc: Document, name: IconName): SVGSVGElement {
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "14");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.classList.add("xlc-lexicon-icon");
    const path = doc.createElementNS(SVG_NS, "path");
    path.setAttribute("d", ICON_PATHS[name]);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.7");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    return svg;
}

function el<K extends keyof HTMLElementTagNameMap>(
    doc: Document,
    tag: K,
    className?: string,
    text?: string,
): HTMLElementTagNameMap[K] {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
}

function button(doc: Document, className: string, label: string, icon?: IconName): HTMLButtonElement {
    const btn = el(doc, "button", className);
    btn.type = "button";
    btn.setAttribute("aria-label", label);
    btn.title = label;
    if (icon) btn.appendChild(makeIcon(doc, icon));
    return btn;
}

function normalize(value: string): string {
    return value.toLowerCase().replace(/\s+/g, "").replace(/[，,、;；·.\-—_/]/g, "");
}

function kindLabel(kind: LexiconAssetKind): string {
    return kind === "term" ? "词条" : "短语";
}

export class LexiconView {
    private readonly doc: Document;
    private state: LexiconFilterState = {scope: "all", query: ""};
    private selectedId = "";
    private newMenuCleanup?: () => void;
    private editing = false;
    private pendingPatch: LexiconMetaPatch | null = null;
    private diffToken = "";
    private diffRows: ReadonlyArray<LexiconMetaDiffRow> = [];
    private toastTimer: number | null = null;
    private loading = false;
    private loadError = "";
    private visibleLimit = PAGE_SIZE;
    private readonly root: HTMLElement;
    private readonly actions: HTMLElement;
    private readonly location: HTMLElement;
    private readonly chips: HTMLElement;
    private readonly listHost: HTMLElement;
    private readonly detailHost: HTMLElement;
    private readonly toastHost: HTMLElement;

    constructor(
        private readonly container: HTMLElement,
        private readonly deps: LexiconViewDeps,
    ) {
        this.doc = container.ownerDocument;
        this.container.classList.add("xlc-lexicon");
        this.root = el(this.doc, "div", "xlc-lexicon-shell");

        const head = el(this.doc, "div", "xlc-lexicon-head");
        const titleWrap = el(this.doc, "div", "xlc-lexicon-title-wrap");
        titleWrap.appendChild(el(this.doc, "h3", "xlc-lexicon-title", this.tr("lexiconTitle", "个人词库")));
        titleWrap.appendChild(el(this.doc, "p", "xlc-lexicon-sub", this.tr("lexiconSub", "词条与短语的唯一真源，编辑请回到思源文档")));
        this.location = el(this.doc, "p", "xlc-lexicon-location");
        titleWrap.appendChild(this.location);
        head.appendChild(titleWrap);

        this.actions = el(this.doc, "div", "xlc-lexicon-actions");
        head.appendChild(this.actions);
        this.root.appendChild(head);

        const toolbar = el(this.doc, "div", "xlc-lexicon-toolbar");
        const searchBox = el(this.doc, "div", "xlc-lexicon-search");
        searchBox.appendChild(makeIcon(this.doc, "search"));
        const input = el(this.doc, "input", "xlc-lexicon-search-input");
        input.type = "search";
        input.autocomplete = "off";
        input.placeholder = this.tr("lexiconSearch", "搜索词条、拼音、简码或别名…");
        input.setAttribute("aria-label", input.placeholder);
        input.addEventListener("input", () => {
            this.state = {...this.state, query: input.value};
            this.resetPaging();
            this.emitFilter();
            this.renderList();
            this.renderDetail();
        });
        searchBox.appendChild(input);
        toolbar.appendChild(searchBox);
        this.chips = el(this.doc, "div", "xlc-lexicon-chips");
        this.chips.setAttribute("role", "group");
        this.chips.setAttribute("aria-label", this.tr("lexiconFilters", "词库筛选"));
        toolbar.appendChild(this.chips);
        this.root.appendChild(toolbar);

        const body = el(this.doc, "div", "xlc-lexicon-body");
        this.listHost = el(this.doc, "div", "xlc-lexicon-list");
        this.listHost.setAttribute("role", "listbox");
        this.listHost.setAttribute("aria-label", this.tr("lexiconListAria", "词库条目"));
        this.listHost.addEventListener("scroll", () => this.maybeLoadMoreOnScroll(), {passive: true});
        this.detailHost = el(this.doc, "aside", "xlc-lexicon-detail");
        body.append(this.listHost, this.detailHost);
        this.root.appendChild(body);

        this.toastHost = el(this.doc, "div", "xlc-lexicon-inline-toast");
        this.toastHost.setAttribute("role", "status");
        this.root.appendChild(this.toastHost);

        this.container.replaceChildren(this.root);
        this.renderActions();
        this.refresh();
    }

    /** 宿主在异步读取词库前后调用：先渲染加载态/失败态，避免词库页长时间空白。 */
    setLoading(loading: boolean, error = ""): void {
        this.loading = loading;
        this.loadError = loading ? "" : String(error ?? "").trim();
        this.renderChips();
        this.renderList();
        this.renderDetail();
    }

    /** 外部数据变化后调用；保留当前筛选、搜索与选中项（若仍存在）。 */
    refresh(): void {
        if (this.selectedId && !this.filtered().some((e) => e.id === this.selectedId)) {
            this.selectedId = "";
        }
        this.renderActions();
        this.renderLocation();
        this.renderChips();
        this.renderList();
        this.renderDetail();
    }

    private resetPaging(): void {
        this.visibleLimit = PAGE_SIZE;
        if (this.listHost) this.listHost.scrollTop = 0;
    }

    private renderLocation(): void {
        const path = formatLexiconDocPath(this.deps.getDocPath?.() ?? "");
        this.location.textContent = path ? `当前位置：${path}` : "";
        this.location.hidden = !path;
    }

    destroy(): void {
        this.newMenuCleanup?.();
        this.newMenuCleanup = undefined;
        if (this.toastTimer != null) {
            this.doc.defaultView?.clearTimeout(this.toastTimer);
            this.toastTimer = null;
        }
        this.container.classList.remove("xlc-lexicon");
        this.container.replaceChildren();
    }

    private tr(key: string, fallback: string): string {
        return this.deps.t ? this.deps.t(key, fallback) : fallback;
    }

    private notify(message: string, kind: "info" | "error" = "info"): void {
        if (this.deps.onNotify) {
            this.deps.onNotify(message, kind);
            return;
        }
        this.toastHost.textContent = message;
        this.toastHost.classList.toggle("is-error", kind === "error");
        this.toastHost.classList.add("is-visible");
        if (this.toastTimer != null) this.doc.defaultView?.clearTimeout(this.toastTimer);
        this.toastTimer = this.doc.defaultView?.setTimeout(() => {
            this.toastHost.classList.remove("is-visible");
            this.toastTimer = null;
        }, 2600) ?? null;
    }

    private renderActions(): void {
        this.actions.replaceChildren();
        this.newMenuCleanup?.();
        this.newMenuCleanup = undefined;
        if (this.deps.onCreateEntry || this.deps.onCreateFromClipboard) {
            const wrap = el(this.doc, "div", "xlc-lexicon-new-wrap");
            const newBtn = button(this.doc, "xlc-lexicon-btn xlc-lexicon-btn--primary", this.tr("lexiconNew", "新建"), "plus");
            newBtn.appendChild(el(this.doc, "span", "", this.tr("lexiconNew", "新建")));
            newBtn.appendChild(el(this.doc, "span", "xlc-lexicon-new-caret", "▾"));
            newBtn.setAttribute("aria-haspopup", "menu");
            newBtn.setAttribute("aria-expanded", "false");
            const menu = el(this.doc, "div", "xlc-lexicon-new-menu");
            menu.setAttribute("role", "menu");
            menu.hidden = true;
            const item = (label: string, run: () => void) => {
                const b = el(this.doc, "button", "xlc-lexicon-new-item", label);
                b.type = "button";
                b.setAttribute("role", "menuitem");
                b.addEventListener("click", () => {
                    menu.hidden = true;
                    newBtn.setAttribute("aria-expanded", "false");
                    run();
                });
                menu.appendChild(b);
            };
            item(this.tr("lexiconNewTerm", "新建词条"), () => this.deps.onCreateEntry?.("term"));
            item(this.tr("lexiconNewPhrase", "新建短语"), () => this.deps.onCreateEntry?.("phrase"));
            if (this.deps.onCreateFromClipboard) item(this.tr("lexiconNewFromClipboard", "从剪贴板新建"), () => this.deps.onCreateFromClipboard?.());
            if (this.deps.onImportEntries) item(this.tr("lexiconImport", "批量导入…"), () => this.deps.onImportEntries?.());
            newBtn.addEventListener("click", (event) => {
                event.stopPropagation();
                const open = menu.hidden;
                menu.hidden = !open;
                newBtn.setAttribute("aria-expanded", open ? "true" : "false");
            });
            wrap.append(newBtn, menu);
            this.actions.appendChild(wrap);
            const dismiss = (event: MouseEvent) => {
                if (!wrap.contains(event.target as Node)) {
                    menu.hidden = true;
                    newBtn.setAttribute("aria-expanded", "false");
                }
            };
            this.doc.addEventListener("click", dismiss, true);
            this.newMenuCleanup = () => this.doc.removeEventListener("click", dismiss, true);
        }
        if (this.deps.onRequestAi) {
            const aiBtn = button(this.doc, "xlc-lexicon-btn", this.tr("lexiconAi", "AI 生词"), "sparkle");
            aiBtn.appendChild(el(this.doc, "span", "", this.tr("lexiconAi", "AI 生词")));
            aiBtn.addEventListener("click", () => this.deps.onRequestAi?.());
            this.actions.appendChild(aiBtn);
        }
        if (this.deps.onRequestExport) {
            const exportBtn = button(this.doc, "xlc-lexicon-btn xlc-lexicon-btn--primary", this.tr("lexiconExport", "导出到输入法"), "export");
            exportBtn.appendChild(el(this.doc, "span", "", this.tr("lexiconExport", "导出到输入法")));
            exportBtn.addEventListener("click", () => this.deps.onRequestExport?.());
            this.actions.appendChild(exportBtn);
        }
        if (this.deps.onRefresh) {
            const refreshBtn = button(this.doc, "xlc-lexicon-icon-btn", this.tr("lexiconRefresh", "刷新"), "refresh");
            refreshBtn.addEventListener("click", () => {
                void this.runRefresh();
            });
            this.actions.appendChild(refreshBtn);
        }
        if (this.deps.onOpenDoc) {
            const openDocBtn = button(this.doc, "xlc-lexicon-icon-btn", this.tr("lexiconOpenDoc", "打开词库文档"), "open");
            openDocBtn.addEventListener("click", () => this.deps.onOpenDoc?.());
            this.actions.appendChild(openDocBtn);
        }
        if (this.deps.onClose) {
            const closeBtn = button(this.doc, "xlc-lexicon-icon-btn xlc-lexicon-close-btn", this.tr("close", "关闭"), "close");
            closeBtn.addEventListener("click", () => this.deps.onClose?.());
            this.actions.appendChild(closeBtn);
        }
    }

    /** 当前筛选后的条目 ID，供导出范围「当前筛选」使用。 */
    getVisibleIds(): string[] {
        return this.filtered().map((entry) => entry.id);
    }

    private filtered(): LexiconEntry[] {
        const all = this.deps.getEntries();
        let list = all.filter((entry) => {
            if (this.state.scope === "term") return entry.kind === "term";
            if (this.state.scope === "phrase") return entry.kind === "phrase";
            if (this.state.scope === "pending") return entry.status === "pending";
            return true;
        });
        const query = normalize(this.state.query);
        if (query) {
            list = list.filter((entry) =>
                normalize(entry.title).includes(query)
                || normalize(entry.shortcode || "").includes(query)
                || normalize(entry.alias || "").includes(query)
                || normalize(entry.category || "").includes(query),
            );
        }
        return list;
    }

    private renderChips(): void {
        const all = this.deps.getEntries();
        const definitions: Array<{scope: LexiconFilterScope; label: string; count: number}> = [
            {scope: "all", label: this.tr("lexiconScopeAll", "全部"), count: all.length},
            {scope: "term", label: this.tr("lexiconScopeTerm", "词条"), count: all.filter((e) => e.kind === "term").length},
            {scope: "phrase", label: this.tr("lexiconScopePhrase", "短语"), count: all.filter((e) => e.kind === "phrase").length},
            {scope: "pending", label: this.tr("lexiconScopePending", "待审核"), count: all.filter((e) => e.status === "pending").length},
        ];
        this.chips.replaceChildren();
        for (const def of definitions) {
            const chip = el(this.doc, "button", "xlc-lexicon-chip");
            chip.type = "button";
            chip.setAttribute("aria-pressed", String(this.state.scope === def.scope));
            chip.dataset.scope = def.scope;
            chip.appendChild(el(this.doc, "span", "", def.label));
            chip.appendChild(el(this.doc, "span", "xlc-lexicon-chip-count", String(def.count)));
            chip.addEventListener("click", () => {
                this.state = {...this.state, scope: def.scope};
                this.resetPaging();
                this.renderChips();
                this.emitFilter();
                this.renderList();
                this.renderDetail();
            });
            this.chips.appendChild(chip);
        }
    }

    private emitFilter(): void {
        this.deps.onFilterChange?.({...this.state});
    }

    private format(template: string, values: Record<string, string | number>): string {
        return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
    }

    private renderList(): void {
        const all = this.deps.getEntries();
        const entries = this.filtered();
        const prevScroll = this.listHost.scrollTop;
        this.listHost.replaceChildren();
        this.listHost.setAttribute("aria-busy", this.loading ? "true" : "false");
        if (this.loading) {
            this.renderLoadingState();
            return;
        }
        if (this.loadError) {
            this.renderErrorState();
            return;
        }
        if (entries.length === 0) {
            const empty = el(this.doc, "div", "xlc-lexicon-empty");
            const filteredEmpty = all.length > 0;
            empty.appendChild(el(this.doc, "b", "", filteredEmpty
                ? this.tr("lexiconNoMatchTitle", "")
                : this.tr("lexiconEmptyTitle", "没有匹配的词库条目")));
            empty.appendChild(el(this.doc, "span", "", filteredEmpty
                ? this.tr("lexiconNoMatchHint", "")
                : this.tr("lexiconEmptyHint", "换个筛选，或回到思源文档新增一条。")));
            if (filteredEmpty) {
                const actions = el(this.doc, "div", "xlc-lexicon-empty-actions");
                const clear = el(this.doc, "button", "xlc-lexicon-btn xlc-lexicon-btn--primary", this.tr("clearFilters", ""));
                clear.type = "button";
                clear.addEventListener("click", () => {
                    this.state = {scope: "all", query: ""};
                    const input = this.root.querySelector<HTMLInputElement>(".xlc-lexicon-search-input");
                    if (input) input.value = "";
                    this.resetPaging();
                    this.renderChips();
                    this.emitFilter();
                    this.renderList();
                    this.renderDetail();
                });
                actions.appendChild(clear);
                empty.appendChild(actions);
            } else if (this.deps.getEntries().length === 0 && !this.deps.isBound?.() && (this.deps.onBindDoc || this.deps.onCreateDoc)) {
                const actions = el(this.doc, "div", "xlc-lexicon-empty-actions");
                if (this.deps.onBindDoc) {
                    const bind = el(this.doc, "button", "xlc-lexicon-btn", this.tr("lexiconBindDoc", "绑定当前文档"));
                    bind.type = "button";
                    bind.addEventListener("click", () => {
                        void this.runAction(async () => {
                            await this.deps.onBindDoc?.();
                            this.refresh();
                        }, this.tr("lexiconBound", "已绑定"));
                    });
                    actions.appendChild(bind);
                }
                if (this.deps.onCreateDoc) {
                    const create = el(this.doc, "button", "xlc-lexicon-btn xlc-lexicon-btn--primary", this.tr("lexiconCreateDoc", "新建标准文档"));
                    create.type = "button";
                    create.addEventListener("click", () => {
                        void this.runAction(async () => {
                            await this.deps.onCreateDoc?.();
                            this.refresh();
                        }, this.tr("lexiconCreated", "已创建"));
                    });
                    actions.appendChild(create);
                }
                empty.appendChild(actions);
            }
            this.listHost.appendChild(empty);
            return;
        }
        if (!entries.some((entry) => entry.id === this.selectedId)) {
            this.selectedId = entries[0]?.id ?? "";
        }

        // 顶部可见计数：始终显示真实总数与当前已渲染条数，避免大量词条被静默截断。
        const shownCount = Math.min(entries.length, Math.max(PAGE_SIZE, this.visibleLimit));
        const filterActive = this.state.scope !== "all" || Boolean(normalize(this.state.query));
        const countBar = el(this.doc, "div", "xlc-lexicon-count-bar");
        countBar.setAttribute("role", "status");
        countBar.setAttribute("aria-live", "polite");
        countBar.dataset.shown = String(shownCount);
        countBar.dataset.total = String(entries.length);
        countBar.textContent = filterActive
            ? this.format(this.tr("lexiconCountMatched", "已显示 {shown} / 匹配 {matched} 条（词库共 {all} 条）"), {
                shown: shownCount,
                matched: entries.length,
                all: all.length,
            })
            : this.format(this.tr("lexiconCountShown", "已显示 {shown} / 共 {total} 条"), {
                shown: shownCount,
                total: entries.length,
            });
        this.listHost.appendChild(countBar);

        const groups: Array<{kind: LexiconAssetKind; entries: LexiconEntry[]}> = [
            {kind: "term", entries: entries.filter((e) => e.kind === "term")},
            {kind: "phrase", entries: entries.filter((e) => e.kind === "phrase")},
        ];
        let remaining = shownCount;
        for (const group of groups) {
            if (group.entries.length === 0 || remaining <= 0) continue;
            const head = el(this.doc, "div", "xlc-lexicon-group");
            head.appendChild(el(this.doc, "span", "", kindLabel(group.kind)));
            head.appendChild(el(this.doc, "span", "xlc-lexicon-group-count", String(group.entries.length)));
            this.listHost.appendChild(head);
            const pageEntries = group.entries.slice(0, remaining);
            for (const entry of pageEntries) {
                this.listHost.appendChild(this.renderRow(entry));
            }
            remaining -= pageEntries.length;
        }
        if (shownCount < entries.length) {
            const more = el(this.doc, "div", "xlc-lexicon-more");
            more.appendChild(el(this.doc, "span", "xlc-lexicon-more-hint", this.format(
                this.tr("lexiconMoreHint", "还有 {remaining} 条未显示，可继续滚动或点击加载更多。"),
                {remaining: entries.length - shownCount},
            )));
            const moreBtn = el(this.doc, "button", "xlc-lexicon-btn xlc-lexicon-more-btn", this.format(
                this.tr("lexiconLoadMore", "加载更多（再显示 {step} 条）"),
                {step: Math.min(PAGE_SIZE, entries.length - shownCount)},
            ));
            moreBtn.type = "button";
            moreBtn.addEventListener("click", () => {
                this.visibleLimit = shownCount + PAGE_SIZE;
                this.renderList();
            });
            more.appendChild(moreBtn);
            this.listHost.appendChild(more);
        }
        this.listHost.scrollTop = prevScroll;
    }

    private renderLoadingState(): void {
        const box = el(this.doc, "div", "xlc-lexicon-loading");
        box.setAttribute("role", "status");
        box.setAttribute("aria-live", "polite");
        const spinner = el(this.doc, "span", "xlc-lexicon-spinner");
        spinner.setAttribute("aria-hidden", "true");
        box.appendChild(spinner);
        const copy = el(this.doc, "div", "xlc-lexicon-loading-copy");
        copy.appendChild(el(this.doc, "b", "", this.tr("lexiconLoading", "正在读取词库…")));
        copy.appendChild(el(this.doc, "span", "", this.tr("lexiconLoadingHint", "正在建立词条索引，词库内容较多时请稍候。")));
        box.appendChild(copy);
        this.listHost.appendChild(box);
        for (let index = 0; index < 4; index += 1) {
            this.listHost.appendChild(el(this.doc, "div", "xlc-lexicon-skeleton"));
        }
    }

    private renderErrorState(): void {
        const box = el(this.doc, "div", "xlc-lexicon-empty xlc-lexicon-load-error");
        box.setAttribute("role", "alert");
        box.appendChild(el(this.doc, "b", "", this.tr("lexiconLoadFailed", "词库读取失败")));
        box.appendChild(el(this.doc, "span", "", this.tr("lexiconLoadFailedHint", "请检查绑定的《个人词库》文档是否可读，然后重试。")));
        const actions = el(this.doc, "div", "xlc-lexicon-empty-actions");
        const retry = el(this.doc, "button", "xlc-lexicon-btn xlc-lexicon-btn--primary", this.tr("lexiconRetry", "重试"));
        retry.type = "button";
        retry.addEventListener("click", () => {
            void this.runRefresh();
        });
        actions.appendChild(retry);
        box.appendChild(actions);
        this.listHost.appendChild(box);
    }

    private async runRefresh(): Promise<void> {
        if (this.loading) return;
        this.loading = true;
        this.loadError = "";
        this.renderList();
        this.renderDetail();
        try {
            await this.deps.onRefresh?.();
            this.loading = false;
            this.loadError = String(this.deps.getLoadError?.() ?? "").trim();
            this.refresh();
        } catch (err) {
            this.loading = false;
            this.loadError = toErrorMessage(err);
            this.renderList();
            this.renderDetail();
        }
    }

    private maybeLoadMoreOnScroll(): void {
        if (this.loading || this.loadError) return;
        const entries = this.filtered();
        const shown = Math.min(entries.length, Math.max(PAGE_SIZE, this.visibleLimit));
        if (shown >= entries.length) return;
        if (this.listHost.clientHeight <= 0) return;
        if (this.listHost.scrollHeight - this.listHost.scrollTop - this.listHost.clientHeight <= 160) {
            this.visibleLimit = shown + PAGE_SIZE;
            this.renderList();
        }
    }

    private updateSelection(): void {
        this.listHost.querySelectorAll<HTMLElement>(".xlc-lexicon-row").forEach((row) => {
            const selected = row.dataset.id === this.selectedId;
            row.classList.toggle("is-selected", selected);
            row.setAttribute("aria-selected", String(selected));
        });
    }

    private renderRow(entry: LexiconEntry): HTMLElement {
        const row = el(this.doc, "div", "xlc-lexicon-row");
        row.tabIndex = 0;
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", String(this.selectedId === entry.id));
        row.dataset.id = entry.id;
        if (this.selectedId === entry.id) row.classList.add("is-selected");

        const kind = el(this.doc, "span", `xlc-lexicon-kind is-${entry.kind}`, entry.kind === "term" ? "词" : "句");
        kind.setAttribute("aria-hidden", "true");
        row.appendChild(kind);

        const main = el(this.doc, "div", "xlc-lexicon-row-main");
        main.appendChild(el(this.doc, "span", "xlc-lexicon-row-title", entry.title));
        const meta = el(this.doc, "div", "xlc-lexicon-row-meta");
        if (entry.shortcode) meta.appendChild(el(this.doc, "span", "xlc-lexicon-code", entry.shortcode));
        if (entry.alias) meta.appendChild(el(this.doc, "span", "xlc-lexicon-alias", entry.alias));
        if (entry.category) meta.appendChild(el(this.doc, "span", "", `· ${entry.category}`));
        if (entry.status === "pending") meta.appendChild(el(this.doc, "span", "xlc-lexicon-tag is-warn", this.tr("lexiconDraft", "待审核")));
        main.appendChild(meta);
        row.appendChild(main);

        const side = el(this.doc, "div", "xlc-lexicon-row-side");
        side.appendChild(el(this.doc, "span", "xlc-lexicon-usage", `${entry.usageCount ?? 0} 次`));
        if (this.deps.onInsert) {
            const insert = button(this.doc, "xlc-lexicon-row-act", this.tr("lexiconInsert", "插入"), "plus");
            insert.addEventListener("click", (event) => {
                event.stopPropagation();
                void this.runAction(() => this.deps.onInsert?.(entry), this.tr("lexiconInserted", "已插入"));
            });
            side.appendChild(insert);
        }
        if (this.deps.onCopy) {
            const copy = button(this.doc, "xlc-lexicon-row-act", this.tr("lexiconCopy", "复制"), "copy");
            copy.addEventListener("click", (event) => {
                event.stopPropagation();
                void this.runAction(() => this.deps.onCopy?.(entry), this.tr("lexiconCopied", "已复制"));
            });
            side.appendChild(copy);
        }
        row.appendChild(side);

        const select = (): void => {
            this.selectedId = entry.id;
            this.editing = false;
            this.pendingPatch = null;
            this.diffToken = "";
            this.diffRows = [];
            // 只切换选中态，不重绘整张列表：上千条词条下点击/键盘选择保持即时。
            this.updateSelection();
            this.renderDetail();
            this.detailHost.scrollTop = 0;
        };
        row.addEventListener("click", select);
        row.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                select();
            }
        });
        return row;
    }

    private async runAction(action: () => void | Promise<void> | undefined, successMessage: string): Promise<void> {
        try {
            const result = action();
            if (result && typeof (result as Promise<void>).then === "function") await result;
            this.notify(successMessage);
        } catch (err) {
            this.notify(toErrorMessage(err), "error");
        }
    }

    private currentEntry(): LexiconEntry | null {
        const entries = this.filtered();
        return entries.find((entry) => entry.id === this.selectedId) ?? entries[0] ?? null;
    }

    private renderDetail(): void {
        this.detailHost.replaceChildren();
        if (this.loading) {
            this.detailHost.appendChild(el(this.doc, "div", "xlc-lexicon-detail-empty", this.tr("lexiconSelectLoading", "正在读取词条…")));
            return;
        }
        const entry = this.currentEntry();
        if (!entry) {
            const empty = el(this.doc, "div", "xlc-lexicon-detail-empty");
            empty.textContent = this.tr("lexiconSelectHint", "选择一个条目查看详情");
            this.detailHost.appendChild(empty);
            return;
        }
        if (!this.selectedId) this.selectedId = entry.id;

        const top = el(this.doc, "div", "xlc-lexicon-detail-top");
        top.appendChild(el(this.doc, "span", `xlc-lexicon-kind is-${entry.kind}`, entry.kind === "term" ? "词条" : "短语"));
        top.appendChild(el(this.doc, "span", `xlc-lexicon-tag ${entry.status === "pending" ? "is-warn" : "is-ok"}`, entry.status === "pending" ? "待审核" : "已审核"));
        this.detailHost.appendChild(top);

        this.detailHost.appendChild(el(this.doc, "h4", "xlc-lexicon-detail-title", entry.title));
        this.detailHost.appendChild(el(this.doc, "p", "xlc-lexicon-detail-sub", `${entry.category || "未分类"} · 用过 ${entry.usageCount ?? 0} 次`));

        const kv = el(this.doc, "dl", "xlc-lexicon-kv");
        this.addKv(kv, "简码", entry.shortcode || "—");
        this.addKv(kv, "别名", entry.alias || "—");
        this.addKv(kv, "分类", entry.category || "—");
        this.addKv(kv, "标签", (entry.tags || []).length > 0 ? (entry.tags || []).map((tag) => `#${tag}#`).join(" ") : "—");
        this.addKv(kv, "更新", entry.updatedLabel || "未知");
        this.detailHost.appendChild(kv);

        if (entry.bodyPreview) {
            this.detailHost.appendChild(el(this.doc, "div", "xlc-lexicon-detail-body", entry.bodyPreview));
        }

        const source = el(this.doc, "div", "xlc-lexicon-source");
        source.appendChild(el(this.doc, "span", "", `来源：${entry.sourceLabel || "个人词库"}`));
        if (this.deps.onOpenSource) {
            const open = el(this.doc, "button", "xlc-lexicon-link");
            open.type = "button";
            open.textContent = this.tr("lexiconOpenSource", "打开原文");
            open.addEventListener("click", () => {
                void this.runAction(() => this.deps.onOpenSource?.(entry), this.tr("lexiconOpening", "正在打开原文"));
            });
            source.appendChild(open);
        }
        this.detailHost.appendChild(source);

        const actions = el(this.doc, "div", "xlc-lexicon-detail-actions");
        if (this.deps.onInsert) {
            const insert = el(this.doc, "button", "xlc-lexicon-btn xlc-lexicon-btn--primary", this.tr("lexiconInsert", "插入"));
            insert.type = "button";
            insert.addEventListener("click", () => void this.runAction(() => this.deps.onInsert?.(entry), this.tr("lexiconInserted", "已插入")));
            actions.appendChild(insert);
        }
        if (this.deps.onCopy) {
            const copy = el(this.doc, "button", "xlc-lexicon-btn", this.tr("lexiconCopy", "复制"));
            copy.type = "button";
            copy.addEventListener("click", () => void this.runAction(() => this.deps.onCopy?.(entry), this.tr("lexiconCopied", "已复制")));
            actions.appendChild(copy);
        }
        if (this.deps.onPreviewMetaEdit && this.deps.onApplyMetaEdit && !this.editing) {
            const edit = el(this.doc, "button", "xlc-lexicon-btn xlc-lexicon-btn--ghost is-wide", this.tr("lexiconEditMeta", "编辑资料"));
            edit.type = "button";
            edit.addEventListener("click", () => {
                this.editing = true;
                this.pendingPatch = null;
                this.diffToken = "";
                this.diffRows = [];
                this.renderDetail();
            });
            actions.appendChild(edit);
        }
        this.detailHost.appendChild(actions);

        if (this.editing) {
            if (this.pendingPatch && this.diffToken) this.renderDiff(entry, this.pendingPatch);
            else this.renderEditForm(entry);
        }
    }

    private addKv(dl: HTMLElement, label: string, value: string): void {
        dl.appendChild(el(this.doc, "dt", "", label));
        dl.appendChild(el(this.doc, "dd", "", value));
    }

    private renderEditForm(entry: LexiconEntry): void {
        const form = el(this.doc, "form", "xlc-lexicon-edit");
        const fields: Array<{key: keyof LexiconMetaPatch; label: string; value: string; multiline?: boolean}> = [
            {key: "shortcode", label: "简码", value: entry.shortcode || ""},
            {key: "alias", label: "别名", value: entry.alias || ""},
            {key: "category", label: "分类", value: entry.category === UNCATEGORIZED_LABEL ? "" : (entry.category || "")},
            {key: "tags", label: "标签", value: (entry.tags || []).join(", ")},
        ];
        const inputs: Partial<Record<keyof LexiconMetaPatch, HTMLInputElement>> = {};
        for (const field of fields) {
            const label = el(this.doc, "label", "xlc-lexicon-field");
            label.appendChild(el(this.doc, "span", "", field.label));
            const input = el(this.doc, "input", "xlc-lexicon-input");
            input.type = "text";
            input.value = field.value;
            if (field.key === "category") input.placeholder = "留空 = 回到词库根分类";
            input.autocomplete = "off";
            input.addEventListener("input", () => {
                this.pendingPatch = null;
                this.diffToken = "";
                this.diffRows = [];
            });
            inputs[field.key] = input;
            label.appendChild(input);
            form.appendChild(label);
        }
        const hint = el(this.doc, "p", "xlc-lexicon-edit-hint", "只改元信息行；正文、标题与删除仍在思源。保存前会先展示差异。");
        form.appendChild(hint);

        const actions = el(this.doc, "div", "xlc-lexicon-edit-actions");
        const save = el(this.doc, "button", "xlc-lexicon-btn xlc-lexicon-btn--primary", this.tr("lexiconPreviewDiff", "预览差异"));
        save.type = "submit";
        const cancel = el(this.doc, "button", "xlc-lexicon-btn", this.tr("lexiconCancel", "取消"));
        cancel.type = "button";
        cancel.addEventListener("click", () => {
            this.editing = false;
            this.pendingPatch = null;
            this.diffToken = "";
            this.diffRows = [];
            this.renderDetail();
        });
        actions.append(save, cancel);
        form.appendChild(actions);

        form.addEventListener("submit", (event) => {
            event.preventDefault();
            const patch = buildMetaPatchFromForm(entry, {
                shortcode: inputs.shortcode?.value ?? "",
                alias: inputs.alias?.value ?? "",
                category: inputs.category?.value ?? "",
                tags: (inputs.tags?.value || "").split(/[,，、\s]+/),
            });
            void this.requestDiff(entry, patch, form);
        });
        this.detailHost.appendChild(form);
    }

    private async requestDiff(entry: LexiconEntry, patch: LexiconMetaPatch, form: HTMLFormElement): Promise<void> {
        if (!this.deps.onPreviewMetaEdit) return;
        form.classList.add("is-busy");
        try {
            const diff = await this.deps.onPreviewMetaEdit(entry, patch);
            this.pendingPatch = patch;
            this.diffToken = diff.token;
            this.diffRows = diff.rows;
            form.classList.remove("is-busy");
            this.renderDetail();
            this.detailHost.querySelector(".xlc-lexicon-diff")?.scrollIntoView({block: "nearest"});
        } catch (err) {
            form.classList.remove("is-busy");
            this.notify(toErrorMessage(err), "error");
        }
    }

    private renderDiff(entry: LexiconEntry, patch: LexiconMetaPatch): void {
        const box = el(this.doc, "div", "xlc-lexicon-diff");
        box.appendChild(el(this.doc, "div", "xlc-lexicon-diff-title", this.tr("lexiconDiffTitle", "确认改动")));
        const rows = this.diffRows.filter((row) => row.before !== row.after);
        if (rows.length === 0) {
            box.appendChild(el(this.doc, "p", "xlc-lexicon-edit-hint", this.tr("lexiconNoDiff", "没有需要写入的变化。")));
            const backOnly = el(this.doc, "button", "xlc-lexicon-btn", this.tr("lexiconBack", "返回"));
            backOnly.type = "button";
            backOnly.addEventListener("click", () => {
                this.pendingPatch = null;
                this.diffToken = "";
                this.diffRows = [];
                this.renderDetail();
            });
            box.appendChild(backOnly);
            this.detailHost.appendChild(box);
            return;
        }
        for (const row of rows) {
            const line = el(this.doc, "div", "xlc-lexicon-diff-row");
            line.appendChild(el(this.doc, "span", "xlc-lexicon-diff-field", row.field));
            line.appendChild(el(this.doc, "span", "xlc-lexicon-diff-before", row.before || "—"));
            line.appendChild(el(this.doc, "span", "xlc-lexicon-diff-arrow", "→"));
            line.appendChild(el(this.doc, "span", "xlc-lexicon-diff-after", row.after || "—"));
            box.appendChild(line);
        }
        box.appendChild(el(this.doc, "p", "xlc-lexicon-edit-hint", "确认后只改写元信息行；如果文档在此期间发生变化，写入会被中止。"));

        const actions = el(this.doc, "div", "xlc-lexicon-edit-actions");
        const apply = el(this.doc, "button", "xlc-lexicon-btn xlc-lexicon-btn--primary", this.tr("lexiconApply", "确认写回"));
        apply.type = "button";
        apply.addEventListener("click", () => void this.applyDiff(entry, patch, apply));
        const back = el(this.doc, "button", "xlc-lexicon-btn", this.tr("lexiconBack", "返回"));
        back.type = "button";
        back.addEventListener("click", () => {
            this.pendingPatch = null;
            this.diffToken = "";
            this.diffRows = [];
            this.renderDetail();
        });
        actions.append(apply, back);
        box.appendChild(actions);
        this.detailHost.appendChild(box);
    }

    private async applyDiff(entry: LexiconEntry, patch: LexiconMetaPatch, trigger: HTMLButtonElement): Promise<void> {
        if (!this.deps.onApplyMetaEdit || !this.diffToken) return;
        trigger.disabled = true;
        try {
            const result = await this.deps.onApplyMetaEdit(entry, patch, this.diffToken);
            if (!result.ok) {
                this.notify(result.message || this.tr("lexiconConfirmFailed", "写入未完成，请重试。"), "error");
                return;
            }
            this.notify(result.message || this.tr("lexiconUpdated", "已更新元信息"));
            this.editing = false;
            this.pendingPatch = null;
            this.diffToken = "";
            this.diffRows = [];
            this.refresh();
            this.deps.onRefresh?.();
        } catch (err) {
            this.notify(toErrorMessage(err), "error");
        } finally {
            trigger.disabled = false;
        }
    }
}
