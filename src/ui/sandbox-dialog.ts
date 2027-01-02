/**
 * T-P1-09 小驴常用 · 30 秒可逆体验沙盒弹窗（纯内存 5 模板）
 * 不写内容库、不写思源块、不写插件 storage；顶栏与弹窗均可一键清空零残留。
 */
import { Dialog } from "siyuan";
import { adaptSecondaryDialogForMobile, getDialogBody, mountPlatformDialogTitleWrap } from "./dialog-dom";
import { lvSurfaceStack } from "../libs/lv-notice-kit";
import {
    COMMON_SANDBOX_TITLE,
    fillCommonSandboxVariable,
    renderCommonSandboxTemplate,
    selectCommonSandboxTemplate,
    useCommonSandboxTemplate,
    type CommonSandboxState,
} from "../model/sandbox-mode";

export interface CommonSandboxDialogDeps {
    t: (key: string, ...args: string[]) => string;
    getState: () => CommonSandboxState;
    setState: (next: CommonSandboxState) => void;
    clearState: () => void;
    onStateChange?: () => void;
}

let activeSandboxDialog: Dialog | null = null;

export function isCommonSandboxDialogOpen(): boolean {
    return Boolean(activeSandboxDialog?.element?.isConnected);
}

export function closeCommonSandboxDialog(): void {
    activeSandboxDialog?.destroy?.();
    activeSandboxDialog = null;
}

