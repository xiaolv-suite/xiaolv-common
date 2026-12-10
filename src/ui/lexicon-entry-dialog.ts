/**
 * 个人词库 · 手动新建词条 / 短语弹窗。
 * 只收集草稿并交给 bridge.addDrafts；写入、查重、指纹与回滚由桥接层负责。
 */
import {createFocusTrap, type FocusTrapInstance} from "../libs/lv-focus-trap";
import {bindMobileKeyboardViewport} from "./mobile-viewport";
import {buildLexiconCategory, parseLexiconCategory} from "../model/lexicon-contract";
import type {LexiconDraft} from "../model/lexicon-contract";
import {toErrorMessage} from "../model/errors";

export interface LexiconEntryInitial {
    kind?: "term" | "phrase";
    title?: string;
    body?: string;
    sourceLabel?: string;
}

export interface LexiconEntryDialogDeps {
    onSave: (draft: LexiconDraft) => Promise<{ok: boolean; added: number; skipped: number; message?: string}>;
    onClose?: () => void;
    t?: (key: string, fallback: string) => string;
}

const CATEGORY_DEFAULT: Record<"term" | "phrase", string> = {
    term: "词库/词条/工作方法",
    phrase: "词库/短语/日常",
};

function el<T extends HTMLElement = HTMLElement>(doc: Document, tag: string, cls = "", text = ""): T {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node as T;
}

function splitList(value: string): string[] {
    return value.split(/[,，、\n]+/).map((item) => item.trim()).filter(Boolean);
}

export class LexiconEntryDialog {
    private root: HTMLElement | null = null;
    private dialog: HTMLElement | null = null;
    private trap: FocusTrapInstance | null = null;
    private keyboardCleanup: (() => void) | null = null;
    private onKeydown: ((event: KeyboardEvent) => void) | null = null;
    private kind: "term" | "phrase" = "term";
    private saving = false;

    constructor(private readonly deps: LexiconEntryDialogDeps) {}

    open(initial: LexiconEntryInitial = {}): void {
        if (this.root) return;
        this.kind = initial.kind === "phrase" ? "phrase" : "term";
        const doc = document;
        const overlay = el(doc, "div", "xlc-lexicon-modal xlc-dialog");
        overlay.setAttribute("role", "presentation");
        const dialog = el(doc, "div", "xlc-lexicon-dialog xlc-lexicon-entry-dialog");
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("aria-modal", "true");
        dialog.setAttribute("aria-labelledby", "xlcLexiconEntryTitle");
        dialog.tabIndex = -1;
        overlay.appendChild(dialog);
        this.root = overlay;
        this.dialog = dialog;
        doc.body.appendChild(overlay);
        this.keyboardCleanup = bindMobileKeyboardViewport(overlay, {container: dialog});

        overlay.addEventListener("mousedown", (event) => {
            if (event.target === overlay) this.close();
        });
        this.onKeydown = (event) => {
            if (event.key === "Escape") {
                event.preventDefault();
                this.close();
            }
        };
        doc.addEventListener("keydown", this.onKeydown, true);

        this.render(initial);
        this.trap = createFocusTrap(dialog, {restoreFocus: true, fallbackToContainer: true});
        this.trap.activate();
    }

    close(): void {
        if (!this.root) return;
        try { this.trap?.release(); } catch { /* ignore */ }
        this.trap = null;
        if (this.onKeydown) {
            document.removeEventListener("keydown", this.onKeydown, true);
            this.onKeydown = null;
        }
        this.dialog = null;
        try { this.keyboardCleanup?.(); } catch { /* ignore */ }
        this.keyboardCleanup = null;
        this.root.remove();
        this.root = null;
        this.deps.onClose?.();
    }

    destroy(): void {
        this.close();
    }

    private tr(key: string, fallback: string): string {
        return this.deps.t ? this.deps.t(key, fallback) : fallback;
    }

