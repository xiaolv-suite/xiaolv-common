/**
 * 个人词库 · 批量导入：多行 / CSV / Markdown → 预览 → 只追加新增。
 * 解析只生成草稿；写入仍走 bridge.previewDrafts / addDrafts。
 */
import {createFocusTrap, type FocusTrapInstance} from "../libs/lv-focus-trap";
import {bindMobileKeyboardViewport} from "./mobile-viewport";
import {buildLexiconCategory, parseLexiconCategory} from "../model/lexicon-contract";
import type {LexiconDraft} from "../model/lexicon-contract";
import {toErrorMessage} from "../model/errors";

export type LexiconImportMode = "lines" | "csv" | "markdown";
export type LexiconImportPreview = {
    ok: boolean;
    additions: readonly LexiconDraft[];
    skipped: Array<{title: string; reason: string}>;
    conflicts: Array<{title: string; reason: string}>;
    message?: string;
};

export interface LexiconImportDialogDeps {
    preview: (drafts: readonly LexiconDraft[]) => Promise<LexiconImportPreview>;
    save: (drafts: readonly LexiconDraft[]) => Promise<{ok: boolean; added: number; skipped: number; message?: string}>;
    onSaved?: (added: number) => void;
    onClose?: () => void;
    t?: (key: string, fallback: string) => string;
}

function el<T extends HTMLElement = HTMLElement>(doc: Document, tag: string, cls = "", text = ""): T {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node as T;
}

function splitAliases(value: string): string[] {
    return value.split(/[,，、]+/).map((item) => item.trim()).filter(Boolean);
}