export function openCommonSandboxDialog(deps: CommonSandboxDialogDeps): void {
    if (activeSandboxDialog?.element?.isConnected) {
        activeSandboxDialog.element.querySelector<HTMLElement>("[data-xlc-sandbox-template]")?.focus?.();
        return;
    }
    activeSandboxDialog = null;
    const t = deps.t;
    const title = t("sandboxTitle") || COMMON_SANDBOX_TITLE;
    const mobile = typeof window !== "undefined" && typeof window.innerWidth === "number" && window.innerWidth > 0 && window.innerWidth <= 640;
    const surfaceId = `xlc-sandbox-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let surfacePopped = false;
    const popSurface = (): void => {
        if (surfacePopped) return;
        surfacePopped = true;
        lvSurfaceStack.pop(surfaceId);
    };
    const dialog = new Dialog({
        title,
        content: "",
        width: mobile ? "100vw" : "min(860px, 94vw)",
        height: mobile ? "100dvh" : "min(640px, 90vh)",
        destroyCallback: () => {
            if (activeSandboxDialog === dialog) activeSandboxDialog = null;
            popSurface();
        },
    });
    activeSandboxDialog = dialog;
    lvSurfaceStack.push({
        id: surfaceId,
        type: "dialog",
        dismiss: () => {
            if (!dialog.element?.isConnected) {
                popSurface();
                return false;
            }
            dialog.destroy();
            popSurface();
            return "keep";
        },
    });
    mountPlatformDialogTitleWrap(dialog.element, title, t("sandboxBadge"), "iconXlcCommon");
    dialog.element.querySelector(".b3-dialog__container")?.classList.add("xlc-form-host", "xlc-sandbox-host");
    adaptSecondaryDialogForMobile(dialog, t("close"));
    const body = getDialogBody(dialog.element);
    if (!body) return;
    body.innerHTML = "";

    const root = document.createElement("div");
    root.className = "xlc-form xlc-sandbox";
    root.dataset.xlcSandboxRoot = "1";
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", title);

    const note = document.createElement("p");
    note.className = "xlc-form-hint";
    note.dataset.xlcSandboxNote = "1";
    note.style.cssText = "margin:0 0 10px;line-height:1.5;";
    note.textContent = t("sandboxNote");
    root.appendChild(note);

    const layout = document.createElement("div");
    layout.style.cssText = "display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;min-width:0;";
    root.appendChild(layout);

    const listCol = document.createElement("div");
    listCol.style.cssText = "flex:1 1 220px;min-width:0;display:grid;gap:8px;";
    listCol.setAttribute("role", "tablist");
    listCol.setAttribute("aria-label", t("sandboxTemplates"));
    layout.appendChild(listCol);

    const previewCol = document.createElement("div");
    previewCol.style.cssText = "flex:2 1 340px;min-width:0;display:grid;gap:10px;";
    layout.appendChild(previewCol);

    const templateButtons = new Map<string, HTMLButtonElement>();
    const state0 = deps.getState();
    for (const tpl of state0.templates) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.xlcSandboxTemplate = tpl.id;
        btn.setAttribute("role", "tab");
        btn.style.cssText = "display:block;width:100%;text-align:left;padding:10px 12px;border-radius:10px;border:1px solid var(--xlc-line, rgba(127,127,127,.28));background:transparent;color:inherit;cursor:pointer;font:inherit;line-height:1.45;";
        const head = document.createElement("strong");
        head.textContent = `${tpl.name} · ${tpl.category}`;
        head.style.cssText = "display:block;font-size:13px;";
        const desc = document.createElement("span");
        desc.textContent = tpl.summary;
        desc.style.cssText = "display:block;font-size:12px;opacity:.72;margin-top:2px;overflow-wrap:anywhere;";
        btn.append(head, desc);
        btn.addEventListener("click", () => {
            if (!deps.getState().active) return;
            update(selectCommonSandboxTemplate(deps.getState(), tpl.id));
        });
        templateButtons.set(tpl.id, btn);
        listCol.appendChild(btn);
    }

    const editor = document.createElement("div");
    editor.style.cssText = "display:grid;gap:8px;padding:12px;border-radius:12px;border:1px solid var(--xlc-line, rgba(127,127,127,.22));min-width:0;";
    previewCol.appendChild(editor);

    const editorTitle = document.createElement("strong");
    editorTitle.dataset.xlcSandboxSelected = "1";
    editorTitle.style.cssText = "font-size:14px;overflow-wrap:anywhere;";
    editor.appendChild(editorTitle);

    const varsBox = document.createElement("div");
    varsBox.dataset.xlcSandboxVars = "1";
    varsBox.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;";
    editor.appendChild(varsBox);
    const varInputs = new Map<string, HTMLInputElement>();

    const preview = document.createElement("pre");
    preview.dataset.xlcSandboxPreview = "1";
    preview.style.cssText = "margin:0;padding:10px 12px;border-radius:10px;border:1px solid var(--xlc-line, rgba(127,127,127,.22));background:var(--b3-theme-surface, rgba(127,127,127,.06));white-space:pre-wrap;word-break:break-word;font-family:inherit;font-size:13px;line-height:1.6;max-height:260px;overflow:auto;";
    preview.setAttribute("aria-live", "polite");
    editor.appendChild(preview);

    const useRow = document.createElement("div");
    useRow.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;";
    const useBtn = document.createElement("button");
    useBtn.type = "button";
    useBtn.className = "b3-button b3-button--outline";
    useBtn.dataset.xlcSandboxUse = "1";
    useBtn.textContent = t("sandboxUse");
    useRow.appendChild(useBtn);
    const status = document.createElement("span");
    status.dataset.xlcSandboxStatus = "1";
    status.setAttribute("role", "status");
    status.style.cssText = "font-size:12px;opacity:.8;overflow-wrap:anywhere;";
    useRow.appendChild(status);
    editor.appendChild(useRow);

    const footer = document.createElement("div");
    footer.className = "xlc-form-actions";
    footer.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:12px;";
    const progress = document.createElement("span");
    progress.dataset.xlcSandboxProgress = "1";
    progress.style.cssText = "font-size:12px;opacity:.75;";
    footer.appendChild(progress);
    const footerActions = document.createElement("div");
    footerActions.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "b3-button b3-button--cancel";
    clearBtn.dataset.xlcSandboxClear = "1";
    clearBtn.textContent = t("sandboxClear");
    clearBtn.addEventListener("click", () => deps.clearState());
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "b3-button";
    closeBtn.dataset.xlcSandboxClose = "1";
    closeBtn.textContent = t("close");
    closeBtn.addEventListener("click", () => dialog.destroy());
    footerActions.append(clearBtn, closeBtn);
    footer.appendChild(footerActions);
    root.appendChild(footer);
    body.appendChild(root);

    function rebuildVars(state: CommonSandboxState): void {
        const tpl = state.templates.find((item) => item.id === state.selectedId);
        varsBox.innerHTML = "";
        varInputs.clear();
        if (!tpl) return;
        for (const variable of tpl.variables) {
            const label = document.createElement("label");
            label.style.cssText = "display:grid;gap:3px;flex:1 1 140px;min-width:0;font-size:12px;opacity:.9;";
            const span = document.createElement("span");
            span.textContent = variable;
            const input = document.createElement("input");
            input.type = "text";
            input.className = "b3-text-field";
            input.dataset.xlcSandboxVar = variable;
            input.style.cssText = "min-height:32px;width:100%;box-sizing:border-box;";
            input.value = state.fills[tpl.id]?.[variable] ?? "";
            input.placeholder = variable;
            input.setAttribute("aria-label", variable);
            input.addEventListener("input", () => {
                const next = fillCommonSandboxVariable(deps.getState(), tpl.id, variable, input.value);
                deps.setState(next);
                deps.onStateChange?.();
                updatePreviewOnly(next);
            });
            label.append(span, input);
            varsBox.appendChild(label);
            varInputs.set(variable, input);
        }
    }

    function updatePreviewOnly(state: CommonSandboxState): void {
        const tpl = state.templates.find((item) => item.id === state.selectedId);
        if (!tpl) return;
        preview.textContent = renderCommonSandboxTemplate(state, tpl.id);
    }

    function update(state: CommonSandboxState): void {
        deps.setState(state);
        deps.onStateChange?.();
        const prevSelected = editorTitle.dataset.xlcSelectedId ?? "";
        for (const [id, btn] of templateButtons) {
            const active = id === state.selectedId;
            btn.dataset.active = active ? "true" : "false";
            btn.setAttribute("aria-selected", active ? "true" : "false");
            btn.style.borderColor = active ? "var(--xlc-accent, currentColor)" : "var(--xlc-line, rgba(127,127,127,.28))";
            btn.style.background = active ? "var(--xlc-accent-soft, transparent)" : "transparent";
        }
        const tpl = state.templates.find((item) => item.id === state.selectedId);
        if (!tpl) return;
        editorTitle.dataset.xlcSelectedId = tpl.id;
        editorTitle.textContent = `${tpl.name} · ${tpl.category}`;
        if (prevSelected !== tpl.id) rebuildVars(state);
        updatePreviewOnly(state);
        const filled = tpl.variables.filter((v) => (state.fills[tpl.id]?.[v] ?? "") !== "").length;
        status.textContent = state.lastUsedId === tpl.id
            ? t("sandboxUsed").replace("${name}", tpl.name)
            : `${t("sandboxFilled")} ${filled}/${tpl.variables.length}`;
        progress.textContent = `${t("sandboxProgress")} ${state.usedIds.length}/${state.templates.length}`;
    }

    useBtn.addEventListener("click", () => {
        const state = deps.getState();
        if (!state.active || !state.selectedId) return;
        update(useCommonSandboxTemplate(state, state.selectedId));
    });

    update(state0);
}
