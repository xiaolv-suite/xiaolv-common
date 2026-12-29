// T-W3-09：dialog.ts 六域拆解（category-tree 域）。函数以 this: any 绑定 CommonSearchDialog 实例，保持行为与原方法一致。
import type {DialogRuntime} from "./runtime";
import { Menu } from "siyuan";
import { openConfirmDialog, openTextPromptDialog } from "../dialog-dom";
import { buildHierarchyTree, HierarchyNode } from "../../model/hierarchy";
import { saveLocalUiLayoutPrefs } from "../../model/local-ui-prefs";
import {loadCategoryTreeTools} from "./shared";

export function buildCategoryTreePanel(this: DialogRuntime): HTMLElement {
        const treeNav = document.createElement("nav");
        treeNav.className = "xlc-cat-tree";
        treeNav.setAttribute("aria-label", "常用语话术分组");
        treeNav.dataset.xlcControl = "panel.category-tree";
        this.categoryTreeEl = treeNav;

        const head = document.createElement("div");
        head.className = "xlc-cat-tree-head";

        const titleBox = document.createElement("div");
        titleBox.className = "xlc-cat-head-title";
        const icon = document.createElement("span");
        icon.className = "xlc-cat-head-icon";
        icon.textContent = "📁";
        const text = document.createElement("strong");
        text.textContent = this.dualT("dualPanel.groupTitle", "话术分组");
        titleBox.append(icon, text);

        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "b3-button b3-button--text xlc-cat-add-btn";
        addBtn.textContent = this.dualT("dualPanel.addGroup", "+ 新建");
        addBtn.title = this.dualT("dualPanel.addGroupTip", "新建常用语分类（支持层级如 售后/退款）");
        addBtn.setAttribute("aria-label", this.dualT("dualPanel.addGroupTitle", "新建常用语分类"));
        addBtn.addEventListener("click", () => {
            openTextPromptDialog({
                title: this.dualT("dualPanel.addGroupTitle", "新建常用语分类"),
                label: this.dualT("dualPanel.groupNameLabel", "分类名称（支持层级路径，例如：售前咨询 或 售后/退款）"),
                placeholder: this.dualT("dualPanel.groupNamePlaceholder", "例如：售前咨询"),
                confirmText: this.dualT("dualPanel.createAndEnter", "创建并进入"),
                cancelText: this.dualT("dualPanel.cancel", "取消"),
                onConfirm: (catName) => {
                    const cleanName = catName.trim();
                    if (!cleanName) return false;
                    this.featuredViewActive = false;
                    this.uncategorizedViewActive = false;
                    this.activeCategoryPath = cleanName;
                    if (!this.cachedCategories.includes(cleanName)) {
                        this.cachedCategories.push(cleanName);
                    }
                    this.deps.setFilters({ ...this.deps.getFilters(), category: cleanName });
                    const categorySelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-category-select");
                    if (categorySelect) categorySelect.value = cleanName;
                    this.renderCategoryTree(this.cachedCategories);
                    this.deps.notify?.("info", this.dualT("dualPanel.createdSwitched", "已创建并切换到分类「{cleanName}」，点击右上角【+ 常用语】即可添加条目", {cleanName}));
                    void this.refresh();
                    return true;
                },
            });
        });

        head.append(titleBox, addBtn);
        treeNav.appendChild(head);

        const toolsHost = document.createElement("div");
        toolsHost.className = "xlc-cat-tools-host";
        toolsHost.style.display = "none";
        this.categoryTreeControlsHostEl = toolsHost;
        treeNav.appendChild(toolsHost);

        const body = document.createElement("div");
        body.className = "xlc-cat-tree-body";
        body.setAttribute("role", "tree");
        this.categoryTreeBodyEl = body;
        treeNav.appendChild(body);

        this.renderCategoryTree();
        return treeNav;
    }

