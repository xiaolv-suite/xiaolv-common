import type {ItemType} from "./item";

// 会话级捕获草稿状态模型
export interface CaptureDraft {
    content: string;
    title?: string;
    itemType?: string;
    type?: ItemType;
    alias?: string;
    shortcode?: string;
    tags?: string;
    category?: string;
    /** 未确认写入的幂等键：恢复草稿再试时沿用，先回查已写块，避免重复创建。 */
    writeKey?: string;
}

let sessionDraftInstance: CaptureDraft | null = null;

export function getSessionDraft(): CaptureDraft | null {
    return sessionDraftInstance;
}

export function setSessionDraft(draft: CaptureDraft | null): void {
    sessionDraftInstance = draft;
}
