// 捕获流程协调器（CaptureCoordinator）
// 统筹选区内容准备、当前块/文档内容获取、草稿状态暂存与保存入库流程。
import {LibraryService, NewItemInput, Receipt} from "./library";
import {HostBridge} from "./commands";
import {CommonItem, ItemType, inferTypeFromText} from "../model/item";
import {IDisposable} from "../model/disposer";

export interface CaptureDraft {
    content: string;
    title?: string;
    alias?: string;
    shortcode?: string;
    tags?: string;
    category?: string;
    type?: ItemType;
}

export type CaptureDialogProvider = () => {
    saveSelection(): Promise<void>;
    captureFromClipboard(): Promise<void>;
    quickCaptureFromClipboard(): Promise<void>;
    newManual(titleCandidate?: string): void;
    newWithContent(content: string, options?: {title?: string; sourceType?: any}): void;
    captureBlockRef(blockId: string, refText: string, docId?: string | null): void;
    captureBlocksById(blockIds: readonly string[], docId?: string | null): Promise<void>;
    captureImage(assetPath: string, altText: string): void;
    captureLink(href: string, text: string): void;
    captureCurrentBlock(): Promise<void>;
    captureCurrentDoc(): Promise<void>;
    captureOmniWithForm(entry: any): void;
    destroy(): void;
};

export interface CaptureCoordinatorDeps {
    library: LibraryService;
    host: HostBridge;
    notify?: (kind: "info" | "error", message: string) => void;
    onItemCreated?: (item: CommonItem) => void;
    dialogProvider?: CaptureDialogProvider;
}

export class CaptureCoordinator implements IDisposable {
    private readonly library: LibraryService;
    private readonly host: HostBridge;
    private readonly notify?: (kind: "info" | "error", message: string) => void;
    private readonly onItemCreated?: (item: CommonItem) => void;
    private dialogProvider?: CaptureDialogProvider;

    private sessionDraft: CaptureDraft | null = null;
    private activeCaptures = new Set<string>();
    private disposed = false;

    constructor(deps: CaptureCoordinatorDeps) {
        this.library = deps.library;
        this.host = deps.host;
        this.notify = deps.notify;
        this.onItemCreated = deps.onItemCreated;
        this.dialogProvider = deps.dialogProvider;
    }

    public setDialogProvider(provider: CaptureDialogProvider): void {
        this.dialogProvider = provider;
    }

    public getDraft(): CaptureDraft | null {
        return this.sessionDraft;
    }

    public setDraft(draft: CaptureDraft | null): void {
        this.sessionDraft = draft;
    }

    public clearDraft(): void {
        this.sessionDraft = null;
    }

    /**
     * 校验并准备选区保存内容。
     */
    public prepareSelectionContent(): {ok: boolean; text?: string; blockId?: string | null; error?: string} {
        const selInfo = this.host.getSelectionInfo();
        const text = selInfo.text || this.host.getSelectionText();
        if (!text || !text.trim()) {
            this.notify?.("info", "请先在编辑器中划选内容");
            return {ok: false, error: "empty-selection"};
        }
        return {ok: true, text: text.trim(), blockId: selInfo.blockId};
    }

    /**
     * 推断给定文本的最佳条目类型。
     */
    public inferItemType(text: string): ItemType {
        return inferTypeFromText(text);
    }

    /**
     * 提交新建条目到常用库。
     */
    public async saveItem(input: NewItemInput): Promise<Receipt<{item: CommonItem}>> {
        const result = await this.library.createItem(input);
        if (result.ok && this.onItemCreated) {
            this.onItemCreated(result.data.item);
        }
        return result;
    }

    public isCaptureBusy(opKey: string): boolean {
        return this.activeCaptures.has(opKey);
    }

    public beginCapture(opKey: string): boolean {
        if (this.activeCaptures.has(opKey)) return false;
        this.activeCaptures.add(opKey);
        return true;
    }

    public finishCapture(opKey: string): void {
        this.activeCaptures.delete(opKey);
    }

    // ---- 生产业务路径接线 ----

    public async saveSelection(): Promise<void> {
        if (this.disposed) return;
        if (this.dialogProvider) {
            return this.dialogProvider().saveSelection();
        }
    }

    public async captureFromClipboard(): Promise<void> {
        if (this.disposed) return;
        if (this.dialogProvider) {
            return this.dialogProvider().captureFromClipboard();
        }
    }

    public async quickCaptureFromClipboard(): Promise<void> {
        if (this.disposed) return;
        if (this.dialogProvider) {
            return this.dialogProvider().quickCaptureFromClipboard();
        }
    }

    public newManual(titleCandidate?: string): void {
        if (this.disposed) return;
        if (this.dialogProvider) {
            this.dialogProvider().newManual(titleCandidate);
        }
    }

    public newWithContent(content: string, options?: {title?: string; sourceType?: any}): void {
        if (this.disposed) return;
        if (this.dialogProvider) {
            this.dialogProvider().newWithContent(content, options);
        }
    }

    public async captureCurrentBlock(): Promise<void> {
        if (this.disposed) return;
        if (this.dialogProvider) {
            return this.dialogProvider().captureCurrentBlock();
        }
    }

    public async captureCurrentDoc(): Promise<void> {
        if (this.disposed) return;
        if (this.dialogProvider) {
            return this.dialogProvider().captureCurrentDoc();
        }
    }

    public async captureBlocksById(blockIds: readonly string[], docId?: string | null): Promise<void> {
        if (this.disposed) return;
        if (this.dialogProvider) {
            return this.dialogProvider().captureBlocksById(blockIds, docId);
        }
    }

    public captureBlockRef(blockId: string, refText: string, docId?: string | null): void {
        if (this.disposed) return;
        if (this.dialogProvider) {
            this.dialogProvider().captureBlockRef(blockId, refText, docId);
        }
    }

    public captureLink(href: string, text: string): void {
        if (this.disposed) return;
        if (this.dialogProvider) {
            this.dialogProvider().captureLink(href, text);
        }
    }

    public captureImage(assetPath: string, altText: string): void {
        if (this.disposed) return;
        if (this.dialogProvider) {
            this.dialogProvider().captureImage(assetPath, altText);
        }
    }

    public captureOmniWithForm(entry: any): void {
        if (this.disposed) return;
        if (this.dialogProvider) {
            this.dialogProvider().captureOmniWithForm(entry);
        }
    }

    public dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.activeCaptures.clear();
        if (this.dialogProvider) {
            try {
                this.dialogProvider().destroy();
            } catch {
                // ignore
            }
        }
    }
}