export function renderCategoryTree(this: DialogRuntime, categories?: string[]): void {
        if (!this.categoryTreeBodyEl) return;
        const body = this.categoryTreeBodyEl;
        body.replaceChildren();

        const cats = categories || this.cachedCategories || [];
        this.syncCategoryTreeTools(cats.length >= 8);
        const filters = this.deps.getFilters();
        const filterText = this.categoryTreeFilter.trim().toLowerCase();
        const isFiltering = filterText.length > 0;
        const fullEntries = this.safeGetAllEntries()
            ?? (this.cachedLibraryEntries.length > 0 ? this.cachedLibraryEntries : this.results);
        const countsMap = new Map<string, number>();
        for (const r of fullEntries) {
            const cat = r.category;
            if (cat) countsMap.set(cat, (countsMap.get(cat) || 0) + 1);
        }
        const ratioMode = Boolean(this.lastQueryText.trim() || filters.type || filters.tag);
        const matchedCountFor = (path: string): number => {
            let matched = 0;
            for (const r of this.results) {
                const cat = r.category || "";
                if (cat === path || cat.startsWith(path + "/")) matched++;
            }
            return matched;
        };
        const filterNodes = (nodes: HierarchyNode[]): HierarchyNode[] => {
            if (!isFiltering) return nodes;
            const out: HierarchyNode[] = [];
            for (const node of nodes) {
                const selfMatch = node.path.toLowerCase().includes(filterText) || node.name.toLowerCase().includes(filterText);
                if (selfMatch) {
                    out.push(node);
                    continue;
                }
                const kids = filterNodes(node.children);
                if (kids.length > 0) out.push({...node, children: kids});
            }
            return out;
        };

        // 1. 系统置顶视图项：全部、收藏、最近、精选、未分类
        const systemGroup = document.createElement("div");
        systemGroup.className = "xlc-cat-system-group";

        const makeSystemItem = (id: string, iconStr: string, label: string, isMatch: () => boolean, onClick: () => void) => {
            const item = document.createElement("div");
            item.className = "xlc-cat-node xlc-cat-node--system" + (isMatch() ? " xlc-cat-node--active" : "");
            item.setAttribute("role", "treeitem");
            item.setAttribute("aria-selected", String(isMatch()));
            item.dataset.xlcCatId = id;

            const iconSpan = document.createElement("span");
            iconSpan.className = "xlc-cat-node-icon";
            iconSpan.textContent = iconStr;

            const nameSpan = document.createElement("span");
            nameSpan.className = "xlc-cat-node-name";
            nameSpan.textContent = label;

            item.append(iconSpan, nameSpan);
            item.addEventListener("click", () => {
                onClick();
                this.syncCategoryTreeActive();
            });
            return item;
        };

        const allItem = makeSystemItem(
            "__all__",
            "🗂️",
            this.dualT("dualPanel.allSnippets", "全部常用"),
            () => !this.activeCategoryPath && this.currentScope === "all" && !this.featuredViewActive && !this.uncategorizedViewActive,
            () => {
                this.featuredViewActive = false;
                this.uncategorizedViewActive = false;
                this.activeCategoryPath = "";
                this.currentScope = "all";
                this.deps.setFilters({ ...this.deps.getFilters(), category: "" });
                const categorySelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-category-select");
                if (categorySelect) categorySelect.value = "";
                void this.refresh();
            }
        );

        const favItem = makeSystemItem(
            "__favorites__",
            "⭐",
            this.dualT("dualPanel.favoriteSnippets", "常用收藏"),
            () => this.currentScope === "favorites",
            () => {
                this.featuredViewActive = false;
                this.uncategorizedViewActive = false;
                this.activeCategoryPath = "";
                this.currentScope = "favorites";
                this.syncScopeChips();
                void this.refresh();
            }
        );

        const recentItem = makeSystemItem(
            "__recent__",
            "🕒",
            this.dualT("dualPanel.recentFrequent", "最近高频"),
            () => this.currentScope === "recent",
            () => {
                this.featuredViewActive = false;
                this.uncategorizedViewActive = false;
                this.activeCategoryPath = "";
                this.currentScope = "recent";
                this.syncScopeChips();
                void this.refresh();
            }
        );

        const featuredItem = makeSystemItem(
            "__featured__",
            "✨",
            this.dualT("dualPanel.featuredDemo", "精选示范"),
            () => this.featuredViewActive && this.currentScope === "all",
            () => {
                this.featuredViewActive = true;
                this.uncategorizedViewActive = false;
                this.activeCategoryPath = "";
                this.currentScope = "all";
                this.deps.setFilters({ ...this.deps.getFilters(), category: "" });
                const categorySelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-category-select");
                if (categorySelect) categorySelect.value = "";
                void this.refresh();
            }
        );

        const uncategorizedItem = makeSystemItem(
            "__uncategorized__",
            "📥",
            this.deps.t("categoryTreeUncategorized"),
            () => this.uncategorizedViewActive && this.currentScope === "all" && !this.activeCategoryPath && !this.featuredViewActive,
            () => {
                this.featuredViewActive = false;
                this.activeCategoryPath = "";
                this.currentScope = "all";
                this.uncategorizedViewActive = true;
                this.deps.setFilters({ ...this.deps.getFilters(), category: "" });
                const categorySelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-category-select");
                if (categorySelect) categorySelect.value = "";
                void this.refresh();
            }
        );

        systemGroup.append(allItem, favItem, recentItem, featuredItem, uncategorizedItem);
        body.appendChild(systemGroup);

        const divider = document.createElement("div");
        divider.className = "xlc-cat-divider";
        body.appendChild(divider);

        // 2. 业务分类层级树（全库真计数；筛选/搜索态显示 匹配/总数）
        if (cats.length > 0) {
            const treeNodes = filterNodes(buildHierarchyTree(cats, countsMap));

            const renderHierarchyNode = (node: HierarchyNode) => {
                const nodeEl = document.createElement("div");
                const isSelected = this.activeCategoryPath === node.path && this.currentScope === "all" && !this.uncategorizedViewActive;
                const isCollapsed = !isFiltering && this.collapsedTreeNodes.has(node.path);
                nodeEl.className = "xlc-cat-node" + (isSelected ? " xlc-cat-node--active" : "");
                nodeEl.setAttribute("role", "treeitem");
                nodeEl.setAttribute("aria-selected", String(isSelected));
                nodeEl.dataset.xlcCatPath = node.path;
                nodeEl.style.paddingLeft = `${node.depth * 14 + 10}px`;

                if (node.children && node.children.length > 0) {
                    const arrow = document.createElement("span");
                    arrow.className = "xlc-cat-arrow";
                    arrow.textContent = isCollapsed ? "▸" : "▾";
                    arrow.addEventListener("click", (e) => {
                        e.stopPropagation();
                        if (this.collapsedTreeNodes.has(node.path)) {
                            this.collapsedTreeNodes.delete(node.path);
                        } else {
                            this.collapsedTreeNodes.add(node.path);
                        }
                        this.persistCollapsedTreeNodes();
                        this.renderCategoryTree();
                    });
                    nodeEl.appendChild(arrow);
                } else {
                    const placeholder = document.createElement("span");
                    placeholder.className = "xlc-cat-arrow-placeholder";
                    nodeEl.appendChild(placeholder);
                }

                const folderIcon = document.createElement("span");
                folderIcon.className = "xlc-cat-node-icon";
                folderIcon.textContent = isCollapsed ? "📁" : "📂";

                const nameSpan = document.createElement("span");
                nameSpan.className = "xlc-cat-node-name";
                nameSpan.textContent = node.name;
                nameSpan.title = node.path;

                nodeEl.append(folderIcon, nameSpan);

                if (node.count > 0) {
                    const countBadge = document.createElement("span");
                    countBadge.className = "xlc-cat-node-count";
                    const matched = ratioMode ? matchedCountFor(node.path) : null;
                    countBadge.textContent = matched === null ? String(node.count) : `${matched}/${node.count}`;
                    if (matched !== null) countBadge.title = `${matched}/${node.count}`;
                    nodeEl.appendChild(countBadge);
                }

                nodeEl.addEventListener("click", () => {
                    this.featuredViewActive = false;
                    this.uncategorizedViewActive = false;
                    this.activeCategoryPath = node.path;
                    this.currentScope = "all";
                    this.deps.setFilters({ ...this.deps.getFilters(), category: node.path });
                    const categorySelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-category-select");
                    if (categorySelect) categorySelect.value = node.path;
                    this.syncCategoryTreeActive();
                    void this.refresh();
                });

                // 分组编辑入口（易歪歪惯例：悬停显影 ⋯ 菜单，支持重命名/删除分组）
                const editBtn = document.createElement("button");
                editBtn.type = "button";
                editBtn.className = "xlc-cat-edit-btn";
                editBtn.textContent = "⋯";
                editBtn.title = this.dualT("dualPanel.groupActions", "分组操作（重命名 / 删除，条目正文始终保留）");
                editBtn.setAttribute("aria-label", this.dualT("dualPanel.groupMenuAria", "分组「{path}」操作菜单", {path: node.path}));
                editBtn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    this.openCategoryNodeMenu(node, editBtn);
                });
                nodeEl.appendChild(editBtn);

                body.appendChild(nodeEl);

                if (!isCollapsed && node.children && node.children.length > 0) {
                    for (const child of node.children) {
                        renderHierarchyNode(child);
                    }
                }
            };

            for (const rootNode of treeNodes) {
                renderHierarchyNode(rootNode);
            }
        } else {
            const emptyHint = document.createElement("div");
            emptyHint.className = "xlc-cat-empty-hint";
            emptyHint.textContent = this.dualT("dualPanel.emptyGroups", "暂无自定义分组");
            body.appendChild(emptyHint);
        }
        this.renderGmRailGroups();
    }

