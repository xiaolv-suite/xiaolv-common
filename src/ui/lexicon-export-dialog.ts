/**
 * 个人词库 · 多格式导出弹窗（Batch 1 · Line E）
 *
 * 只负责目标切换、选项、预览、复制/保存；所有格式生成由注入的 build 完成
 * （Batch 2 接 Line C 的 8 个纯函数适配器）。
 */

import {createFocusTrap, type FocusTrapInstance} from "../libs/lv-focus-trap";
import {bindMobileKeyboardViewport} from "./mobile-viewport";
import type {
    LexiconExportDialogDeps,
    LexiconExportResult,
    LexiconExportTarget,
} from "./lexicon-types";
import {toErrorMessage} from "../model/errors";

const SVG_NS = "http://www.w3.org/2000/svg";

type IconName = "close" | "copy" | "save";

const ICON_PATHS: Record<IconName, string> = {
    close: "m6 6 12 12M18 6 6 18",
    copy: "M9 9h10v10H9zM5 15V5h10",
    save: "M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3",
};

function icon(doc: Document, name: IconName): SVGSVGElement {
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

interface TargetMeta {
    id: LexiconExportTarget;
    label: string;
    desc: string;
    badge: string;
}

const TARGETS: readonly TargetMeta[] = [
    {id: "rime", label: "Rime 词库", desc: "生成 .dict.yaml，放入用户目录后重新部署。", badge: "直接"},
    {id: "sogou", label: "搜狗自定义短语", desc: "缩写,排序=内容；多行会压平。", badge: "直接"},
    {id: "doubao", label: "豆包常用语", desc: "匹配码,=短语；官方约 500 条上限。", badge: "官方有限"},
    {id: "apple", label: "Apple 文本替换", desc: "系统偏好结构；无官方文件导入。", badge: "桥接"},
    {id: "typefree-android", label: "TypeFree（Android）", desc: "开源 Rime 系，复用 .dict.yaml。", badge: "直接"},
    {id: "typefree-macos", label: "Typefree（macOS）", desc: "AI 语音热词纯文本，仅词条。", badge: "版本相关"},
    {id: "delta", label: "微信 / 豆包增量", desc: "自上次基线起的新增/变更清单。", badge: "半自动"},
    {id: "snapshot", label: "静态 JSON 快照", desc: "带版本与校验和的只读 JSON。", badge: "只读"},
];

const IMPORT_HINTS: Record<LexiconExportTarget, string> = {
    rime: "保存 .dict.yaml 到 Rime 用户目录，点「重新部署」；在输入方案中启用后即可使用。",
    sogou: "打开搜狗输入法属性 → 词库 → 自定义短语 → 导入 .txt；缩写与内容按行生效。",
    doubao: "豆包输入法 → 常用语 → 导入模板（匹配码,=短语，约 500 条上限）；超出请分批。",
    apple: "macOS：系统设置 → 键盘 → 文本替换；或直接导入 .plist。iPhone 可随 iCloud 同步。",
    "typefree-android": "TypeFree Android 基于 Rime：把词表放入用户目录，重新部署后启用。",
    "typefree-macos": "Typefree 语音输入：把纯文本热词清单粘贴到「专有名词/热词」，用于 ASR 纠错。",
    delta: "复制增量清单，手动添加到微信/豆包常用语；保存文件会记录本次增量基线。",
    snapshot: "只读 JSON 快照，用于备份、离线查看或后续在线订阅；不会写入任何输入法。",
};

function badgeClass(badge: string): string {
    if (badge === "直接") return "is-ok";
    if (badge === "只读") return "is-read";
    return "is-warn";
}

export class LexiconExportDialog {
    private root: HTMLElement | null = null;
    private dialog: HTMLElement | null = null;
    private trap: FocusTrapInstance | null = null;
    private keyboardCleanup: (() => void) | null = null;
    private onDocumentKeydown: ((event: KeyboardEvent) => void) | null = null;
    private target: LexiconExportTarget = "rime";
    private includePhrases = true;
    private scope: "filtered" | "all" = "filtered";
    private shortcodeStrategy: "keep" | "skip" | "title" = "keep";
    private result: LexiconExportResult | null = null;
    private error = "";

    constructor(private readonly deps: LexiconExportDialogDeps) {}

    open(): void {
        if (this.root) return;
        const doc = document;
        const overlay = el(doc, "div", "xlc-lexicon-modal xlc-dialog");
        overlay.setAttribute("role", "presentation");
        const dialog = el(doc, "div", "xlc-lexicon-dialog xlc-lexicon-export-dialog");
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("aria-modal", "true");
        dialog.setAttribute("aria-labelledby", "xlcLexiconExportTitle");
        dialog.tabIndex = -1;
        overlay.appendChild(dialog);
        this.root = overlay;
        this.dialog = dialog;
        doc.body.appendChild(overlay);
        this.keyboardCleanup = bindMobileKeyboardViewport(overlay, {container: dialog});

        overlay.addEventListener("mousedown", (event) => {
            if (event.target === overlay) this.close();
        });
        this.onDocumentKeydown = (event) => {
            if (event.key === "Escape") {
                event.preventDefault();
                this.close();
            }
        };
        doc.addEventListener("keydown", this.onDocumentKeydown, true);
        this.trap = createFocusTrap(dialog, {restoreFocus: true, fallbackToContainer: true});
        this.trap.activate();
        this.deps.onOpen?.();
        this.refreshResult();
        this.render();
    }

    close(): void {
        if (!this.root) return;
        try { this.trap?.release(); } catch { /* ignore */ }
        this.trap = null;
        if (this.onDocumentKeydown) {
            document.removeEventListener("keydown", this.onDocumentKeydown, true);
            this.onDocumentKeydown = null;
        }
        this.dialog = null;
        try { this.keyboardCleanup?.(); } catch { /* ignore */ }
        this.keyboardCleanup = null;
        this.root.remove();
        this.root = null;
        this.deps.onClose?.();
        this.result = null;
        this.error = "";
    }

    destroy(): void {
        this.close();
    }

    private tr(key: string, fallback: string): string {
        return this.deps.t ? this.deps.t(key, fallback) : fallback;
    }

    private refreshResult(): void {
        this.error = "";
        try {
            const entryIds = this.scope === "filtered" ? this.deps.getFilteredEntryIds?.() : undefined;
            this.result = this.deps.build(this.target, {includePhrases: this.includePhrases, entryIds, shortcodeStrategy: this.shortcodeStrategy});
        } catch (err) {
            this.result = null;
            this.error = toErrorMessage(err);
        }
    }

    private render(): void {
        if (!this.dialog) return;
        this.dialog.replaceChildren();
        const head = el(document, "div", "xlc-lexicon-modal-head");
        const titleWrap = el(document, "div", "xlc-lexicon-modal-title-wrap");
        titleWrap.appendChild(el(document, "div", "xlc-lexicon-modal-kicker", this.tr("lexiconExportKicker", "导出到输入法")));
        const title = el(document, "h3", "xlc-lexicon-modal-title", this.tr("lexiconExportTitle", "把同一份真源，变成能用的文件"));
        title.id = "xlcLexiconExportTitle";
        titleWrap.appendChild(title);
        titleWrap.appendChild(el(document, "p", "xlc-lexicon-modal-sub", this.tr("lexiconExportSub", "只读词库，不写文档；切换目标即可看实时结果。")));
        head.appendChild(titleWrap);
        const close = el(document, "button", "xlc-lexicon-modal-close");
        close.type = "button";
        close.setAttribute("aria-label", this.tr("close", "关闭"));
        close.appendChild(icon(document, "close"));
        close.addEventListener("click", () => this.close());
        head.appendChild(close);
        this.dialog.appendChild(head);

        const body = el(document, "div", "xlc-lexicon-modal-body");
        this.dialog.appendChild(body);
        const steps = el(document, "div", "xlc-lexicon-export-steps");
        ["1 目标", "2 范围", "3 简码", "4 预览与导入"].forEach((label, index) => {
            steps.appendChild(el(document, "span", "xlc-lexicon-export-step" + (index === 0 ? " is-active" : ""), label));
        });
        body.appendChild(steps);
        const layout = el(document, "div", "xlc-lexicon-export-layout");
        const targets = el(document, "nav", "xlc-lexicon-export-targets");
        targets.setAttribute("aria-label", "导出目标");
        for (const meta of TARGETS) {
            const button = el(document, "button", "xlc-lexicon-export-target");
            button.type = "button";
            button.setAttribute("aria-pressed", String(this.target === meta.id));
            if (this.target === meta.id) button.classList.add("is-active");
            button.appendChild(el(document, "span", "xlc-lexicon-export-target-label", meta.label));
            button.appendChild(el(document, "span", "xlc-lexicon-export-target-badge", meta.badge));
            button.addEventListener("click", () => {
                this.target = meta.id;
                this.refreshResult();
                this.render();
            });
            targets.appendChild(button);
        }
        layout.appendChild(targets);

        const main = el(document, "div", "xlc-lexicon-export-main");
        const meta = TARGETS.find((item) => item.id === this.target) ?? TARGETS[0];
        if (!meta) return;
        const titleRow = el(document, "div", "xlc-lexicon-export-title");
        titleRow.appendChild(el(document, "h4", "", meta.label));
        titleRow.appendChild(el(document, "span", `xlc-lexicon-tag ${badgeClass(meta.badge)}`, meta.badge));
        main.appendChild(titleRow);
        main.appendChild(el(document, "p", "xlc-lexicon-export-desc", meta.desc));

        const options = el(document, "div", "xlc-lexicon-export-options");
        const phrasesLabel = el(document, "label", "xlc-lexicon-check");
        const phrases = el(document, "input", "");
        phrases.type = "checkbox";
        phrases.checked = this.includePhrases;
        phrases.addEventListener("change", () => {
            this.includePhrases = phrases.checked;
            this.refreshResult();
            this.render();
        });
        phrasesLabel.append(phrases, el(document, "span", "", "包含快捷短语"));
        options.appendChild(phrasesLabel);

        const approvedLabel = el(document, "label", "xlc-lexicon-check");
        const approved = el(document, "input", "");
        approved.type = "checkbox";
        approved.checked = true;
        approved.disabled = true;
        approvedLabel.append(approved, el(document, "span", "", "仅已审核"));
        options.appendChild(approvedLabel);

        const scopeLabel = el(document, "label", "xlc-lexicon-export-select");
        scopeLabel.appendChild(el(document, "span", "", "范围"));
        const scopeSelect = el(document, "select", "b3-select");
        for (const [value, label] of [["filtered", "当前筛选"], ["all", "全部词库"]] as const) {
            const opt = el(document, "option", "", label);
            opt.value = value;
            scopeSelect.appendChild(opt);
        }
        scopeSelect.value = this.scope;
        scopeSelect.addEventListener("change", () => {
            this.scope = scopeSelect.value === "all" ? "all" : "filtered";
            this.refreshResult();
            this.render();
        });
        scopeLabel.appendChild(scopeSelect);
        options.appendChild(scopeLabel);

        const codeLabel = el(document, "label", "xlc-lexicon-export-select");
        codeLabel.appendChild(el(document, "span", "", "简码"));
        const codeSelect = el(document, "select", "b3-select");
        for (const [value, label] of [["keep", "保留原简码"], ["skip", "缺失时跳过"], ["title", "缺失时用标题"]] as const) {
            const opt = el(document, "option", "", label);
            opt.value = value;
            codeSelect.appendChild(opt);
        }
        codeSelect.value = this.shortcodeStrategy;
        codeSelect.addEventListener("change", () => {
            this.shortcodeStrategy = codeSelect.value === "skip" ? "skip" : codeSelect.value === "title" ? "title" : "keep";
            this.refreshResult();
            this.render();
        });
        codeLabel.appendChild(codeSelect);
        options.appendChild(codeLabel);

        const count = this.deps.getEntryCount?.();
        options.appendChild(el(
            document,
            "span",
            "xlc-lexicon-export-count",
            this.result
                ? `输出 ${this.result.count} 条${this.result.skippedCount ? ` · 跳过 ${this.result.skippedCount} 条` : ""}`
                : (count != null ? `词库 ${count} 条` : ""),
        ));
        main.appendChild(options);

        if (this.error) main.appendChild(el(document, "div", "xlc-lexicon-modal-error", this.error));
        if (this.result && this.result.warnings.length > 0) {
            const warn = el(document, "div", "xlc-lexicon-modal-warn");
            warn.textContent = this.result.warnings.join(" ");
            main.appendChild(warn);
        }

        const pre = el(document, "pre", "xlc-lexicon-export-pre");
        pre.textContent = this.result?.text || "";
        main.appendChild(pre);
        const importBox = el(document, "details", "xlc-lexicon-export-import");
        const summary = el(document, "summary", "", `如何导入到 ${meta.label}`);
        const hint = el(document, "p", "", IMPORT_HINTS[this.target]);
        importBox.append(summary, hint);
        main.appendChild(importBox);
        layout.appendChild(main);
        body.appendChild(layout);

        const foot = el(document, "div", "xlc-lexicon-modal-foot");
        const footText = this.target === "delta"
            ? `${this.result?.footHint || ""} 保存文本会记录本次增量基线；复制不会。`.trim()
            : (this.result?.footHint || "只复制或保存文本，不写文件、不改文档。");
        foot.appendChild(el(document, "span", "xlc-lexicon-foot-info", footText));
        const closeFoot = el(document, "button", "xlc-lexicon-btn", this.tr("close", "关闭"));
        closeFoot.type = "button";
        closeFoot.addEventListener("click", () => this.close());
        const copy = el(document, "button", "xlc-lexicon-btn");
        copy.type = "button";
        copy.appendChild(icon(document, "copy"));
        copy.appendChild(el(document, "span", "", this.tr("lexiconCopy", "复制")));
        copy.disabled = !this.result;
        copy.addEventListener("click", () => void this.copy());
        const save = el(document, "button", "xlc-lexicon-btn xlc-lexicon-btn--primary");
        save.type = "button";
        save.appendChild(icon(document, "save"));
        save.appendChild(el(document, "span", "", this.tr("lexiconSave", "保存文本")));
        save.disabled = !this.result;
        save.addEventListener("click", () => void this.save());
        foot.append(closeFoot, copy, save);
        this.dialog.appendChild(foot);
    }

    private async copy(): Promise<void> {
        if (!this.result) return;
        const text = this.result.text;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                const area = el(document, "textarea", "xlc-lexicon-clipboard-fallback");
                area.value = text;
                document.body.appendChild(area);
                area.select();
                document.execCommand("copy");
                area.remove();
            }
            this.deps.onNotify?.(this.tr("lexiconCopied", "已复制"), "info");
        } catch {
            this.deps.onNotify?.(this.tr("lexiconCopyFailed", "复制失败，请手动选择文本"), "error");
        }
    }

    private async save(): Promise<void> {
        if (!this.result) return;
        try {
            if (this.deps.onSave) {
                await this.deps.onSave(this.result);
            } else {
                const blob = new Blob([this.result.text], {type: this.result.mimeType || "text/plain;charset=utf-8"});
                const url = URL.createObjectURL(blob);
                const anchor = document.createElement("a");
                anchor.href = url;
                anchor.download = this.result.filename;
                document.body.appendChild(anchor);
                anchor.click();
                anchor.remove();
                URL.revokeObjectURL(url);
            }
            await this.deps.onAfterSave?.(this.result);
            this.deps.onNotify?.(this.tr("lexiconSaved", "已保存文本"), "info");
        } catch (err) {
            this.deps.onNotify?.(toErrorMessage(err), "error");
        }
    }
}
