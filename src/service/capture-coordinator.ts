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

export interface CaptureCoordinatorDeps {
    library: LibraryService;
    host: HostBridge;
    notify?: (kind: "info" | "error", message: string) => void;
    onItemCreated?: (item: CommonItem) => void;
}

export class CaptureCoordinator implements IDisposable {
    private readonly library: LibraryService;
    private readonly host: HostBridge;
    private readonly notify?: (kind: "info" | "error", message: string) => void;
    private readonly onItemCreated?: (item: CommonItem) => void;

    private sessionDraft: CaptureDraft | null = null;
    private activeCaptures = new Set<string>();
    private disposed = false;

    constructor(deps: CaptureCoordinatorDeps) {
        this.library = deps.library;
        this.host = deps.host;
        this.notify = deps.notify;
        this.onItemCreated = deps.onItemCreated;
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

    public dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.activeCaptures.clear();
    }
}