export function syncCategoryTreeActive(this: DialogRuntime): void {
        if (!this.categoryTreeBodyEl) return;
        const allNodes = this.categoryTreeBodyEl.querySelectorAll<HTMLElement>(".xlc-cat-node");
        allNodes.forEach((el) => {
            let active = false;
            if (el.dataset.xlcCatId === "__all__") {
                active = !this.activeCategoryPath && this.currentScope === "all" && !this.featuredViewActive && !this.uncategorizedViewActive;
            } else if (el.dataset.xlcCatId === "__uncategorized__") {
                active = this.uncategorizedViewActive && this.currentScope === "all" && !this.activeCategoryPath && !this.featuredViewActive;
            } else if (el.dataset.xlcCatId === "__favorites__") {
                active = this.currentScope === "favorites";
            } else if (el.dataset.xlcCatId === "__recent__") {
                active = this.currentScope === "recent";
            } else if (el.dataset.xlcCatId === "__featured__") {
                active = this.featuredViewActive && this.currentScope === "all";
            } else if (el.dataset.xlcCatPath) {
                active = this.activeCategoryPath === el.dataset.xlcCatPath && this.currentScope === "all" && !this.featuredViewActive && !this.uncategorizedViewActive;
            }
            el.classList.toggle("xlc-cat-node--active", active);
            el.setAttribute("aria-selected", String(active));
        });
    }

