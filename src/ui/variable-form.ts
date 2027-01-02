// 变量填充卡片（R67/F1，质感基准 docs/design/prototype.html 屏 4）：
// 含 {{xlc:ask:…}} 的条目在插入前弹出轻量表单——Enter 插入 / Tab 切字段 / Esc 取消。
// 填充值仅作用于本次插入（草稿不回写库）；同名重复变量只询问一次（listAskFields 已去重）。
// 安全：字段名/选项一律 textContent 注入，绝不 innerHTML。
import { isImeComposing } from "../libs/core/lv-ime";
import {Dialog} from "siyuan";
import {bindMobileKeyboardViewport, getDialogBody, isMobileDialogViewport, markSovereignDialog, openTextPromptDialog} from "./dialog-dom";
import {AskField, askFieldTag, expandAsks, LiteralVault, stripCursorToken} from "../model/variables";
import {ItemType} from "../model/item";
import {applyPlaceholders} from "../model/placeholders";
import {escapeHtml} from "../model/clipboard";
import {matchProfilePreset} from "../model/storage";
import {lvSurfaceStack, openNativeAssetPicker} from "../libs/lv-notice-kit";
import {createFocusTrap, type FocusTrapInstance} from "../libs/lv-focus-trap";

const TYPE_BADGES: Partial<Record<ItemType, string>> = {
    text: "TXT", markdown: "MD", url: "URL", code: "CODE",
    image: "IMG", asset: "FILE", blockref: "REF", structure: "BLK",
};

export interface VariableFillOptions {
    t: (key: string, ...args: string[]) => string;
    itemType: ItemType;
    title: string;
    fields: AskField[];
    /** 字段初值预填表（字段名 -> 预填值，由记忆表提供，ADR 0074） */
    defaults?: Record<string, string>;
    /** 全局常驻名片池 / 身份档案（CAND-016 / TODO-FEAT-015） */
    profilePresets?: Record<string, string>;
    /** 模板原始内容（用于交互式实时展开预览，G24 / ADR 0076） */
    templateText?: string;
    itemId?: string;
    /** 是否启用动态占位符（宏）求值，默认为 true */
    enablePlaceholders?: boolean;
    /** 文档上下文对象 */
    docContext?: {title: string; path: string; selection?: string} | null;
    /** 用户预存的参数预设方案字典（方案名 -> 字段值对） */
    presets?: Record<string, Record<string, string>>;
    onSavePreset?: (name: string, fills: Record<string, string>) => void;
    onDeletePreset?: (name: string) => void;
    /** 确认：收集到的填充值（键=字段名；空值字段已由展开层兜底为 __名称__） */
    onConfirm: (fills: Record<string, string>) => void;
    /** 复制：将展开结果直接写入剪贴板并关闭（便于跨窗口粘贴，G49） */
    onCopy?: (fills: Record<string, string>) => void;
    /** 取消/关闭回调（缺省仅销毁） */
    onCancel?: () => void;
}

/**
 * 纯函数：根据当前已收集填充值渲染实时展开预览文本（G24 / ADR 0076）
 * 自动剥离光标标记，纯文本防 XSS，支持超长安全截断与文档上下文感知
 */
export function renderLivePreviewText(
    templateText: string,
    fills: Record<string, string>,
    maxChars = 1000,
    now: Date = new Date(),
    enablePlaceholders = true,
    docContext?: {title: string; path: string; selection?: string} | null
): string {
    if (!templateText) return "";
    const vault = new LiteralVault(templateText);
    let expanded = expandAsks(templateText, fills, (v) => vault.seal(v));
    expanded = stripCursorToken(expanded);
    expanded = applyPlaceholders(
        expanded,
        now,
        enablePlaceholders,
        docContext,
        (v) => vault.seal(v),
        (v) => vault.unseal(v),
    );
    expanded = vault.unseal(expanded);
    if (expanded.length > maxChars) {
        return expanded.slice(0, maxChars) + "…";
    }
    return expanded;
}

