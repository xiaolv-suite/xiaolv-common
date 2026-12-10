/**
 * 个人词库 · AI 候选审核弹窗（Batch 1 · Line E）
 *
 * 两步流程：范围 + 脱敏预览 → 候选勾选/微调/查重 → 单一“确认入库”。
 * 只调用注入的 onConfirm；本组件绝不直接写思源文档。
 */

import {createFocusTrap, type FocusTrapInstance} from "../libs/lv-focus-trap";
import {bindMobileKeyboardViewport} from "./mobile-viewport";
import {
    buildLexiconCandidateMarkdown,
    type LexiconAiCandidate,
    type LexiconAiInput,
    type LexiconAiPreview,
    type LexiconAiScope,
} from "../service/lexicon-ai";
import type {
    LexiconAiDialogDeps,
    LexiconSourcePayload,
} from "./lexicon-types";
import {toErrorMessage} from "../model/errors";

const SVG_NS = "http://www.w3.org/2000/svg";

type IconName = "sparkle" | "close" | "check" | "arrow";

const ICON_PATHS: Record<IconName, string> = {
    sparkle: "M12 3.5c.4 3.9 1.9 5.4 5.8 5.8-3.9.4-5.4 1.9-5.8 5.8-.4-3.9-1.9-5.4-5.8-5.8 3.9-.4 5.4-1.9 5.8-5.8ZM18.4 15.1c.2 1.8.9 2.5 2.7 2.7-1.8.2-2.5.9-2.7 2.7-.2-1.8-.9-2.5-2.7-2.7 1.8-.2 2.5-.9 2.7-2.7Z",
    close: "m6 6 12 12M18 6 6 18",
    check: "m5 12.5 4.4 4.3L19 6.8",
    arrow: "M5 12h14M13 6l6 6-6 6",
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

function btn(doc: Document, className: string, label: string, withIcon?: IconName): HTMLButtonElement {
    const button = el(doc, "button", className);
    button.type = "button";
    if (withIcon) button.appendChild(icon(doc, withIcon));
    button.appendChild(el(doc, "span", "", label));
    return button;
}

interface ScopeMeta {
    scope: LexiconAiScope;
    label: string;
    hint: string;
    needsInput: boolean;
}

const SCOPES: readonly ScopeMeta[] = [
    {scope: "note", label: "当前笔记", hint: "读取当前文档的标题与摘要", needsInput: false},
    {scope: "selection", label: "选中段落", hint: "只读取你选中的那几段", needsInput: false},
    {scope: "topic", label: "按主题", hint: "输入一个主题或项目名", needsInput: true},
    {scope: "list", label: "脱敏清单", hint: "粘贴已去掉电话/邮箱的清单", needsInput: true},
];

interface AiDialogState {
    step: 1 | 2;
    scope: LexiconAiScope;
    userInput: string;
    source: LexiconSourcePayload | null;
    preview: LexiconAiPreview | null;
    loading: boolean;
    saving: boolean;
    error: string;
    candidates: LexiconAiCandidate[];
    selected: Set<number>;
    previewOpen: boolean;
}

export class LexiconAiDialog {
    private root: HTMLElement | null = null;
    private dialog: HTMLElement | null = null;
    private trap: FocusTrapInstance | null = null;
    private keyboardCleanup: (() => void) | null = null;
    private controller: AbortController | null = null;
    private loadSeq = 0;
    private onDocumentKeydown: ((event: KeyboardEvent) => void) | null = null;
    private state: AiDialogState = {
        step: 1,
        scope: "note",
        userInput: "",
        source: null,
        preview: null,
        loading: false,
        saving: false,
        error: "",
        candidates: [],
        selected: new Set<number>(),
        previewOpen: false,
    };

    constructor(private readonly deps: LexiconAiDialogDeps) {}

    open(): void {
        if (this.root) return;
        const doc = document;
        const overlay = el(doc, "div", "xlc-lexicon-modal xlc-dialog");
        overlay.setAttribute("role", "presentation");
        const dialog = el(doc, "div", "xlc-lexicon-dialog");
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("aria-modal", "true");
        dialog.setAttribute("aria-labelledby", "xlcLexiconAiTitle");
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
        void this.loadSourceAndRender();
    }

    close(): void {
        if (!this.root) return;
        this.loadSeq += 1;
        this.controller?.abort();
        this.controller = null;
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
        this.state = {
            step: 1,
            scope: "note",
            userInput: "",
            source: null,
            preview: null,
            loading: false,
            saving: false,
            error: "",
            candidates: [],
            selected: new Set<number>(),
            previewOpen: false,
        };
    }

    destroy(): void {
        this.close();
    }

    private tr(key: string, fallback: string): string {
        return this.deps.t ? this.deps.t(key, fallback) : fallback;
    }

    private async loadSourceAndRender(): Promise<void> {
        this.state.source = null;
        this.state.preview = null;
        this.state.loading = false;
        this.state.error = "";
        const seq = ++this.loadSeq;
        this.render();
        try {
            const source = await this.resolveSource();
            if (seq !== this.loadSeq || !this.root) return;
            this.state.source = source;
            this.state.preview = source ? this.deps.service.preview({
                scope: this.state.scope,
                text: source.text,
                noteTitle: source.noteTitle,
                topic: this.state.scope === "topic" ? this.state.userInput : undefined,
            }) : null;
        } catch (err) {
            if (seq !== this.loadSeq || !this.root) return;
            this.state.error = toErrorMessage(err);
        }
        this.render();
    }

    private async resolveSource(): Promise<LexiconSourcePayload | null> {
        if (this.state.scope === "list") {
            const text = this.state.userInput.trim();
            return text ? {text, label: "你粘贴的脱敏清单"} : null;
        }
        if (this.state.scope === "topic") {
            const text = this.state.userInput.trim();
            return text ? {text, label: `按主题：${text}`} : null;
        }
        return this.deps.getSource({scope: this.state.scope});
    }

    private buildPreview(force = false): void {
        if (!force && !this.state.source) return;
        const source = this.state.source;
        if (!source) return;
        this.state.preview = this.deps.service.preview({
            scope: this.state.scope,
            text: source.text,
            noteTitle: source.noteTitle,
            topic: this.state.scope === "topic" ? this.state.userInput : undefined,
        });
    }

    private render(): void {
        if (!this.dialog) return;
        this.dialog.replaceChildren();
        const head = el(document, "div", "xlc-lexicon-modal-head");
        const titleWrap = el(document, "div", "xlc-lexicon-modal-title-wrap");
        titleWrap.appendChild(el(document, "div", "xlc-lexicon-modal-kicker", this.tr("lexiconAiKicker", "AI 候选")));
        const title = el(document, "h3", "xlc-lexicon-modal-title", this.tr("lexiconAiTitle", "从笔记里发现新词"));
        title.id = "xlcLexiconAiTitle";
        titleWrap.appendChild(title);
        titleWrap.appendChild(el(document, "p", "xlc-lexicon-modal-sub", this.tr("lexiconAiSub", "AI 只提名，确认后才写入；可以逐条修改。")));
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
        if (this.state.error) body.appendChild(el(document, "div", "xlc-lexicon-modal-error", this.state.error));
        if (this.state.loading) {
            const loading = el(document, "div", "xlc-lexicon-ai-loading");
            for (let i = 0; i < 3; i++) loading.appendChild(el(document, "div", "xlc-lexicon-skeleton"));
            loading.appendChild(el(document, "p", "xlc-lexicon-hint", this.tr("lexiconAiLoading", "正在从当前范围里提名…")));
            body.appendChild(loading);
            const foot = el(document, "div", "xlc-lexicon-modal-foot");
            foot.appendChild(el(document, "span", "xlc-lexicon-foot-info", this.tr("lexiconAiLoadingFoot", "正在生成候选，不会写入任何内容")));
            const cancel = el(document, "button", "xlc-lexicon-btn", this.tr("lexiconCancel", "取消"));
            cancel.type = "button";
            cancel.addEventListener("click", () => this.close());
            foot.appendChild(cancel);
            this.dialog.appendChild(foot);
            return;
        }
        if (this.state.step === 1) this.renderStepOne(body);
        else this.renderStepTwo(body);
        this.renderFooter(this.dialog, this.state.step === 1);
    }

    private renderStepOne(body: HTMLElement): void {
        const scopeGrid = el(document, "div", "xlc-lexicon-scope-grid");
        for (const meta of SCOPES) {
            const label = el(document, "label", "xlc-lexicon-scope");
            const radio = el(document, "input", "xlc-lexicon-scope-radio");
            radio.type = "radio";
            radio.name = "xlcLexiconScope";
            radio.value = meta.scope;
            radio.checked = this.state.scope === meta.scope;
            if (this.state.scope === meta.scope) label.classList.add("is-active");
            radio.addEventListener("change", () => {
                if (!radio.checked) return;
                this.state.scope = meta.scope;
                this.state.userInput = "";
                void this.loadSourceAndRender();
            });
            label.appendChild(radio);
            const text = el(document, "span", "xlc-lexicon-scope-text");
            text.appendChild(el(document, "b", "", this.tr(`lexiconScope_${meta.scope}`, meta.label)));
            text.appendChild(el(document, "small", "", this.tr(`lexiconScopeHint_${meta.scope}`, meta.hint)));
            label.appendChild(text);
            scopeGrid.appendChild(label);
        }
        body.appendChild(scopeGrid);

        const meta = SCOPES.find((item) => item.scope === this.state.scope);
        if (meta?.needsInput) {
            const field = el(document, "label", "xlc-lexicon-field");
            field.appendChild(el(
                document,
                "span",
                "",
                this.state.scope === "topic" ? this.tr("lexiconTopic", "主题（必填）") : this.tr("lexiconCleanedList", "脱敏清单"),
            ));
            const input = el(document, "textarea", "xlc-lexicon-textarea");
            input.rows = this.state.scope === "topic" ? 2 : 5;
            input.value = this.state.userInput;
            input.placeholder = this.state.scope === "topic"
                ? this.tr("lexiconTopicPlaceholder", "例如：江苏储能项目周会")
                : this.tr("lexiconListPlaceholder", "每行一条；电话、邮箱、证件号请先删除");
            input.addEventListener("input", () => {
                this.state.userInput = input.value;
                this.state.source = this.state.userInput.trim()
                    ? {
                        text: this.state.userInput,
                        label: this.state.scope === "topic" ? `按主题：${this.state.userInput}` : "你粘贴的脱敏清单",
                    }
                    : null;
                if (this.state.source) this.buildPreview(true);
                else this.state.preview = null;
                this.updateSendPreview();
                this.updateGenerateState();
            });
            field.appendChild(input);
            body.appendChild(field);
        }

        const send = el(document, "div", "xlc-lexicon-sendbox");
        this.sendBox = send;
        body.appendChild(send);
        this.renderSendBox();

        body.appendChild(el(
            document,
            "p",
            "xlc-lexicon-hint",
            this.tr("lexiconAiBoundary", "默认只读当前范围；不会扫描整个知识库，也不会在后台常驻。关闭弹窗不会产生任何写入。"),
        ));
    }

    private sendBox: HTMLElement | null = null;

    private updateSendPreview(): void {
        if (!this.sendBox) return;
        this.sendBox.replaceChildren();
        this.renderSendBox();
    }

    private renderSendBox(): void {
        if (!this.sendBox) return;
        const preview = this.state.preview;
        const source = this.state.source;
        const row = el(document, "div", "xlc-lexicon-sendbox-head");
        row.appendChild(el(document, "b", "", this.tr("lexiconSendLabel", "将发送：")));
        row.appendChild(el(document, "span", "", source ? source.label : this.tr("lexiconNoSource", "暂无可用内容")));
        if (preview) {
            const toggle = el(document, "button", "xlc-lexicon-link");
            toggle.type = "button";
            toggle.textContent = this.state.previewOpen
                ? this.tr("lexiconHideContent", "收起内容")
                : this.tr("lexiconShowContent", "查看内容");
            toggle.addEventListener("click", () => {
                this.state.previewOpen = !this.state.previewOpen;
                this.updateSendPreview();
            });
            row.appendChild(toggle);
        }
        this.sendBox.appendChild(row);

        if (!preview) {
            this.sendBox.appendChild(el(document, "p", "xlc-lexicon-hint", this.tr("lexiconPickRange", "请选择范围，或填写主题后再生成。")));
            return;
        }
        const counts = preview.redactions;
        const count = counts.phone + counts.email + counts.idCard + counts.bankCard;
        const summary = el(document, "p", "xlc-lexicon-send-meta",
            `${preview.charCount} 字${count > 0 ? ` · 已脱敏 ${count} 处` : " · 未发现常见隐私号码"}`);
        this.sendBox.appendChild(summary);
        if (preview.truncated) {
            this.sendBox.appendChild(el(
                document,
                "p",
                "xlc-lexicon-modal-warn",
                this.tr("lexiconTooLong", "内容超出单次上限（4000 字），请缩小范围后再生成。"),
            ));
        }
        if (this.state.previewOpen) {
            const pre = el(document, "pre", "xlc-lexicon-send-preview");
            pre.textContent = preview.text;
            this.sendBox.appendChild(pre);
        }
    }

    private updateGenerateState(): void {
        const button = this.dialog?.querySelector<HTMLButtonElement>(".xlc-lexicon-ai-generate");
        if (!button) return;
        button.disabled = this.state.loading
            || !this.state.source
            || !this.state.preview
            || this.state.preview.truncated
            || !this.state.source.text.trim();
    }

    private renderFooter(dialog: HTMLElement, stepOne: boolean): void {
        const foot = el(document, "div", "xlc-lexicon-modal-foot");
        if (stepOne) {
            const info = el(document, "span", "xlc-lexicon-foot-info");
            const preview = this.state.preview;
            if (preview?.truncated) {
                info.textContent = this.tr("lexiconTooLongShort", "内容超出单次上限，请缩小范围");
            } else if (preview) {
                const count = preview.redactions.phone + preview.redactions.email + preview.redactions.idCard + preview.redactions.bankCard;
                info.textContent = count > 0
                    ? (this.deps.t ? this.deps.t("lexiconRedacted", String(count)) : `已脱敏 ${count} 处；确认后才写库`)
                    : this.tr("lexiconNoPii", "未发现常见隐私号码；确认后才写库");
            } else {
                info.textContent = this.tr("lexiconNoWrite", "关闭不会产生任何写入");
            }
            foot.appendChild(info);
            const cancel = btn(document, "xlc-lexicon-btn", this.tr("lexiconCancel", "取消"));
            cancel.addEventListener("click", () => this.close());
            const generate = btn(document, "xlc-lexicon-btn xlc-lexicon-btn--primary xlc-lexicon-ai-generate", this.tr("lexiconAiGenerate", "生成候选"));
            generate.addEventListener("click", () => void this.generate());
            foot.appendChild(cancel);
            foot.appendChild(generate);
        } else {
            const selected = this.selectedCandidates();
            foot.appendChild(el(document, "span", "xlc-lexicon-foot-info", `已选 ${selected.length} 条 · 将追加到《个人词库》`));
            const back = btn(document, "xlc-lexicon-btn", this.tr("lexiconBack", "返回"));
            back.addEventListener("click", () => {
                this.state.step = 1;
                this.state.error = "";
                this.render();
            });
            const confirm = btn(document, "xlc-lexicon-btn xlc-lexicon-btn--primary", `确认入库 ${selected.length} 条`);
            confirm.disabled = selected.length === 0 || this.state.saving;
            confirm.addEventListener("click", () => void this.confirm());
            foot.appendChild(back);
            foot.appendChild(confirm);
        }
        dialog.appendChild(foot);
        this.updateGenerateState();
    }

    private async generate(): Promise<void> {
        if (!this.state.source || !this.state.preview || this.state.preview.truncated) return;
        this.state.loading = true;
        this.state.error = "";
        this.render();
        this.controller = new AbortController();
        try {
            const input: LexiconAiInput = {
                scope: this.state.scope,
                text: this.state.source.text,
                noteTitle: this.state.source.noteTitle,
                topic: this.state.scope === "topic" ? this.state.userInput : undefined,
            };
            const result = await this.deps.service.suggest(input, {
                dedupe: this.deps.dedupe,
                signal: this.controller.signal,
            });
            this.state.candidates = result.candidates;
            this.state.selected = new Set(
                result.candidates
                    .map((candidate, index) => ({candidate, index}))
                    .filter(({candidate}) => candidate.dedupe.status === "new" || candidate.dedupe.status === "conflict")
                    .map(({index}) => index),
            );
            this.state.preview = result.preview;
            this.state.step = 2;
            this.state.loading = false;
            this.render();
        } catch (err) {
            this.state.loading = false;
            this.state.error = this.describeAiError(err);
            this.render();
        } finally {
            this.controller = null;
        }
    }

    private describeAiError(err: unknown): string {
        const reason = err && typeof err === "object" && "reason" in err ? String((err as {reason?: unknown}).reason) : "";
        switch (reason) {
            case "disabled":
                return this.tr("lexiconAiDisabled", "AI 总开关未开启，请先在设置中启用。");
            case "content-not-allowed":
                return this.tr("lexiconAiNoShare", "尚未允许正文用于 AI，请先在设置中开启。");
            case "blocked":
                return this.tr("lexiconAiBlocked", "AI 通道当前被策略拦截，请检查 AI 设置。");
            case "content-too-long":
                return this.tr("lexiconAiTooLong", "内容超过单次上限，请缩小范围后再试。");
            case "cancelled":
                return this.tr("lexiconAiCancelled", "已取消本次提名。");
            case "empty-response":
                return this.tr("lexiconAiEmpty", "AI 没有返回内容，请稍后重试。");
            case "parse":
                return this.tr("lexiconAiParse", "AI 返回格式无法解析，请重试。");
            case "transport":
                return this.tr("lexiconAiTransport", "AI 服务暂时不可用，请稍后重试。");
            default:
                return err instanceof Error ? err.message : this.tr("lexiconAiFailed", "提名失败，请稍后重试。");
        }
    }

    private renderStepTwo(body: HTMLElement): void {
        const blocked = this.state.candidates.filter((candidate) => this.isBlocked(candidate)).length;
        const fresh = this.state.candidates.length - blocked;
        const summary = el(document, "div", "xlc-lexicon-ai-summary");
        summary.appendChild(el(document, "b", "", `找到 ${this.state.candidates.length} 个候选`));
        summary.appendChild(el(document, "span", "", `${blocked} 个已在库，${fresh} 个可新增`));
        summary.appendChild(el(document, "span", "xlc-lexicon-ai-summary-hint", "勾选后可改词、简码、别名"));
        body.appendChild(summary);

        const list = el(document, "div", "xlc-lexicon-candidate-list");
        this.state.candidates.forEach((candidate, index) => {
            list.appendChild(this.renderCandidate(candidate, index));
        });
        body.appendChild(list);

        const details = el(document, "details", "xlc-lexicon-write-preview");
        details.open = false;
        const summaryEl = el(document, "summary", "", this.tr("lexiconWritePreview", "查看将写入的 Markdown"));
        details.appendChild(summaryEl);
        const pre = el(document, "pre", "xlc-lexicon-write-pre");
        pre.textContent = this.writePreviewText();
        details.appendChild(pre);
        details.addEventListener("toggle", () => {
            pre.textContent = this.writePreviewText();
        });
        body.appendChild(details);
        this.writePreviewEl = pre;
    }

    private writePreviewEl: HTMLElement | null = null;

    private renderCandidate(candidate: LexiconAiCandidate, index: number): HTMLElement {
        const blocked = this.isBlocked(candidate);
        const card = el(document, "div", "xlc-lexicon-candidate");
        if (this.state.selected.has(index)) card.classList.add("is-checked");
        if (blocked) card.classList.add("is-blocked");

        const checkbox = el(document, "input", "xlc-lexicon-candidate-check");
        checkbox.type = "checkbox";
        checkbox.checked = this.state.selected.has(index) && !blocked;
        checkbox.disabled = blocked;
        checkbox.setAttribute("aria-label", `选择 ${candidate.text}`);
        checkbox.addEventListener("change", () => {
            if (checkbox.checked) this.state.selected.add(index);
            else this.state.selected.delete(index);
            card.classList.toggle("is-checked", checkbox.checked);
            this.syncFooter();
        });
        card.appendChild(checkbox);

        const main = el(document, "div", "xlc-lexicon-candidate-main");
        const top = el(document, "div", "xlc-lexicon-candidate-top");
        const title = el(document, "input", "xlc-lexicon-candidate-title");
        title.type = "text";
        title.value = candidate.text;
        title.readOnly = blocked;
        title.setAttribute("aria-label", "候选词");
        title.addEventListener("input", () => {
            candidate.text = title.value;
            this.syncWritePreview();
        });
        top.appendChild(title);
        top.appendChild(el(document, "span", "xlc-lexicon-candidate-conf", `${Math.round(candidate.confidence * 100)}%`));
        top.appendChild(this.statusTag(candidate));
        main.appendChild(top);

        const fields = el(document, "div", "xlc-lexicon-candidate-fields");
        fields.appendChild(this.candidateField("简码 / 拼音", candidate.shortcode, blocked, (value) => {
            candidate.shortcode = value;
            this.syncWritePreview();
        }));
        fields.appendChild(this.candidateField("别名", candidate.aliases.join(", "), blocked, (value) => {
            candidate.aliases = value.split(/[,，、]/).map((item) => item.trim()).filter(Boolean);
            this.syncWritePreview();
        }));
        const typeField = el(document, "label", "xlc-lexicon-candidate-field");
        typeField.appendChild(el(document, "span", "", "类型"));
        const select = el(document, "select", "xlc-lexicon-select");
        select.disabled = blocked;
        const termOption = el(document, "option", "", "词条");
        termOption.value = "term";
        termOption.selected = candidate.kind === "term";
        const phraseOption = el(document, "option", "", "短语");
        phraseOption.value = "phrase";
        phraseOption.selected = candidate.kind === "phrase";
        select.append(termOption, phraseOption);
        select.addEventListener("change", () => {
            candidate.kind = select.value === "phrase" ? "phrase" : "term";
            this.syncWritePreview();
        });
        typeField.appendChild(select);
        fields.appendChild(typeField);
        main.appendChild(fields);

        const note = el(document, "p", "xlc-lexicon-candidate-note");
        if (candidate.dedupe.status === "existing") {
            note.textContent = this.tr("lexiconCandidateExisting", "已在库，确认时会跳过");
        } else if (candidate.dedupe.status === "alias") {
            note.textContent = candidate.dedupe.existingTitle
                ? `已作为「${candidate.dedupe.existingTitle}」的别名存在，确认时会跳过`
                : this.tr("lexiconCandidateAlias", "已存在于别名中，确认时会跳过");
        } else if (candidate.dedupe.status === "conflict") {
            note.textContent = candidate.dedupe.note || this.tr("lexiconCandidateConflict", "简码可能冲突，请改一个再入库");
            note.classList.add("is-warn");
        } else {
            note.textContent = candidate.reason
                ? `来自 ${candidate.reason} · 待审核`
                : this.tr("lexiconCandidateNew", "新词 · 待审核");
        }
        if (candidate.dedupe.note && candidate.dedupe.status !== "conflict") note.textContent = candidate.dedupe.note;
        main.appendChild(note);
        card.appendChild(main);
        return card;
    }

    private candidateField(label: string, value: string, readOnly: boolean, onInput: (value: string) => void): HTMLElement {
        const field = el(document, "label", "xlc-lexicon-candidate-field");
        field.appendChild(el(document, "span", "", label));
        const input = el(document, "input", "xlc-lexicon-input");
        input.type = "text";
        input.value = value;
        input.readOnly = readOnly;
        input.addEventListener("input", () => onInput(input.value));
        field.appendChild(input);
        return field;
    }

    private statusTag(candidate: LexiconAiCandidate): HTMLElement {
        const tag = el(document, "span", "xlc-lexicon-tag");
        if (candidate.dedupe.status === "new") {
            tag.classList.add("is-ok");
            tag.textContent = "新词";
        } else if (candidate.dedupe.status === "conflict") {
            tag.classList.add("is-warn");
            tag.textContent = "待处理";
        } else {
            tag.classList.add("is-warn");
            tag.textContent = "已在库";
        }
        return tag;
    }

    private isBlocked(candidate: LexiconAiCandidate): boolean {
        return candidate.dedupe.status === "existing" || candidate.dedupe.status === "alias";
    }

    private selectedCandidates(): LexiconAiCandidate[] {
        return Array.from(this.state.selected)
            .sort((a, b) => a - b)
            .map((index) => this.state.candidates[index])
            .filter((candidate): candidate is LexiconAiCandidate => !!candidate && !this.isBlocked(candidate));
    }

    private syncFooter(): void {
        const selected = this.selectedCandidates();
        const info = this.dialog?.querySelector<HTMLElement>(".xlc-lexicon-modal-foot .xlc-lexicon-foot-info");
        if (info) info.textContent = `已选 ${selected.length} 条 · 将追加到《个人词库》`;
        const confirm = this.dialog?.querySelector<HTMLButtonElement>(".xlc-lexicon-modal-foot .xlc-lexicon-btn--primary");
        if (confirm) {
            confirm.textContent = `确认入库 ${selected.length} 条`;
            confirm.disabled = selected.length === 0 || this.state.saving;
        }
        this.syncWritePreview();
    }

    private syncWritePreview(): void {
        if (this.writePreviewEl) this.writePreviewEl.textContent = this.writePreviewText();
    }

    private writePreviewText(): string {
        const selected = this.selectedCandidates();
        return selected.map((candidate) => buildLexiconCandidateMarkdown(candidate)).join("\n\n")
            || this.tr("lexiconWriteEmpty", "（尚未勾选候选）");
    }

    private async confirm(): Promise<void> {
        const selected = this.selectedCandidates();
        if (selected.length === 0 || this.state.saving) return;
        this.state.saving = true;
        this.state.error = "";
        this.syncFooter();
        try {
            const result = await this.deps.onConfirm(selected);
            if (!result.ok) {
                this.state.error = result.message || this.tr("lexiconConfirmFailed", "写入未完成，请重试。");
                this.state.saving = false;
                this.render();
                return;
            }
            this.deps.onNotify?.(
                result.message || `已新增 ${result.added} 条${result.skipped ? `，跳过 ${result.skipped} 条重复` : ""}`,
                "info",
            );
            this.close();
        } catch (err) {
            this.state.error = toErrorMessage(err);
            this.state.saving = false;
            this.render();
        }
    }
}