export function openCategoryNodeMenu(this: DialogRuntime, node: HierarchyNode, anchorEl: HTMLElement): void {
        const menu = new Menu("xlc-cat-node-menu");
        menu.addItem({
            icon: "iconEdit",
            label: this.dualT("dualPanel.renameGroup", "✏️ 重命名分组"),
            click: () => void this.renameCategoryNode(node),
        });
        menu.addItem({
            icon: "iconTrash",
            label: this.dualT("dualPanel.deleteGroup", "🗑️ 删除分组（条目移入未分类）"),
            click: () => void this.deleteCategoryNode(node),
        });
        const rect = anchorEl.getBoundingClientRect();
        menu.open({
            x: rect.left,
            y: rect.bottom + 4,
            isLeft: true,
        });
    }

export async function renameCategoryNode(this: DialogRuntime, node: HierarchyNode): Promise<void> {
        if (!this.deps.getCategoryEntryIds || !this.deps.batchUpdateMetadata) {
            this.deps.notify?.("error", this.dualT("dualPanel.renameUnsupported", "当前版本暂不支持分组重命名（缺少批量元数据能力）"));
            return;
        }
        const affectedCount = await this.countCategoryEntries(node.path);
        openTextPromptDialog({
            title: this.dualT("dualPanel.renameGroupTitle", "重命名常用语分组"),
            label: this.dualT("dualPanel.renameGroupPrompt", "原分组「{path}」{affected}，请输入新分组路径（子层级将级联更新，例如 售后/退款）：", {path: node.path, affected: affectedCount > 0 ? `（含 ${affectedCount} 个条目）` : ""}),
            defaultValue: node.path,
            placeholder: node.path,
            maxLength: 64,
            confirmText: this.dualT("dualPanel.confirmRename", "确认重命名"),
            cancelText: this.dualT("dualPanel.cancel", "取消"),
            onConfirm: (value) => {
                const nextPath = value.trim().replace(/^\/+|\/+$/g, "");
                if (!nextPath || nextPath === node.path) return;
                if (nextPath.startsWith(node.path + "/")) {
                    this.deps.notify?.("error", this.dualT("dualPanel.renameIntoChildError", "不能将分组重命名到其自身的子层级下"));
                    return;
                }
                if (this.cachedCategories.includes(nextPath)) {
                    this.deps.notify?.("error", this.dualT("dualPanel.groupExistsError", "分组「{path}」已存在，请换一个名称（如需合并请手动移动条目）", {path: nextPath}));
                    return;
                }
                void (async () => {
                    const ids = await this.deps.getCategoryEntryIds!(node.path);
                    const receipt = await this.deps.batchUpdateMetadata!(ids, {renameCategoryPrefix: {from: node.path, to: nextPath}});
                    if (receipt.failed > 0) {
                        this.deps.notify?.("error", this.dualT("dualPanel.renamePartialFail", "重命名完成但部分条目失败：成功 {ok} 项，失败 {fail} 项", {ok: receipt.updated, fail: receipt.failed}));
                    } else {
                        this.deps.notify?.("info", this.dualT("dualPanel.renameSuccess", "✓ 分组已重命名为「{path}」{updated}", {path: nextPath, updated: receipt.updated > 0 ? `，${receipt.updated} 个条目同步更新` : ""}));
                    }
                    // 本地缓存同步重写（含子层级前缀），保持树即时反映新路径
                    const remap = (cat: string) => cat === node.path || cat.startsWith(node.path + "/")
                        ? nextPath + cat.slice(node.path.length)
                        : cat;
                    this.cachedCategories = Array.from(new Set(this.cachedCategories.map(remap)));
                    if (this.activeCategoryPath === node.path || this.activeCategoryPath.startsWith(node.path + "/")) {
                        this.activeCategoryPath = remap(this.activeCategoryPath);
                        this.deps.setFilters({ ...this.deps.getFilters(), category: this.activeCategoryPath });
                        const categorySelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-category-select");
                        if (categorySelect) categorySelect.value = this.activeCategoryPath;
                    }
                    this.renderCategoryTree(this.cachedCategories);
                    void this.refresh();
                })();
            },
        });
    }