export function openVariableFillCard(options: VariableFillOptions): void {
    const t = options.t;
    let liveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let container: HTMLElement | null = null;

    // 移动端虚拟键盘避让（window.visualViewport 动态抬升与输入框平滑居中避让）
    const ensureInputVisible = (target: HTMLElement) => {
        setTimeout(() => {
            try {
                if (typeof target.scrollIntoView === "function") {
                    target.scrollIntoView({ block: "center", behavior: (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) ? "auto" : "smooth" });
                }
            } catch {
                try { (target as any).scrollIntoView?.(); } catch { /* ignore */ }
            }
        }, 150);
    };

    const isMobileModal = isMobileDialogViewport();
    const surfaceId = `xlc-varform-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let closed = false;
    let surfacePopped = false;
    let focusTrap: FocusTrapInstance | null = null;
    let viewportCleanup: (() => void) | null = null;
    const popSurface = (): void => {
        if (surfacePopped) return;
        surfacePopped = true;
        lvSurfaceStack.pop(surfaceId);
    };
    const dialog = new Dialog({
        title: t("varFormTitle"),
        content: "",
        width: isMobileModal ? "100vw" : "min(490px, 92vw)",
        height: "auto",
        // 所有关闭路径（Esc/scrim）统一走 onCancel：上层搜索弹窗焦点回归（R128）；
        // 按钮确认/取消已自行结算，不在此重复触发（R138 结算语义）
        destroyCallback: () => {
            closed = true;
            focusTrap?.release();
            focusTrap = null;
            popSurface();
            if (liveDebounceTimer) {
                clearTimeout(liveDebounceTimer);
                liveDebounceTimer = null;
            }
            viewportCleanup?.();
            viewportCleanup = null;
            if (typeof dialog.element?.style?.removeProperty === "function") {
                dialog.element.style.removeProperty("--lv-vv-h");
            }
            if (!settled) options.onCancel?.();
        },
    });
    lvSurfaceStack.push({
        id: surfaceId,
        type: "dialog",
        dismiss: () => {
            if (closed) {
                popSurface();
                return false;
            }
            doCancel();
            popSurface();
            return "keep";
        },
    });
    // 原型屏 4：紧凑卡形态，卡头（徽标+标题+Esc 取消）即标题，隐藏宿主标题栏
    markSovereignDialog(dialog.element);
    container = dialog.element.querySelector(".b3-dialog__container") as HTMLElement | null;
    if (container) {
        container.classList.add("xlc-varform-host");
        if (isMobileModal) container.classList.add("xlc-mobile-modal");
    }

    if (isMobileModal) {
        viewportCleanup = bindMobileKeyboardViewport(dialog.element, {
            container,
            onKeyboardOpen: () => {
                if (typeof document !== "undefined") {
                    const active = document.activeElement as HTMLElement | null;
                    if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT")) {
                        ensureInputVisible(active);
                    }
                }
            },
        });
    }

    const body = getDialogBody(dialog.element);
    if (!body) return;
    body.innerHTML = "";
    const root = document.createElement("div");
    root.className = "xlc-varform";

    let settled = false;
    const doCancel = (): void => {
        if (liveDebounceTimer) clearTimeout(liveDebounceTimer);
        if (settled) return;
        settled = true;
        dialog.destroy();
        options.onCancel?.();
    };

    // 头部：类型徽标 + 条目标题 + Esc 提示
    const head = document.createElement("div");
    head.className = "xlc-varform-head";
    head.setAttribute("role", "toolbar");
    head.setAttribute("aria-label", "变量卡标题栏");
    const badge = document.createElement("span");
    badge.className = "xlc-badge xlc-badge--markdown";
    badge.textContent = TYPE_BADGES[options.itemType] ?? "TXT";
    head.appendChild(badge);
    const title = document.createElement("span");
    title.className = "xlc-varform-title";
    title.textContent = options.title || t("unknownType");
    head.appendChild(title);
    const escHint = document.createElement("span");
    escHint.className = "xlc-kbd";
    escHint.textContent = "Esc " + t("cancel");
    head.appendChild(escHint);
    const headCloseBtn = document.createElement("button");
    headCloseBtn.type = "button";
    headCloseBtn.className = "xlc-varform-close xlc-dialog-close-btn";
    headCloseBtn.dataset.xlcControl = "variable.close";
    headCloseBtn.textContent = "✕";
    headCloseBtn.title = t("cancel") || "关闭";
    headCloseBtn.setAttribute("aria-label", t("cancel") || "关闭");
    headCloseBtn.addEventListener("click", doCancel);
    head.appendChild(headCloseBtn);
    root.appendChild(head);

    const sub = document.createElement("div");
    sub.className = "xlc-varform-sub";
    sub.textContent = t("varFormSub", String(options.fields.length));
    root.appendChild(sub);

    // 字段区：text→input / select→input+datalist（↑↓ 选择，保键盘一致） / date→input[type=date]
    // textarea→textarea（R160：Enter=换行，插入走按钮/Tab；其余 Enter=插入）
    // wrap 用 label 元素：点字段任意处聚焦输入框，读屏器可朗读字段名（R115）
    // 字段独立成滚动区（R162）：字段多/textarea 高时只滚字段，插入/取消按钮常驻可见
    const inputs: Array<HTMLInputElement | HTMLTextAreaElement> = [];
    const fieldsWrap = document.createElement("div");
    fieldsWrap.className = "xlc-varform-fields";
    fieldsWrap.tabIndex = 0;
    fieldsWrap.setAttribute("role", "region");
    fieldsWrap.setAttribute("aria-label", "变量输入表单");
    for (const [fieldIndex, field] of options.fields.entries()) {
        const wrap = document.createElement("label");
        wrap.className = "xlc-varform-field";
        const inputId = `xlc-var-input-${fieldIndex}`;
        wrap.htmlFor = inputId;
        const label = document.createElement("span");
        label.className = "xlc-varform-label";
        label.textContent = field.name;
        const tag = document.createElement("span");
        tag.className = "xlc-varform-tag";
        tag.textContent = askFieldTag(field);
        label.appendChild(tag);
        wrap.appendChild(label);
        const input = field.kind === "textarea"
            ? document.createElement("textarea")
            : document.createElement("input");
        input.id = inputId;
        input.setAttribute("aria-label", `${field.name} (${askFieldTag(field)})`);
        input.className = "b3-text-field";
        if (field.kind === "textarea") {
            (input as HTMLTextAreaElement).rows = 3;
            (input as HTMLTextAreaElement).setAttribute("spellcheck", "false");
        } else {
            input.setAttribute("enterkeyhint", "done");
        }
        if (field.kind === "date") (input as HTMLInputElement).type = "date";
        if (field.kind === "text" && (
            /(?:数量|金额|数目|次数|年龄|端口|序号|编号|价格|比例|count|num|amount|price|port|index|age|qty)/i.test(field.name) ||
            /^(?:\d+|\d+\.\d+)$/.test(field.defaultValue || "")
        )) {
            (input as HTMLInputElement).type = "number";
            input.setAttribute("inputmode", "numeric");
        }
        if (field.kind === "select") {
            // datalist id 按索引起：字段名安全化后可能碰撞（如「a,b」与「a：b」），错绑候选列表（R138）
            input.setAttribute("list", `xlc-varform-list-${fieldIndex}`);
            const datalist = document.createElement("datalist");
            datalist.id = `xlc-varform-list-${fieldIndex}`;
            for (const opt of field.options) {
                const option = document.createElement("option");
                option.value = opt;
                datalist.appendChild(option);
            }
            wrap.appendChild(datalist);
        }
        input.dataset.xlcVarField = field.name;
        // 初值预填逻辑（ADR 0074）：记忆值优先，次之全局名片池档案（CAND-016 / TODO-FEAT-015），最后回退至模板声明的 defaultValue
        const memoryValue = options.defaults ? options.defaults[field.name] : undefined;
        const profileValue = matchProfilePreset(field.name, options.profilePresets);
        const memoryPrefilled = Boolean(memoryValue && memoryValue.trim());
        if (memoryPrefilled) {
            input.value = memoryValue ?? "";
            input.dataset.varSource = "memory";
            wrap.dataset.varSource = "memory";
        } else if (profileValue !== undefined && profileValue.length > 0) {
            input.value = profileValue;
        } else if (field.defaultValue) {
            input.value = field.defaultValue;
        }

        // 变量记忆回填高亮徽章（G22 / T-P1-04）：复用既有徽章样式，不改 CSS 体积
        if (memoryPrefilled) {
            const memoryBadge = document.createElement("span");
            memoryBadge.className = "xlc-varform-profile-badge xlc-varform-memory-badge";
            memoryBadge.dataset.xlcControl = `varform.memory.${fieldIndex}`;
            memoryBadge.textContent = t("varFormMemoryBadge");
            memoryBadge.title = t("varFormMemoryBadgeHint");
            memoryBadge.setAttribute("aria-label", memoryBadge.title);
            label.appendChild(memoryBadge);
            input.addEventListener("input", () => {
                if (input.value !== memoryValue) {
                    input.removeAttribute("data-var-source");
                    wrap.removeAttribute("data-var-source");
                    memoryBadge.remove();
                }
            });
        }

        // 全局个人档案命中指示徽章（CAND-016 / TODO-FEAT-015）
        if ((!memoryValue || !memoryValue.trim()) && profileValue && profileValue.trim() && field.kind !== "toggle" && field.kind !== "multi") {
            const profileBadge = document.createElement("span");
            profileBadge.className = "xlc-varform-profile-badge";
            profileBadge.dataset.xlcControl = `varform.profile.${fieldIndex}`;
            profileBadge.title = `已从全局常用档案预填「${profileValue}」`;
            profileBadge.setAttribute("aria-label", `已从全局常用档案预填「${profileValue}」`);
            profileBadge.innerHTML = `<span class="xlc-profile-prefix" aria-hidden="true">👤 档案</span>`;
            label.appendChild(profileBadge);
        }

        // 变量最近输入值极速点填胶囊（CAND-002 / TODO-FEAT-002）
        if (memoryValue && memoryValue.trim() && field.kind !== "toggle" && field.kind !== "multi") {
            const recentChip = document.createElement("button");
            recentChip.type = "button";
            recentChip.className = "xlc-varform-recent-chip";
            recentChip.dataset.xlcControl = `varform.recent.${fieldIndex}`;
            recentChip.title = `点击填入上次使用值: ${memoryValue}`;
            if (typeof recentChip.setAttribute === "function") {
                recentChip.setAttribute("aria-label", `上次使用值: ${memoryValue}`);
            }
            const displayVal = memoryValue.length > 12 ? `${memoryValue.slice(0, 12)}…` : memoryValue;
            const safeRecentVal = escapeHtml(displayVal);
            recentChip.innerHTML = `<span class="xlc-recent-prefix" aria-hidden="true">⏱ 上次:</span> <span class="xlc-recent-val">${safeRecentVal}</span>`;
            recentChip.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                input.value = memoryValue ?? "";
                input.dispatchEvent(new Event("input", {bubbles: true}));
                input.dispatchEvent(new Event("change", {bubbles: true}));
                input.focus();
            });
            label.appendChild(recentChip);
        }

        // 资源/附件原生选取器胶囊（对齐 SiYuan 3.8.10+ openAssetPicker · Issue #21115）
        if (field.kind !== "toggle" && field.kind !== "multi" && (
            options.itemType === "image" || options.itemType === "asset" ||
            /(?:图片|附件|文件|资产|image|file|asset|photo|pic)/i.test(field.name)
        )) {
            const pickAssetBtn = document.createElement("button");
            pickAssetBtn.type = "button";
            pickAssetBtn.className = "xlc-varform-recent-chip";
            pickAssetBtn.dataset.xlcControl = `varform.asset.${fieldIndex}`;
            pickAssetBtn.title = "从思源资源库选取文件/附件路径 (SiYuan 3.8.10+)";
            pickAssetBtn.setAttribute("aria-label", pickAssetBtn.title);
            pickAssetBtn.innerHTML = `<span class="xlc-recent-prefix" aria-hidden="true">📁 选资源</span>`;
            pickAssetBtn.addEventListener("click", async (e) => {
                e.preventDefault();
                e.stopPropagation();
                const picked = await openNativeAssetPicker();
                if (picked && picked.path) {
                    input.value = picked.path;
                    input.dispatchEvent(new Event("input", {bubbles: true}));
                    input.dispatchEvent(new Event("change", {bubbles: true}));
                    input.focus();
                }
            });
            label.appendChild(pickAssetBtn);
        }
        wrap.appendChild(input);

        if (field.kind === "toggle") {
            input.style.display = "none";
            const toggleRow = document.createElement("div");
            toggleRow.className = "xlc-varform-toggle-row";
            const toggleSwitch = document.createElement("input");
            toggleSwitch.type = "checkbox";
            toggleSwitch.className = "b3-switch xlc-varform-toggle";
            const defaultVal = field.defaultValue || "是";
            const syncToggleUI = () => {
                const isOn = Boolean(input.value && input.value !== "否" && input.value !== "false" && input.value !== "0");
                toggleSwitch.checked = isOn;
                toggleHint.textContent = isOn ? `包含：${defaultVal}` : "关闭：不包含此内容";
            };
            const toggleHint = document.createElement("span");
            toggleHint.className = "xlc-form-hint";
            syncToggleUI();
            toggleSwitch.addEventListener("change", () => {
                input.value = toggleSwitch.checked ? defaultVal : "";
                toggleHint.textContent = toggleSwitch.checked ? `包含：${defaultVal}` : "关闭：不包含此内容";
                input.dispatchEvent(new Event("input", {bubbles: true}));
                input.dispatchEvent(new Event("change", {bubbles: true}));
            });
            input.addEventListener("change", () => {
                syncToggleUI();
            });
            toggleRow.append(toggleSwitch, toggleHint);
            wrap.appendChild(toggleRow);
        }

        if (field.kind === "multi") {
            input.style.display = "none";
            const multiWrap = document.createElement("div");
            multiWrap.className = "xlc-varform-multi-options";
            const parseMultiValue = (raw: string): string[] =>
                raw.split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
            const currentSelected = new Set(
                parseMultiValue(input.value ? input.value : (field.defaultValue || ""))
            );
            input.value = Array.from(currentSelected).join("、");

            const updateMultiVal = () => {
                input.value = Array.from(currentSelected).join("、");
                input.dispatchEvent(new Event("input", {bubbles: true}));
                input.dispatchEvent(new Event("change", {bubbles: true}));
            };

            const optionButtons: Array<{opt: string; btn: HTMLButtonElement}> = [];
            const syncMultiUI = () => {
                currentSelected.clear();
                for (const item of parseMultiValue(input.value)) {
                    currentSelected.add(item);
                }
                for (const {opt, btn} of optionButtons) {
                    const selected = currentSelected.has(opt);
                    btn.classList.toggle("xlc-multi-option-pill--selected", selected);
                    btn.setAttribute("aria-pressed", selected ? "true" : "false");
                }
            };

            for (const opt of field.options) {
                const optBtn = document.createElement("button");
                optBtn.type = "button";
                const isSelected = currentSelected.has(opt);
                optBtn.className = "xlc-multi-option-pill" + (isSelected ? " xlc-multi-option-pill--selected" : "");
                optBtn.textContent = opt;
                optBtn.title = `点击切换选中 "${opt}"`;
                optBtn.setAttribute("aria-label", optBtn.title);
                optBtn.setAttribute("aria-pressed", isSelected ? "true" : "false");
                optBtn.addEventListener("click", (e) => {
                    e.preventDefault();
                    if (currentSelected.has(opt)) {
                        currentSelected.delete(opt);
                        optBtn.classList.remove("xlc-multi-option-pill--selected");
                        optBtn.setAttribute("aria-pressed", "false");
                    } else {
                        currentSelected.add(opt);
                        optBtn.classList.add("xlc-multi-option-pill--selected");
                        optBtn.setAttribute("aria-pressed", "true");
                    }
                    updateMultiVal();
                });
                optionButtons.push({opt, btn: optBtn});
                multiWrap.appendChild(optBtn);
            }
            input.addEventListener("change", () => {
                syncMultiUI();
            });
            wrap.appendChild(multiWrap);
        }

        // 快捷候选项胶囊行（快速单点填充并联动实时预览，对标移动端与参考图交互 · G45）
        const candidateOptions = new Set<string>();
        if (field.kind !== "multi" && field.options && Array.isArray(field.options)) {
            for (const opt of field.options) {
                if (opt && opt.trim()) candidateOptions.add(opt.trim());
            }
        }
        if (field.defaultValue && field.defaultValue.trim()) {
            candidateOptions.add(field.defaultValue.trim());
        }
        if (candidateOptions.size > 0) {
            const pillsWrap = document.createElement("div");
            pillsWrap.className = "xlc-varform-quick-options";
            pillsWrap.setAttribute("role", "toolbar");
            pillsWrap.setAttribute("aria-label", "快捷候选项");
            pillsWrap.addEventListener("keydown", (e: any) => {
                if (isImeComposing(e)) return;
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                    const btns = Array.from(pillsWrap.querySelectorAll<HTMLButtonElement>("button.xlc-quick-option-pill"));
                    if (!btns.length) return;
                    const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
                    if (idx === -1) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const nextIdx = e.key === "ArrowRight" ? (idx + 1) % btns.length : (idx - 1 + btns.length) % btns.length;
                    btns[nextIdx]?.focus();
                    return;
                }
                if (e.key === "Home" || e.key === "End") {
                    const btns = Array.from(pillsWrap.querySelectorAll<HTMLButtonElement>("button.xlc-quick-option-pill"));
                    if (!btns.length) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.key === "Home") btns[0]?.focus();
                    else btns[btns.length - 1]?.focus();
                }
            });
            const syncPills = () => {
                pillsWrap.querySelectorAll<HTMLElement>(".xlc-quick-option-pill").forEach((pill) => {
                    const isPicked = pill.textContent === input.value;
                    pill.classList.toggle("xlc-quick-option-pill--selected", isPicked);
                    pill.setAttribute("aria-pressed", isPicked ? "true" : "false");
                });
            };
            for (const opt of Array.from(candidateOptions).slice(0, 8)) {
                const optBtn = document.createElement("button");
                optBtn.type = "button";
                const isPicked = input.value === opt;
                optBtn.className = "xlc-quick-option-pill" + (isPicked ? " xlc-quick-option-pill--selected" : "");
                optBtn.textContent = opt;
                optBtn.title = `点击填入 "${opt}"`;
                optBtn.setAttribute("aria-label", optBtn.title);
                optBtn.setAttribute("aria-pressed", isPicked ? "true" : "false");
                optBtn.addEventListener("click", (e) => {
                    e.preventDefault();
                    input.value = opt;
                    input.dispatchEvent(new Event("input", {bubbles: true}));
                    input.dispatchEvent(new Event("change", {bubbles: true}));
                    input.focus();
                });
                pillsWrap.appendChild(optBtn);
            }
            input.addEventListener("input", syncPills);
            input.addEventListener("change", syncPills);
            wrap.appendChild(pillsWrap);
        }

        input.addEventListener("focus", () => {
            if (isMobileModal) ensureInputVisible(input);
        });
        inputs.push(input);
        fieldsWrap.appendChild(wrap);
    }
    root.appendChild(fieldsWrap);

    const collect = (): Record<string, string> => {
        const fills: Record<string, string> = {};
        for (const input of inputs) {
            const name = input.dataset.xlcVarField ?? "";
            if (name) fills[name] = input.value;
        }
        return fills;
    };

    let previewBox: HTMLElement | null = null;

    if (options.templateText) {
        const previewWrap = document.createElement("div");
        previewWrap.className = "xlc-varform-preview-wrap";

        const previewHead = document.createElement("div");
        previewHead.className = "xlc-varform-preview-head";
        previewHead.textContent = "🔍 实时展开预览：";

        previewBox = document.createElement("div");
        previewBox.className = "xlc-varform-preview";
        previewBox.tabIndex = 0;
        previewBox.setAttribute("role", "region");
        previewBox.setAttribute("aria-label", "实时展开预览");

        previewWrap.append(previewHead, previewBox);
        root.appendChild(previewWrap);

        const updatePreview = () => {
            if (!previewBox || !options.templateText) return;
            const text = renderLivePreviewText(
                options.templateText,
                collect(),
                1000,
                new Date(),
                options.enablePlaceholders ?? true,
                options.docContext
            );
            previewBox.textContent = text;
        };

        const scheduleLiveUpdate = () => {
            if (liveDebounceTimer) clearTimeout(liveDebounceTimer);
            liveDebounceTimer = setTimeout(updatePreview, 30);
        };

        // 初始预览渲染
        updatePreview();

        for (const input of inputs) {
            input.addEventListener("input", scheduleLiveUpdate);
            input.addEventListener("change", scheduleLiveUpdate);
        }
    }

    // 预设方案管理栏（Presets / Form Profiles）
    const presetSchemes: Record<string, Record<string, string>> = {...(options.presets || {})};
    const presetWrap = document.createElement("div");
    presetWrap.className = "xlc-varform-preset-wrap";
    presetWrap.setAttribute("role", "toolbar");
    presetWrap.setAttribute("aria-label", "预设方案操作栏");
    presetWrap.addEventListener("keydown", (e: any) => {
        if (isImeComposing(e)) return;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            const btns = Array.from(presetWrap.querySelectorAll<HTMLElement>("select, button"));
            if (!btns.length) return;
            const idx = btns.indexOf(document.activeElement as HTMLElement);
            if (idx === -1) return;
            e.preventDefault();
            e.stopPropagation();
            const nextIdx = e.key === "ArrowRight" ? (idx + 1) % btns.length : (idx - 1 + btns.length) % btns.length;
            btns[nextIdx]?.focus();
            return;
        }
        if (e.key === "Home" || e.key === "End") {
            const btns = Array.from(presetWrap.querySelectorAll<HTMLElement>("select, button"));
            if (!btns.length) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Home") btns[0]?.focus();
            else btns[btns.length - 1]?.focus();
        }
    });
    presetWrap.style.display = "flex";
    presetWrap.style.alignItems = "center";
    presetWrap.style.gap = "8px";
    presetWrap.style.margin = "8px 0";
    presetWrap.style.fontSize = "12px";

    const presetLabel = document.createElement("span");
    presetLabel.className = "xlc-form-hint";
    presetLabel.textContent = "📋 预设方案：";
    presetWrap.appendChild(presetLabel);

    const presetSelect = document.createElement("select");
    presetSelect.className = "b3-select";
    presetSelect.style.flex = "1";
    presetSelect.style.fontSize = "12px";
    presetSelect.dataset.xlcControl = "variable.preset-select";
    presetSelect.setAttribute("aria-label", "预设方案选择");

    const defaultOpt = document.createElement("option");
    defaultOpt.value = "";
    defaultOpt.textContent = "-- 选择预设方案 --";
    presetSelect.appendChild(defaultOpt);

    const syncPresetOptions = () => {
        presetSelect.innerHTML = "";
        presetSelect.appendChild(defaultOpt);
        for (const name of Object.keys(presetSchemes)) {
            const opt = document.createElement("option");
            opt.value = name;
            opt.textContent = name;
            presetSelect.appendChild(opt);
        }
    };
    syncPresetOptions();

    presetSelect.addEventListener("change", () => {
        const selectedScheme = presetSelect.value;
        if (!selectedScheme || !presetSchemes[selectedScheme]) return;
        const schemeFills = presetSchemes[selectedScheme];
        for (const input of inputs) {
            const name = input.dataset.xlcVarField ?? "";
            if (name && schemeFills[name] !== undefined) {
                input.value = schemeFills[name]!;
                input.dispatchEvent(new Event("input", {bubbles: true}));
                input.dispatchEvent(new Event("change", {bubbles: true}));
            }
        }
    });
    presetSelect.addEventListener("focus", () => {
        if (isMobileModal) ensureInputVisible(presetSelect);
    });
    presetWrap.appendChild(presetSelect);

    const savePresetBtn = document.createElement("button");
    savePresetBtn.type = "button";
    savePresetBtn.className = "b3-button b3-button--text";
    savePresetBtn.style.fontSize = "12px";
    savePresetBtn.textContent = "💾 存为预设";
    savePresetBtn.setAttribute("aria-label", "存为预设方案");
    savePresetBtn.dataset.xlcControl = "variable.save-preset";
    savePresetBtn.addEventListener("click", () => {
        openTextPromptDialog({
            title: "存为预设方案",
            label: "请输入此套参数预设的名称（如：客户A专票）：",
            defaultValue: `方案 ${Object.keys(presetSchemes).length + 1}`,
            maxLength: 32,
            controlId: "variable.save-preset.input",
            onConfirm: (name) => {
                const cleanName = name.trim().slice(0, 32);
                if (!cleanName) return;
                const currentFills = collect();
                presetSchemes[cleanName] = currentFills;
                syncPresetOptions();
                presetSelect.value = cleanName;
                options.onSavePreset?.(cleanName, currentFills);
            },
        });
    });
    presetWrap.appendChild(savePresetBtn);

    const deletePresetBtn = document.createElement("button");
    deletePresetBtn.type = "button";
    deletePresetBtn.className = "b3-button b3-button--text";
    deletePresetBtn.style.fontSize = "12px";
    deletePresetBtn.textContent = "🗑";
    deletePresetBtn.title = "删除当前选中的预设方案";
    deletePresetBtn.setAttribute("aria-label", deletePresetBtn.title);
    deletePresetBtn.dataset.xlcControl = "variable.delete-preset";
    deletePresetBtn.addEventListener("click", () => {
        const selectedScheme = presetSelect.value;
        if (!selectedScheme || !presetSchemes[selectedScheme]) return;
        delete presetSchemes[selectedScheme];
        syncPresetOptions();
        presetSelect.value = "";
        options.onDeletePreset?.(selectedScheme);
    });
    presetWrap.appendChild(deletePresetBtn);

    root.appendChild(presetWrap);

    const foot = document.createElement("div");
    foot.className = "xlc-varform-foot";
    foot.setAttribute("role", "toolbar");
    foot.setAttribute("aria-label", "变量卡操作栏");
    foot.addEventListener("keydown", (e: any) => {
        if (isImeComposing(e)) return;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            const btns = Array.from(foot.querySelectorAll<HTMLButtonElement>("button:not([disabled]):not([style*='display: none'])"));
            if (!btns.length) return;
            const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
            if (idx === -1) return;
            e.preventDefault();
            e.stopPropagation();
            const nextIdx = e.key === "ArrowRight" ? (idx + 1) % btns.length : (idx - 1 + btns.length) % btns.length;
            btns[nextIdx]?.focus();
            return;
        }
        if (e.key === "Home" || e.key === "End") {
            const btns = Array.from(foot.querySelectorAll<HTMLButtonElement>("button:not([disabled]):not([style*='display: none'])"));
            if (!btns.length) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Home") btns[0]?.focus();
            else btns[btns.length - 1]?.focus();
        }
    });
    const kbdHint = document.createElement("span");
    kbdHint.className = "xlc-varform-hint";
    // 含 textarea 字段时 Enter 语义变化（R160）：提示行如实告知，不沿用「Enter 插入」
    kbdHint.textContent = options.fields.some((f) => f.kind === "textarea") ? t("varFormHintMultiline") : t("varFormHint");
    foot.appendChild(kbdHint);
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "b3-button";
    cancelBtn.dataset.xlcControl = "variable.cancel";
    cancelBtn.textContent = t("cancel");
    cancelBtn.setAttribute("aria-label", t("cancel"));
    foot.appendChild(cancelBtn);

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "b3-button xlc-btn-ghost";
    resetBtn.dataset.xlcControl = "variable.reset-defaults";
    resetBtn.textContent = "↺ " + (t("resetDefaults") || "恢复默认");
    resetBtn.title = "清空当前输入，恢复所有字段到模板初始默认值";
    resetBtn.setAttribute("aria-label", resetBtn.title);
    resetBtn.addEventListener("click", () => {
        for (const input of inputs) {
            const name = input.dataset.xlcVarField ?? "";
            const field = options.fields.find((f) => f.name === name);
            input.value = field?.defaultValue ?? "";
            input.dispatchEvent(new Event("input", {bubbles: true}));
            input.dispatchEvent(new Event("change", {bubbles: true}));
        }
    });
    foot.appendChild(resetBtn);

    if (options.onCopy) {
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "b3-button xlc-btn-ghost";
        copyBtn.dataset.xlcControl = "variable.copy";
        copyBtn.textContent = "⧉ " + (t("copy") || "复制");
        copyBtn.title = "将填入变量后的展开结果复制到剪贴板并关闭 (Alt+C)";
        copyBtn.setAttribute("aria-label", copyBtn.title);
        copyBtn.addEventListener("click", () => {
            if (liveDebounceTimer) clearTimeout(liveDebounceTimer);
            if (settled) return;
            settled = true;
            focusTrap?.release();
            focusTrap = null;
            dialog.destroy();
            options.onCopy?.(collect());
        });
        foot.appendChild(copyBtn);
    }

    const insertBtn = document.createElement("button");
    insertBtn.type = "button";
    insertBtn.className = "b3-button xlc-btn-primary";
    insertBtn.textContent = t("insert");
    insertBtn.setAttribute("aria-label", t("insert"));
    foot.appendChild(insertBtn);
    root.appendChild(foot);

    body.appendChild(root);

    // 结算语义（R138）：按钮确认/取消即「已结算」；未结算时的销毁（Esc/点遮罩）才视为取消。
    // 修复：此前确认路径也会先触发 onCancel、点取消会触发两次（destroyCallback + 显式调用）。
    const confirm = (): void => {
        if (liveDebounceTimer) clearTimeout(liveDebounceTimer);
        if (settled) return;
        settled = true;
        focusTrap?.release();
        focusTrap = null;
        dialog.destroy();
        options.onConfirm(collect());
    };
    insertBtn.addEventListener("click", confirm);
    cancelBtn.addEventListener("click", doCancel);
    dialog.element.addEventListener?.("keydown", (ev: KeyboardEvent) => {
        if (isImeComposing(ev)) {
            ev.stopPropagation();
        }
    });
    // Enter=插入（焦点在输入框时）；焦点在按钮上时由原生激活该按钮（取消=取消）
    root.addEventListener("keydown", (ev) => {
        // IME 组合态（中文组词候选未上屏）：Enter/Esc 属输入法内部操作，不得触发插入或关闭
        if (isImeComposing(ev)) {
            ev.stopPropagation();
            return;
        }
        if (ev.key === "Escape") {
            ev.preventDefault();
            ev.stopPropagation();
            if (liveDebounceTimer) {
                clearTimeout(liveDebounceTimer);
                liveDebounceTimer = null;
            }
            if (settled) return;
            settled = true;
            focusTrap?.release();
            focusTrap = null;
            dialog.destroy();
            options.onCancel?.();
            return;
        }
        // Ctrl+Enter / Cmd+Enter: 在任何输入控件/多行文本中直接快速确认提交 (G46)
        if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) {
            if (ev.repeat) return;
            ev.preventDefault();
            confirm();
            return;
        }
        // Alt+C / Ctrl+Shift+C: 快捷复制展开结果并关闭 (G49)
        if ((ev.altKey && (ev.key === "c" || ev.key === "C")) || (ev.ctrlKey && ev.shiftKey && (ev.key === "C" || ev.key === "c"))) {
            if (options.onCopy) {
                if (ev.repeat) return;
                ev.preventDefault();
                if (liveDebounceTimer) {
                    clearTimeout(liveDebounceTimer);
                    liveDebounceTimer = null;
                }
                if (settled) return;
                settled = true;
                focusTrap?.release();
                focusTrap = null;
                dialog.destroy();
                options.onCopy(collect());
                return;
            }
        }
        if (ev.key === "Enter" && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
            if (ev.repeat) return;
            if ((ev.target as HTMLElement).tagName === "BUTTON") return;
            // textarea 字段（R160）：Enter=换行，插入只走按钮或 Tab 到按钮后回车
            if ((ev.target as HTMLElement).tagName === "TEXTAREA") return;
            const el = ev.target as HTMLInputElement;
            if (el instanceof HTMLInputElement && el.list) {
                // datalist 高亮项：先让浏览器提交选中值，下一拍再收集（否则采到旧值，R138）
                setTimeout(() => confirm(), 0);
                return;
            }
            ev.preventDefault();
            confirm();
            return;
        }
    });
    const mobileInitialFocus = isMobileModal ? (headCloseBtn ?? cancelBtn) : null;
    focusTrap = createFocusTrap(dialog.element, {
        initialFocus: isMobileModal ? mobileInitialFocus : (inputs[0] ?? root),
        restoreFocus: true,
        fallbackToContainer: true,
    });
    focusTrap.activate();
    if (!isMobileModal) inputs[0]?.focus();
}

/** 变量快捷插入条（F1 创作侧，原型屏 3）：点选在目标 textarea 光标处插入变量语法。捕获与编辑弹窗共用。 */
export function buildVariableBar(t: (key: string, ...args: string[]) => string, getTarget: () => HTMLTextAreaElement): HTMLElement {
    const bar = document.createElement("div");
    bar.className = "xlc-varbar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", t("insertVariable"));
    bar.addEventListener("keydown", (e) => {
        if (isImeComposing(e)) return;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            const btns = Array.from(bar.querySelectorAll<HTMLButtonElement>("button")).filter((b) => !b.hidden && !b.closest("[hidden]"));
            if (!btns.length) return;
            const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
            if (idx === -1) return;
            e.preventDefault();
            e.stopPropagation();
            const nextIdx = e.key === "ArrowRight" ? (idx + 1) % btns.length : (idx - 1 + btns.length) % btns.length;
            btns[nextIdx]?.focus();
            return;
        }
        if (e.key === "Home" || e.key === "End") {
            const btns = Array.from(bar.querySelectorAll<HTMLButtonElement>("button")).filter((b) => !b.hidden && !b.closest("[hidden]"));
            if (!btns.length) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Home") btns[0]?.focus();
            else btns[btns.length - 1]?.focus();
        }
    });
    const cap = document.createElement("span");
    cap.className = "xlc-varbar-cap";
    cap.textContent = t("insertVariable");
    bar.appendChild(cap);
    const snippets = [
        {id: "ask", text: "{{xlc:ask:字段}}"},
        {id: "ask.options", text: "{{xlc:ask:字段|选项A,选项B}}"},
        {id: "ask.textarea", text: "{{xlc:ask:字段|textarea}}"},
        {id: "ask.multi", text: "{{xlc:ask:字段|选项A,选项B,选项C|multi}}"},
        {id: "ask.toggle", text: "{{xlc:ask:字段=默认内容|toggle}}"},
        {id: "case.camel", text: "{{xlc:case:camel|字段}}"},
        {id: "case.snake", text: "{{xlc:case:snake|字段}}"},
        {id: "selection", text: "{{xlc:selection}}"},
        {id: "snippet", text: "{{xlc:snippet:标题}}"},
        {id: "cursor", text: "{{xlc:cursor}}"},
        {id: "date", text: "{{xlc:date}}"},
        {id: "year", text: "{{xlc:year}}"},
        {id: "quarter", text: "{{xlc:quarter}}"},
        {id: "date.tomorrow", text: "{{xlc:date|明天}}"},
        {id: "date.nextweek", text: "{{xlc:date|下周一}}"},
        {id: "date.offset", text: "{{xlc:date|+3d}}"},
        {id: "week", text: "{{xlc:week}}"},
        {id: "timestamp", text: "{{xlc:timestamp}}"},
        {id: "calc", text: "{{xlc:calc|100*1.13}}"},
        {id: "count", text: "{{xlc:count:chars|文本}}"},
        {id: "hash", text: "{{xlc:hash|文本}}"},
        {id: "number", text: "{{xlc:number:lines|文本}}"},
        {id: "truncate", text: "{{xlc:truncate|30|文本}}"},
        {id: "mask", text: "{{xlc:mask|phone|手机号}}"},
        {id: "currency", text: "{{xlc:currency|1234.56}}"},
        {id: "filesize", text: "{{xlc:filesize|1048576}}"},
        {id: "reverse", text: "{{xlc:reverse|文本}}"},
        {id: "cron", text: "{{xlc:cron|0 30 9 * * 1-5}}"},
        {id: "timeago", text: "{{xlc:timeago|1761624000}}"},
        {id: "summary", text: "{{xlc:summary|100|文本}}"},
        {id: "lunar", text: "{{xlc:lunar:year}}"},
        {id: "choose", text: "{{xlc:choose|VIP:70,普通:30}}"},
        {id: "words.en", text: "{{xlc:words:en|42}}"},
        {id: "color.rgb", text: "{{xlc:color:rgb|#336699}}"},
        {id: "stats", text: "{{xlc:stats|10,20,30,40,50}}"},
        {id: "radix.hex", text: "{{xlc:radix:hex|255}}"},
        {id: "radix.bin", text: "{{xlc:radix:bin|42}}"},
        {id: "kv", text: "{{xlc:kv:key|key=value}}"},
        {id: "match", text: "{{xlc:match|(\\d+)|[$1]|123}}"},
        {id: "valid.email", text: "{{xlc:valid:email|test@example.com}}"},
        {id: "valid.phone", text: "{{xlc:valid:phone|13800000000}}"},
        {id: "path.name", text: "{{xlc:path:filename}}"},
        {id: "path.ext", text: "{{xlc:path:ext}}"},
        {id: "nanoid", text: "{{xlc:nanoid|12}}"},
        {id: "template", text: "{{xlc:template|你好 {name}|name=张三}}"},
        {id: "obfuscate", text: "{{xlc:obfuscate|rot13|Hello}}"},
        {id: "scramble", text: "{{xlc:scramble|words|one two three}}"},
        {id: "thousands", text: "{{xlc:thousands|1234567.89}}"},
        {id: "checksum", text: "{{xlc:checksum|hello}}"},
        {id: "pad", text: "{{xlc:pad|10|hello}}"},
        {id: "seq", text: "{{xlc:seq|1|10}}"},
        {id: "fingerprint", text: "{{xlc:fingerprint|hello}}"},
        {id: "randomcolor", text: "{{xlc:randomcolor}}"},
        {id: "btruncate", text: "{{xlc:btruncate|100|长文本}}"},
        {id: "initials", text: "{{xlc:initials|思源笔记}}"},
        {id: "plural", text: "{{xlc:plural|item|2}}"},
        {id: "escape", text: "{{xlc:escape|hello|world}}"},
        {id: "repeat", text: "{{xlc:repeat|=|20}}"},
        {id: "center", text: "{{xlc:center|20|标题}}"},
        {id: "slash", text: "{{xlc:slash|C:\\\\Users}}"},
        {id: "revwords", text: "{{xlc:revwords|the quick brown fox}}"},
        {id: "randomname", text: "{{xlc:randomname}}"},
        {id: "if", text: "{{xlc:if|1 > 0|真|假}}"},
        {id: "smask", text: "{{xlc:smask|keep|1234567890|2|2}}"},
        {id: "censor", text: "{{xlc:censor|文本|敏感词|***}}"},
        {id: "shuffle", text: "{{xlc:shuffle|A,B,C}}"},
        {id: "progress", text: "{{xlc:progress|7|10}}"},
        {id: "json", text: "{{xlc:json|key|JSON}}"},
        {id: "regex.mreplace", text: "{{xlc:regex:mreplace|^(\\s*)|// |文本}}"},
        {id: "password", text: "{{xlc:password|16}}"},
        {id: "url-enc", text: "{{xlc:url:encode|https://siyuan-note.com}}"},
        {id: "base64", text: "{{xlc:base64:encode|Hello}}"},
        {id: "random", text: "{{xlc:random|选项A,选项B}}"},
        {id: "greeting", text: "{{xlc:greeting}}"},
        {id: "doc", text: "{{xlc:doc}}"},
        {id: "clipboard", text: "{{xlc:clipboard}}"},
    ];
    for (const snippet of snippets) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "xlc-varbtn";
        btn.dataset.xlcControl = `capture.variable.${snippet.id}`;
        btn.textContent = snippet.text;
        btn.setAttribute("aria-label", `插入宏变量: ${snippet.text}`);
        btn.title = `点击插入 ${snippet.text}`;
        btn.addEventListener("click", () => {
            const el = getTarget();
            const start = el.selectionStart ?? el.value.length;
            const end = el.selectionEnd ?? start;
            el.value = el.value.slice(0, start) + snippet.text + el.value.slice(end);
            const caret = start + snippet.text.length;
            el.focus();
            el.setSelectionRange(caret, caret);
            // 编程赋值不触发 input 事件：派发一次，清除表单的必填红描边等监听态（R138）
            el.dispatchEvent(new Event("input", {bubbles: true}));
        });
        bar.appendChild(btn);
    }

    // 异步按需工具分包 (./variable-format-tools): 含 capture.format.json-props 等 150+ 低频文本转换工具，首开零阻塞
    const applyMissingAriaLabels = (targetBar: HTMLElement): void => {
        targetBar.querySelectorAll<HTMLButtonElement>("button").forEach((btn) => {
            if (!btn.getAttribute("aria-label")) {
                const label = btn.title || btn.textContent?.replace(/^✦\s*/, "") || "文本格式化动作";
                btn.setAttribute("aria-label", label);
            }
        });
    };
    bar.querySelectorAll<HTMLButtonElement>("button").forEach((btn) => {
        if (!btn.getAttribute("aria-label")) {
            const label = btn.title || btn.textContent?.replace(/^✦\s*/, "") || "文本格式化动作";
            btn.setAttribute("aria-label", label);
        }
    });

    // 界面减法（T-0754）：工具栏默认只展示 10 个核心变量模板，其余宏与格式化按钮收进可搜索的「文本工具」抽屉
    const coreControls = new Set([
        "capture.variable.ask",
        "capture.variable.ask.options",
        "capture.variable.ask.textarea",
        "capture.variable.snippet",
        "capture.variable.cursor",
        "capture.variable.date",
        "capture.variable.date.offset",
        "capture.variable.random",
        "capture.variable.doc",
        "capture.variable.clipboard",
    ]);
    const extraButtons = Array.from(bar.querySelectorAll<HTMLButtonElement>("button"))
        .filter((btn) => !coreControls.has(btn.dataset.xlcControl ?? ""));

    const toolsToggleBtn = document.createElement("button");
    toolsToggleBtn.type = "button";
    toolsToggleBtn.className = "xlc-varbtn xlc-btn-ghost xlc-varbar-tools-toggle";
    toolsToggleBtn.dataset.xlcControl = "capture.varbar.tools-toggle";
    toolsToggleBtn.textContent = "🛠 文本工具…";
    toolsToggleBtn.title = "展开可搜索的扩展宏与文本格式化工具";
    toolsToggleBtn.setAttribute("aria-label", "展开可搜索的扩展宏与文本格式化工具");
    toolsToggleBtn.setAttribute("aria-expanded", "false");

    const toolsPanel = document.createElement("div");
    toolsPanel.className = "xlc-varbar-tools-panel";
    toolsPanel.dataset.xlcControl = "capture.varbar.tools-panel";
    toolsPanel.hidden = true;

    const toolsSearch = document.createElement("input");
    toolsSearch.type = "search";
    toolsSearch.className = "b3-text-field xlc-varbar-tools-search";
    toolsSearch.dataset.xlcControl = "capture.varbar.tools-search";
    toolsSearch.placeholder = "搜索宏或文本工具…";
    toolsSearch.setAttribute("aria-label", "搜索宏或文本工具");

    const toolsList = document.createElement("div");
    toolsList.className = "xlc-varbar-tools-list";
    for (const btn of extraButtons) {
        toolsList.appendChild(btn);
    }

    let formatToolsLoaded = false;
    let formatToolsPromise: Promise<void> | null = null;
    const ensureFormatToolsLoaded = (): Promise<void> => {
        if (formatToolsLoaded) return Promise.resolve();
        if (formatToolsPromise) return formatToolsPromise;
        const finishMount = (appendFn: (list: HTMLElement, targetGetter: () => HTMLTextAreaElement) => HTMLButtonElement[]) => {
            if (formatToolsLoaded) return;
            const added = appendFn(toolsList, getTarget);
            applyMissingAriaLabels(toolsList);
            extraButtons.push(...added);
            formatToolsLoaded = true;
            const kw = toolsSearch.value.trim().toLowerCase();
            if (kw) {
                for (const btn of extraButtons) {
                    const hay = `${btn.textContent ?? ""} ${btn.title ?? ""} ${btn.dataset.xlcControl ?? ""}`.toLowerCase();
                    btn.hidden = !hay.includes(kw);
                }
            }
        };
        formatToolsPromise = import(/* webpackChunkName: "variable-format-tools" */ "./variable-format-tools")
            .then((mod) => {
                if (typeof mod?.appendFormatToolButtons === "function") {
                    finishMount(mod.appendFormatToolButtons);
                }
            })
            .catch(() => {})
            .finally(() => {
                formatToolsPromise = null;
            });
        return formatToolsPromise;
    };

    toolsSearch.addEventListener("input", () => {
        const kw = toolsSearch.value.trim().toLowerCase();
        for (const btn of extraButtons) {
            const hay = `${btn.textContent ?? ""} ${btn.title ?? ""} ${btn.dataset.xlcControl ?? ""}`.toLowerCase();
            btn.hidden = Boolean(kw) && !hay.includes(kw);
        }
    });
    toolsSearch.addEventListener("keydown", (e) => {
        if (isImeComposing(e)) {
            e.stopPropagation();
            return;
        }
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            toolsPanel.hidden = true;
            toolsToggleBtn.setAttribute("aria-expanded", "false");
            toolsToggleBtn.focus();
            return;
        }
        e.stopPropagation();
    });

    toolsToggleBtn.addEventListener("click", () => {
        const nextOpen = toolsPanel.hidden;
        toolsPanel.hidden = !nextOpen;
        toolsToggleBtn.setAttribute("aria-expanded", nextOpen ? "true" : "false");
        if (nextOpen) {
            toolsSearch.value = "";
            for (const btn of extraButtons) btn.hidden = false;
            void ensureFormatToolsLoaded();
            toolsSearch.focus();
        }
    });

    toolsPanel.append(toolsSearch, toolsList);
    bar.append(toolsToggleBtn, toolsPanel);

    return bar;
}