    private render(initial: LexiconEntryInitial): void {
        if (!this.dialog) return;
        const dialog = this.dialog;
        dialog.replaceChildren();

        const head = el(document, "div", "xlc-lexicon-modal-head");
        const titleWrap = el(document, "div", "xlc-lexicon-modal-title-wrap");
        titleWrap.appendChild(el(document, "div", "xlc-lexicon-modal-kicker", this.tr("lexiconNewKicker", "词库录入")));
        titleWrap.appendChild(el(document, "h3", "xlc-lexicon-modal-title", this.kind === "term" ? "新建词条" : "新建短语"));
        titleWrap.appendChild(el(document, "p", "xlc-lexicon-modal-sub", initial.sourceLabel
            ? `来源：${initial.sourceLabel}。保存后会追加到《个人词库》，写入前会先查重。`
            : "保存后会追加到《个人词库》，不会改动已有内容。"));
        const close = el<HTMLButtonElement>(document, "button", "xlc-lexicon-modal-close", "✕");
        close.type = "button";
        close.setAttribute("aria-label", "关闭");
        close.addEventListener("click", () => this.close());
        head.append(titleWrap, close);
        dialog.appendChild(head);

        const body = el(document, "div", "xlc-lexicon-modal-body");
        const form = el(document, "div", "xlc-lexicon-entry-form");
        body.appendChild(form);

        const kindRow = el(document, "div", "xlc-lexicon-entry-kind");
        const kindLabel = el(document, "span", "xlc-lexicon-entry-label", "类型");
        const kindButtons = el(document, "div", "xlc-lexicon-entry-seg");
        const buildKind = (kind: "term" | "phrase", label: string) => {
            const b = el<HTMLButtonElement>(document, "button", "xlc-lexicon-entry-seg-btn" + (this.kind === kind ? " is-active" : ""), label);
            b.type = "button";
            b.setAttribute("aria-pressed", this.kind === kind ? "true" : "false");
            b.addEventListener("click", () => {
                this.kind = kind;
                this.render({
                    ...initial,
                    kind,
                    title: (form.querySelector<HTMLInputElement>("[data-entry-title]")?.value ?? initial.title ?? ""),
                    body: (form.querySelector<HTMLTextAreaElement>("[data-entry-body]")?.value ?? initial.body ?? ""),
                });
            });
            return b;
        };
        kindButtons.append(buildKind("term", "词条"), buildKind("phrase", "短语"));
        kindRow.append(kindLabel, kindButtons);
        form.appendChild(kindRow);

        const titleField = el(document, "label", "xlc-lexicon-entry-field");
        titleField.appendChild(el(document, "span", "xlc-lexicon-entry-label", "标题 · 必填"));
        const titleInput = document.createElement("input");
        titleInput.className = "b3-text-field";
        titleInput.dataset.entryTitle = "1";
        titleInput.value = initial.title ?? "";
        titleInput.placeholder = this.kind === "term" ? "例如：工作复盘" : "例如：会议纪要开头";
        titleField.appendChild(titleInput);
        form.appendChild(titleField);

        const grid = el(document, "div", "xlc-lexicon-entry-grid");
        const mkField = (label: string, input: HTMLInputElement) => {
            const field = el(document, "label", "xlc-lexicon-entry-field");
            field.appendChild(el(document, "span", "xlc-lexicon-entry-label", label));
            field.appendChild(input);
            return field;
        };
        const shortcode = document.createElement("input");
        shortcode.className = "b3-text-field";
        shortcode.placeholder = "gzfp（可留空）";
        shortcode.value = "";
        grid.appendChild(mkField("简码", shortcode));
        const category = document.createElement("input");
        category.className = "b3-text-field";
        category.placeholder = CATEGORY_DEFAULT[this.kind];
        category.value = CATEGORY_DEFAULT[this.kind];
        grid.appendChild(mkField("分类", category));
        form.appendChild(grid);

        const aliasField = el(document, "label", "xlc-lexicon-entry-field");
        aliasField.appendChild(el(document, "span", "xlc-lexicon-entry-label", "别名"));
        const aliases = document.createElement("input");
        aliases.className = "b3-text-field";
        aliases.placeholder = "复盘、GZFP（用逗号分隔）";
        aliasField.appendChild(aliases);
        form.appendChild(aliasField);

        const tagField = el(document, "label", "xlc-lexicon-entry-field");
        tagField.appendChild(el(document, "span", "xlc-lexicon-entry-label", "标签"));
        const tags = document.createElement("input");
        tags.className = "b3-text-field";
        tags.placeholder = "术语、工作";
        tagField.appendChild(tags);
        form.appendChild(tagField);

        const bodyField = el(document, "label", "xlc-lexicon-entry-field");
        bodyField.appendChild(el(document, "span", "xlc-lexicon-entry-label", "正文 · 必填"));
        const bodyInput = document.createElement("textarea");
        bodyInput.className = "b3-text-field";
        bodyInput.dataset.entryBody = "1";
        bodyInput.rows = 4;
        bodyInput.value = initial.body ?? "";
        bodyInput.placeholder = this.kind === "term" ? "用一句话写清这个词的含义或用法。" : "实际要插入的完整话术。";
        bodyField.appendChild(bodyInput);
        form.appendChild(bodyField);

        const statusField = el(document, "label", "xlc-lexicon-entry-field");
        statusField.appendChild(el(document, "span", "xlc-lexicon-entry-label", "状态"));
        const status = document.createElement("select");
        status.className = "b3-select";
        status.innerHTML = '<option value="approved">已审核</option><option value="pending">待审核</option>';
        statusField.appendChild(status);
        form.appendChild(statusField);

        const error = el(document, "div", "xlc-lexicon-modal-error");
        error.hidden = true;
        form.appendChild(error);
        dialog.appendChild(body);

        const foot = el(document, "div", "xlc-lexicon-modal-foot");
        const cancel = el<HTMLButtonElement>(document, "button", "xlc-lexicon-btn", "取消");
        cancel.type = "button";
        cancel.addEventListener("click", () => this.close());
        const save = el<HTMLButtonElement>(document, "button", "xlc-lexicon-btn xlc-lexicon-btn--primary", "追加到词库");
        save.type = "button";
        const saveDraft = async () => {
            if (this.saving) return;
            const title = titleInput.value.trim();
            const content = bodyInput.value.trim();
            if (!title || !content) {
                error.textContent = "标题和正文不能为空。";
                error.hidden = false;
                return;
            }
            const rawCategory = category.value.trim() || CATEGORY_DEFAULT[this.kind];
            const parsedCategory = parseLexiconCategory(rawCategory);
            const normalizedCategory = parsedCategory && parsedCategory.kind === this.kind
                ? rawCategory
                : buildLexiconCategory(this.kind, rawCategory.replace(/^词库\/(词条|短语)\//, ""));
            this.saving = true;
            save.disabled = true;
            save.textContent = "正在追加…";
            error.hidden = true;
            try {
                const result = await this.deps.onSave({
                    kind: this.kind,
                    title,
                    body: content,
                    shortcode: shortcode.value.trim(),
                    aliases: splitList(aliases.value),
                    category: normalizedCategory,
                    tags: splitList(tags.value),
                    status: status.value === "pending" ? "pending" : "approved",
                });
                if (!result.ok) {
                    error.textContent = result.message || "追加失败，请检查标题/简码是否重复。";
                    error.hidden = false;
                    return;
                }
                this.close();
            } catch (err) {
                error.textContent = toErrorMessage(err);
                error.hidden = false;
            } finally {
                this.saving = false;
                save.disabled = false;
                save.textContent = "追加到词库";
            }
        };
        save.addEventListener("click", () => void saveDraft());
        foot.append(cancel, save);
        dialog.appendChild(foot);
    }
}