export async function deleteCategoryNode(this: DialogRuntime, node: HierarchyNode): Promise<void> {
        if (!this.deps.getCategoryEntryIds || !this.deps.batchUpdateMetadata) {
            this.deps.notify?.("error", this.dualT("dualPanel.deleteUnsupported", "当前版本暂不支持分组删除（缺少批量元数据能力）"));
            return;
        }
        const affectedCount = await this.countCategoryEntries(node.path);
        const childHint = node.children && node.children.length > 0 ? "及其全部子分组" : "";
        openConfirmDialog({
            title: this.dualT("dualPanel.deleteGroupTitle", "删除常用语分组"),
            message: this.dualT("dualPanel.deleteGroupConfirm", "确定删除分组「{name}」？{childHint}下的 {n} 个条目将保留全部正文，仅移入「未分类」，之后可随时重新分组。", {name: node.name, childHint, n: affectedCount}),
            confirmText: this.deps.t("delete") || "删除",
            cancelText: this.deps.t("cancel") || "取消",
            danger: true,
            onConfirm: () => {
                void (async () => {
                    const ids = await this.deps.getCategoryEntryIds!(node.path);
                    const receipt = await this.deps.batchUpdateMetadata!(ids, {setCategory: ""});
                    if (receipt.failed > 0) {
                        this.deps.notify?.("error", this.dualT("dualPanel.deletePartialFail", "删除完成但部分条目失败：成功 {ok} 项，失败 {fail} 项", {ok: receipt.updated, fail: receipt.failed}));
                    } else {
                        this.deps.notify?.("info", this.dualT("dualPanel.deleteGroupSuccess", "✓ 分组「{name}」已删除，{n} 个条目已移入未分类（正文保留）", {name: node.name, n: receipt.updated}));
                    }
                    // 本地缓存移除该分组及其全部子层级
                    this.cachedCategories = this.cachedCategories.filter((c) => c !== node.path && !c.startsWith(node.path + "/"));
                    if (this.activeCategoryPath === node.path || this.activeCategoryPath.startsWith(node.path + "/")) {
                        this.activeCategoryPath = "";
                        this.deps.setFilters({ ...this.deps.getFilters(), category: "" });
                        const categorySelect = this.dialog?.element.querySelector<HTMLSelectElement>(".xlc-category-select");
                        if (categorySelect) categorySelect.value = "";
                    }
                    this.renderCategoryTree(this.cachedCategories);
                    void this.refresh();
                })();
            },
        });
    }

