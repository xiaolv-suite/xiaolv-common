// 共享 lv-pinyin 引擎适配层（T-W2-17）：
// 引擎与紧凑字典来自 lv-kit 投射（src/libs/core/lv-pinyin.ts + public/asset/pinyin-dict.json），
// 本仓不再内置 tiny-pinyin。保留既有导出（POLYPHONE_PHRASES / extractCharPinyins /
// findPinyinMatches / createTinyPinyinAdapter）与降级语义：字典加载失败/超时/不支持时退回 noop。
import {createNoopPinyinAdapter, PinyinAdapter, PinyinAnnotation} from "./pinyin";

export interface CharPinyinInfo {
    char: string;
    py: string;
    initial: string;
    index: number;
}

interface LvPinyinKit {
    PINYIN_ANNOTATE_MAX_CHARS: number;
    PINYIN_POLYPHONE_PHRASES: Readonly<Record<string, readonly string[]>>;
    annotatePinyin(text: string, maxChars?: number): PinyinAnnotation | null;
    extractCharPinyins(text: string, maxChars?: number, options?: {cjkOnly?: boolean}): CharPinyinInfo[];
    findPinyinMatches(text: string, rawToken: string): Array<[number, number]>;
    pinyinReady(): boolean;
    setPinyinDict(input: unknown): void;
}

// 共享 kit 文件由 sync-kit 投射且不参与本仓严格 tsc（含 noUncheckedIndexedAccess 竞合），
// 通过 CJS require 静态依赖引入，webpack/esbuild 仍按字面量解析并打进同一 chunk。
declare const require: (id: string) => unknown;
const lvPinyin = require("../libs/core/lv-pinyin") as LvPinyinKit;

const {
    PINYIN_ANNOTATE_MAX_CHARS,
    PINYIN_POLYPHONE_PHRASES,
    annotatePinyin,
    extractCharPinyins: kitExtractCharPinyins,
    findPinyinMatches: kitFindPinyinMatches,
    pinyinReady,
    setPinyinDict,
} = lvPinyin;

export {pinyinReady, setPinyinDict};

/** 兼容旧导出：高频多音词表（沿用 kit 唯一事实源） */
export const POLYPHONE_PHRASES = PINYIN_POLYPHONE_PHRASES;

export const PINYIN_DICT_PATH = "/plugins/xiaolv-common/asset/pinyin-dict.json";
export const PINYIN_FETCH_TIMEOUT_MS = 8000;

/** 词组优先的字符级拼音提取（与 kit 共享实现；maxChars 截断） */
export function extractCharPinyins(
    text: string,
    maxChars = 0,
    options?: {cjkOnly?: boolean},
): CharPinyinInfo[] {
    return kitExtractCharPinyins(text, maxChars, options);
}

/** 拼音检索汉字物理区间定位（与 kit 共享实现） */
export function findPinyinMatches(text: string, rawToken: string): Array<[number, number]> {
    return kitFindPinyinMatches(text, rawToken);
}

/** 共享 lv-pinyin 适配器：全拼/首字母注解；字典未就绪时返回 noop（降级） */
export function createLvPinyinAdapter(): PinyinAdapter {
    if (!pinyinReady()) {
        return createNoopPinyinAdapter();
    }
    return {
        capabilities: {initials: true, fullPinyin: true},
        expand(query: string): string[] {
            const q = query.trim();
            return q ? [q] : [];
        },
        annotate(text: {title: string; alias: string}): PinyinAnnotation | null {
            const combined = `${text.alias || ""}${text.title || ""}`;
            if (!combined) return null;
            // 索引期跳过非汉字（R5 契约），只为汉字生成 py/pyi
            const annotation = annotatePinyin(combined, PINYIN_ANNOTATE_MAX_CHARS);
            if (!annotation) return null;
            return {py: annotation.py, pyi: annotation.pyi};
        },
    };
}

/** 兼容旧导出名（原 tiny-pinyin 适配器工厂） */
export const createTinyPinyinAdapter = createLvPinyinAdapter;

let dictLoadPromise: Promise<boolean> | null = null;

/** 拉取并注入插件公共资产 asset/pinyin-dict.json；单例 Promise，失败/超时静默降级 */
export function ensurePinyinDict(): Promise<boolean> {
    if (pinyinReady()) return Promise.resolve(true);
    if (dictLoadPromise) return dictLoadPromise;
    const load = (async (): Promise<boolean> => {
        try {
            if (typeof fetch !== "function" || typeof location === "undefined") return false;
            const url = `${location.origin}${PINYIN_DICT_PATH}`;
            const controller = typeof AbortController === "function" ? new AbortController() : null;
            const timer = controller
                ? setTimeout(() => controller.abort(), PINYIN_FETCH_TIMEOUT_MS)
                : null;
            try {
                const response = await fetch(url, controller ? {signal: controller.signal} : undefined);
                if (!response || !response.ok) return false;
                const data = await response.json();
                setPinyinDict(data);
                return pinyinReady();
            } finally {
                if (timer !== null) clearTimeout(timer);
            }
        } catch {
            setPinyinDict(null);
            return false;
        }
    })();
    dictLoadPromise = load.then((ok) => {
        if (!ok) dictLoadPromise = null;
        return ok;
    });
    return dictLoadPromise;
}

/** 测试/重载用：清空加载缓存（不动已注入字典） */
export function resetPinyinDictLoader(): void {
    dictLoadPromise = null;
}
