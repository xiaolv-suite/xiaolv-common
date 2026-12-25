// Category-tree tools (filter / expand-all / collapse-all) mounted lazily so the main bundle stays within budget.
export interface CategoryTreeToolsLabels {
    filterPlaceholder: string;
    filterAria: string;
    expandAll: string;
    collapseAll: string;
}

export interface CategoryTreeToolsOptions {
    value: string;
    labels: CategoryTreeToolsLabels;
    onFilter: (value: string) => void;
    onExpandAll: () => void;
    onCollapseAll: () => void;
}

export function mountCategoryTreeTools(host: HTMLElement, options: CategoryTreeToolsOptions): void {
    if (!host) return;
    host.replaceChildren();
    const doc = host.ownerDocument;
    const coarse = typeof doc.defaultView?.matchMedia === "function"
        && doc.defaultView.matchMedia("(pointer: coarse)").matches;
    host.style.cssText = "flex:0 0 auto;padding:6px 8px 0";
    const wrap = doc.createElement("div");
    wrap.className = "xlc-cat-tools";
    wrap.style.cssText = "display:flex;flex-direction:column;gap:4px";
    const input = doc.createElement("input");
    input.type = "search";
    input.className = "xlc-cat-filter";
    input.value = options.value || "";
    input.placeholder = options.labels.filterPlaceholder;
    input.setAttribute("aria-label", options.labels.filterAria);
    input.dataset.xlcControl = "category-tree.filter";
    input.style.cssText = `width:100%;min-width:0;height:${coarse ? 44 : 28}px;padding:2px 8px;border:1px solid var(--b3-border-color);border-radius:var(--xlc-radius-sm,6px);background-color:var(--b3-theme-background);color:var(--b3-theme-on-background);font-size:${coarse ? 14 : 12}px;outline:none;box-sizing:border-box`;
    input.addEventListener("input", () => options.onFilter(input.value));
    input.addEventListener("keydown", (event) => event.stopPropagation());
    const actions = doc.createElement("div");
    actions.className = "xlc-cat-tools-actions";
    actions.style.cssText = "display:flex;gap:4px";
    const makeBtn = (label: string, control: string, handler: () => void): HTMLButtonElement => {
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.textContent = label;
        btn.dataset.xlcControl = control;
        btn.style.cssText = `flex:1;min-width:0;height:${coarse ? 44 : 24}px;padding:0 4px;border:1px solid var(--b3-border-color);border-radius:var(--xlc-radius-sm,6px);background:var(--xlc-surface,var(--b3-theme-surface));color:var(--b3-theme-on-surface);font-size:${coarse ? 12 : 11}px;cursor:pointer`;
        btn.addEventListener("click", (event) => {
            event.stopPropagation();
            handler();
        });
        return btn;
    };
    actions.append(
        makeBtn(options.labels.expandAll, "category-tree.expand-all", options.onExpandAll),
        makeBtn(options.labels.collapseAll, "category-tree.collapse-all", options.onCollapseAll),
    );
    wrap.append(input, actions);
    host.appendChild(wrap);
}