export function syncCategoryTreeTools(this: DialogRuntime, enabled: boolean): void {
        const host = this.categoryTreeControlsHostEl;
        if (!host) return;
        host.style.display = enabled ? "" : "none";
        if (!enabled) {
            this.categoryTreeFilter = "";
            const input = host.querySelector<HTMLInputElement>(".xlc-cat-filter");
            if (input) input.value = "";
            return;
        }
        if (this.categoryTreeControlsMounted) return;
        this.categoryTreeControlsMounted = true;
        void loadCategoryTreeTools().then((mod) => {
            const target = this.categoryTreeControlsHostEl;
            if (!target || this.isDestroying) return;
            mod.mountCategoryTreeTools(target, {
                value: this.categoryTreeFilter,
                labels: {
                    filterPlaceholder: this.deps.t("categoryTreeFilterPlaceholder"),
                    filterAria: this.deps.t("categoryTreeFilterAria"),
                    expandAll: this.deps.t("categoryTreeExpandAll"),
                    collapseAll: this.deps.t("categoryTreeCollapseAll"),
                },
                onFilter: (value) => {
                    this.categoryTreeFilter = value;
                    this.renderCategoryTree();
                },
                onExpandAll: () => {
                    this.collapsedTreeNodes.clear();
                    this.persistCollapsedTreeNodes();
                    this.renderCategoryTree();
                },
                onCollapseAll: () => {
                    this.collapseAllTreeNodes(this.cachedCategories);
                    this.persistCollapsedTreeNodes();
                    this.renderCategoryTree();
                },
            });
        }).catch(() => {
            this.categoryTreeControlsMounted = false;
        });
    }

export function collapseAllTreeNodes(this: DialogRuntime, categories: readonly string[]): void {
        const paths = new Set<string>();
        const walk = (nodes: HierarchyNode[]) => {
            for (const node of nodes) {
                if (node.children.length > 0) paths.add(node.path);
                walk(node.children);
            }
        };
        walk(buildHierarchyTree(categories));
        this.collapsedTreeNodes = paths;
    }

export async function countCategoryEntries(this: DialogRuntime, path: string): Promise<number> {
        if (!this.deps.getCategoryEntryIds) return 0;
        try {
            const ids = await this.deps.getCategoryEntryIds(path);
            return ids.length;
        } catch {
            return 0;
        }
    }

export function persistCollapsedTreeNodes(this: DialogRuntime): void {
        saveLocalUiLayoutPrefs({collapsedTreeNodes: Array.from(this.collapsedTreeNodes)});
    }