function splitTags(value: string): string[] {
    return value.replace(/[#＃]/g, " ").split(/[,，、\s]+/).map((item) => item.trim()).filter(Boolean);
}

function normalizeShortcode(value: string): string {
    return value.replace(/^[:：]+/, "").trim();
}

function normalizeCategory(value: string, kind: "term" | "phrase"): string {
    const raw = value.trim();
    if (!raw) return buildLexiconCategory(kind);
    const parsed = parseLexiconCategory(raw);
    if (parsed && parsed.kind === kind) return raw;
    return buildLexiconCategory(kind, raw.replace(/^词库\/(词条|短语)\//, ""));
}

function csvRows(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"' && text[i + 1] === '"') {
                cell += '"';
                i += 1;
            } else if (ch === '"') {
                quoted = false;
            } else {
                cell += ch;
            }
        } else if (ch === '"') {
            quoted = true;
        } else if (ch === ",") {
            row.push(cell);
            cell = "";
        } else if (ch === "\n") {
            row.push(cell);
            rows.push(row);
            row = [];
            cell = "";
        } else if (ch !== "\r") {
            cell += ch;
        }
    }
    row.push(cell);
    if (row.some((item) => item.trim())) rows.push(row);
    return rows;
}

const CSV_HEADER_ALIASES: Record<"title" | "shortcode" | "aliases" | "category" | "body", readonly string[]> = {
    title: ["title", "标题"],
    shortcode: ["shortcode", "code", "简码"],
    aliases: ["aliases", "alias", "别名"],
    category: ["category", "分类"],
    body: ["body", "content", "正文", "内容"],
};

function looksLikeCsvHeader(cells: readonly string[]): boolean {
    const normalized = cells.map((cell) => cell.trim().toLowerCase());
    const matches = (names: readonly string[]) =>
        names.some((alias) => normalized.includes(alias.toLowerCase()));
    const matchedColumns = Object.values(CSV_HEADER_ALIASES).filter((aliases) => matches(aliases)).length;
    if (matchedColumns >= 3) return true;
    // 只有零星单元格碰巧叫“别名/正文”时不能误判成表头；标题列在首位且有第二个列名才算。
    return matches(CSV_HEADER_ALIASES.title) && matchedColumns >= 2;
}

export function parseLexiconImport(mode: LexiconImportMode, text: string): LexiconDraft[] {
    const source = String(text ?? "").replace(/\r\n/g, "\n").trim();
    if (!source) return [];
    if (mode === "csv") {
        const rows = csvRows(source);
        if (rows.length === 0) return [];
        // 无表头也能导入：只有首行确实像表头时才跳过它，避免静默丢掉第一条数据。
        const hasHeader = looksLikeCsvHeader(rows[0] ?? []);
        const header = hasHeader ? (rows[0] ?? []).map((item) => item.trim().toLowerCase()) : [];
        const dataRows = hasHeader ? rows.slice(1) : rows;
        if (dataRows.length === 0) return [];
        const idx = (name: keyof typeof CSV_HEADER_ALIASES, fallback: number) => {
            if (!hasHeader) return fallback;
            const aliases = CSV_HEADER_ALIASES[name].map((alias) => alias.toLowerCase());
            const found = header.findIndex((cell) => aliases.includes(cell));
            return found >= 0 ? found : fallback;
        };
        const titleIdx = idx("title", 0);
        const codeIdx = idx("shortcode", 1);
        const aliasIdx = idx("aliases", 2);
        const categoryIdx = idx("category", 3);
        const bodyIdx = idx("body", 4);
        return dataRows.map((row) => {
            const title = (row[titleIdx] || "").trim();
            const categoryRaw = (row[categoryIdx] || "").trim();
            // 分类里的 kind 是真源：CSV 没有独立类型列时，不能把“短语”强改成“词条”。
            const kind = parseLexiconCategory(categoryRaw)?.kind ?? "term";
            const category = normalizeCategory(categoryRaw, kind);
            return draftOf(title, row[codeIdx] || "", row[aliasIdx] || "", category, row[bodyIdx] || "", "", kind);
        }).filter((draft): draft is LexiconDraft => Boolean(draft));
    }
    if (mode === "markdown") {
        const drafts: LexiconDraft[] = [];
        const regex = /^##\s+(.+?)(?:\s+[:：]([A-Za-z0-9_-]{1,24}))?\s*$/gm;
        const matches = [...source.matchAll(regex)];
        matches.forEach((match, index) => {
            const start = (match.index ?? 0) + match[0].length;
            const end = index + 1 < matches.length ? matches[index + 1]?.index ?? source.length : source.length;
            const chunk = source.slice(start, end).trim();
            const lines = chunk.split("\n");
            const metaLine = lines[0]?.startsWith("分类:") ? lines.shift() ?? "" : "";
            const categoryMatch = metaLine.match(/分类:\s*([^·]+)/);
            const aliasMatch = metaLine.match(/别名:\s*([^·]+)/);
            const tagMatch = metaLine.match(/标签:\s*(.+)$/);
            const catRaw = categoryMatch?.[1]?.trim() ?? "";
            const parsed = parseLexiconCategory(catRaw);
            const kind = parsed?.kind ?? "term";
            const title = (match[1] ?? "").trim();
            const body = lines.join("\n").trim();
            const draft = draftOf(title, match[2] ?? "", aliasMatch?.[1] ?? "", normalizeCategory(catRaw, kind), body, tagMatch?.[1] ?? "", kind);
            if (draft) drafts.push(draft);
        });
        return drafts;
    }
    return source.split("\n").map((line) => line.trim()).filter(Boolean).filter((line) => !line.startsWith("#")).map((line) => {
        const parts = line.split("|").map((item) => item.trim());
        const titlePart = parts[0] || "";
        const codeMatch = titlePart.match(/^(.*)\s+[:：]\s*([A-Za-z0-9_-]{1,24})$/);
        const title = (codeMatch?.[1] ?? titlePart).trim();
        const code = codeMatch?.[2] ?? "";
        const aliases = parts[1] ?? "";
        const categoryRaw = parts[2] ?? "";
        const body = (parts[3] ?? "").replace(/\\\\n/g, "\\n");
        const kind = parseLexiconCategory(categoryRaw)?.kind ?? "term";
        return draftOf(title, code, aliases, normalizeCategory(categoryRaw, kind), body, "", kind);
    }).filter((draft): draft is LexiconDraft => Boolean(draft));
}

function draftOf(titleRaw: string, codeRaw: string, aliasesRaw: string, category: string, bodyRaw: string, tagsRaw: string, kind: "term" | "phrase"): LexiconDraft | null {
    const title = String(titleRaw ?? "").replace(/\s+/g, " ").trim();
    if (!title) return null;
    return {
        kind,
        title,
        shortcode: normalizeShortcode(codeRaw),
        aliases: splitAliases(aliasesRaw),
        category,
        tags: splitTags(tagsRaw),
        body: String(bodyRaw ?? "").trim() || "（待补充一句话释义）",
        status: "approved",
    };
}

export class LexiconImportDialog {
    private root: HTMLElement | null = null;
    private dialog: HTMLElement | null = null;
    private trap: FocusTrapInstance | null = null;
    private keyboardCleanup: (() => void) | null = null;
    private onKeydown: ((event: KeyboardEvent) => void) | null = null;
    private mode: LexiconImportMode = "lines";
    private text = "";
    private drafts: LexiconDraft[] = [];
    private preview: LexiconImportPreview | null = null;
    private error = "";
    private saving = false;

    constructor(private readonly deps: LexiconImportDialogDeps) {}

    open(): void {
        if (this.root) return;
        const doc = document;
        const overlay = el(doc, "div", "xlc-lexicon-modal xlc-dialog");
        overlay.setAttribute("role", "presentation");
        const dialog = el(doc, "div", "xlc-lexicon-dialog xlc-lexicon-import-dialog");
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("aria-modal", "true");
        dialog.setAttribute("aria-labelledby", "xlcLexiconImportTitle");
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
        this.trap = createFocusTrap(dialog, {restoreFocus: true, fallbackToContainer: true});
        this.trap.activate();
        this.render();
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

    private async reparse(): Promise<void> {
        this.error = "";
        this.drafts = parseLexiconImport(this.mode, this.text);
        if (this.drafts.length > 50) {
            this.error = `本次解析出 ${this.drafts.length} 条，单次最多 50 条；请分批粘贴。`;
            this.preview = null;
            this.render();
            return;
        }
        this.preview = this.drafts.length ? await this.deps.preview(this.drafts) : null;
        this.render();
    }

    private async recheck(): Promise<void> {
        this.error = "";
        if (!this.drafts.length) return;
        if (this.drafts.length > 50) {
            this.error = `本次解析出 ${this.drafts.length} 条，单次最多 50 条；请分批粘贴。`;
            this.preview = null;
            this.render();
            return;
        }
        this.preview = await this.deps.preview(this.drafts);
        this.render();
    }

    private render(): void {
        if (!this.dialog) return;
        const dialog = this.dialog;
        dialog.replaceChildren();
        const head = el(document, "div", "xlc-lexicon-modal-head");
        const titleWrap = el(document, "div", "xlc-lexicon-modal-title-wrap");
        titleWrap.appendChild(el(document, "div", "xlc-lexicon-modal-kicker", this.tr("lexiconImportKicker", "批量导入")));
        titleWrap.appendChild(el(document, "h3", "xlc-lexicon-modal-title", this.tr("lexiconImportTitle", "把一批词一次放进词库")));
        titleWrap.appendChild(el(document, "p", "xlc-lexicon-modal-sub", "先解析预览，只导入新增；冲突行会标出，不会覆盖已有词条。"));
        const close = el<HTMLButtonElement>(document, "button", "xlc-lexicon-modal-close", "✕");
        close.type = "button";
        close.setAttribute("aria-label", "关闭");
        close.addEventListener("click", () => this.close());
        head.append(titleWrap, close);
        dialog.appendChild(head);

        const body = el(document, "div", "xlc-lexicon-modal-body");
        const modeRow = el(document, "div", "xlc-lexicon-import-tabs");
        for (const [mode, label] of [["lines", "粘贴多行"], ["csv", "CSV"], ["markdown", "Markdown"]] as const) {
            const tab = el<HTMLButtonElement>(document, "button", "xlc-lexicon-import-tab" + (this.mode === mode ? " is-active" : ""), label);
            tab.type = "button";
            tab.addEventListener("click", () => {
                this.mode = mode;
                void this.reparse();
            });
            modeRow.appendChild(tab);
        }
        body.appendChild(modeRow);
        const area = el<HTMLTextAreaElement>(document, "textarea", "b3-text-field xlc-lexicon-import-text");
        area.rows = 7;
        area.value = this.text;
        area.placeholder = this.mode === "csv"
            ? "title,shortcode,aliases,category,body"
            : this.mode === "markdown"
                ? "## 工作复盘 :gzfp\n分类: 词库/词条/工作方法 · 别名: 复盘 · 标签: #术语#\n\n正文…"
                : "每行一条：标题 :简码 | 别名1,别名2 | 分类 | 正文";
        area.addEventListener("input", () => { this.text = area.value; });
        body.appendChild(area);
        const parseRow = el(document, "div", "xlc-lexicon-import-actions");
        const parseBtn = el<HTMLButtonElement>(document, "button", "xlc-lexicon-btn xlc-lexicon-btn--primary", "解析预览");
        parseBtn.type = "button";
        parseBtn.addEventListener("click", () => void this.reparse());
        parseRow.appendChild(parseBtn);
        if (this.preview) {
            parseRow.appendChild(el(document, "span", "xlc-lexicon-import-count",
                `共 ${this.drafts.length} 条 · 新增 ${this.preview.additions.length} · 重复/跳过 ${this.preview.skipped.length} · 冲突 ${this.preview.conflicts.length}`));
        }
        body.appendChild(parseRow);

        if (this.error) body.appendChild(el(document, "div", "xlc-lexicon-modal-error", this.error));
        if (this.drafts.length) {
            const table = el(document, "div", "xlc-lexicon-import-table");
            const headRow = el(document, "div", "xlc-lexicon-import-row is-head");
            headRow.append(el(document, "span", "", "标题"), el(document, "span", "", "简码"), el(document, "span", "", "分类"), el(document, "span", "", "状态"));
            table.appendChild(headRow);
            this.drafts.forEach((draft, index) => {
                const row = el(document, "div", "xlc-lexicon-import-row");
                const title = el<HTMLInputElement>(document, "input", "b3-text-field");
                title.value = draft.title;
                title.addEventListener("input", () => { const current = this.drafts[index]; if (current) this.drafts[index] = {...current, title: title.value}; });
                const code = el<HTMLInputElement>(document, "input", "b3-text-field");
                code.value = draft.shortcode || "";
                code.placeholder = "可留空";
                code.addEventListener("input", () => { const current = this.drafts[index]; if (current) this.drafts[index] = {...current, shortcode: code.value}; });
                row.append(title, code, el(document, "span", "xlc-lexicon-import-cat", draft.category));
                const skipped = this.preview?.skipped.find((item) => item.title === draft.title);
                const conflict = this.preview?.conflicts.find((item) => item.title === draft.title);
                row.appendChild(el(document, "span", "xlc-lexicon-import-state" + (skipped || conflict ? " is-warn" : " is-ok"),
                    conflict ? `冲突：${conflict.reason}` : skipped ? `跳过：${skipped.reason}` : "新增"));
                table.appendChild(row);
            });
            body.appendChild(table);
            body.appendChild(el(document, "p", "xlc-lexicon-import-hint", "改动标题或简码后点「重新检查」，会再次查重；默认只导入状态为「新增」的行。"));
            const recheck = el<HTMLButtonElement>(document, "button", "xlc-lexicon-btn", "重新检查");
            recheck.type = "button";
            recheck.addEventListener("click", () => { void this.recheck(); });
            body.appendChild(recheck);
        }
        dialog.appendChild(body);

        const foot = el(document, "div", "xlc-lexicon-modal-foot");
        const info = el(document, "span", "xlc-lexicon-foot-info", "单次最多 50 条；写入前会再次校验文档指纹。");
        const cancel = el<HTMLButtonElement>(document, "button", "xlc-lexicon-btn", "取消");
        cancel.type = "button";
        cancel.addEventListener("click", () => this.close());
        const confirm = el<HTMLButtonElement>(document, "button", "xlc-lexicon-btn xlc-lexicon-btn--primary", "仅导入新增");
        confirm.type = "button";
        confirm.disabled = this.saving || this.drafts.length === 0 || this.drafts.length > 50;
        confirm.addEventListener("click", async () => {
            if (this.saving || this.drafts.length === 0) return;
            this.saving = true;
            confirm.disabled = true;
            confirm.textContent = "正在检查…";
            try {
                const latest = await this.deps.preview(this.drafts);
                if (latest.additions.length === 0) {
                    this.error = latest.message || "没有可导入的新增行；请修改冲突项后重试。";
                    this.saving = false;
                    this.render();
                    return;
                }
                confirm.textContent = "正在追加…";
                const result = await this.deps.save(latest.additions);
                if (!result.ok) {
                    this.error = result.message || "导入失败，请检查重复项或稍后重试。";
                    this.saving = false;
                    this.render();
                    return;
                }
                this.deps.onSaved?.(result.added);
                this.close();
            } catch (err) {
                this.error = toErrorMessage(err);
                this.saving = false;
                this.render();
            }
        });
        foot.append(info, cancel, confirm);
        dialog.appendChild(foot);
    }
}




