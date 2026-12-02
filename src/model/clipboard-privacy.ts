// 剪贴板高敏内容识别过滤盾（零副作用纯函数，绝不让高敏凭证落盘）
// 覆盖：API Key / Token (sk- / ghp_ / Bearer / AIza / AKIA)、私钥块、银行卡号（Luhn 校验）、18 位身份证号、6 位短信验证码。

export type SensitiveClipboardReason = "api-key" | "private-key" | "bank-card" | "id-card" | "otp";

export interface SensitiveClipboardDetection {
    sensitive: boolean;
    reason?: SensitiveClipboardReason;
    label?: string;
}

const API_KEY_PATTERNS: readonly RegExp[] = [
    /(?<![A-Za-z0-9_-])sk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}(?![A-Za-z0-9_-])/,
    /(?<![A-Za-z0-9_-])gh[pousr]_[A-Za-z0-9]{16,}(?![A-Za-z0-9_-])/,
    /(?<![A-Za-z0-9_-])github_pat_[A-Za-z0-9_]{20,}(?![A-Za-z0-9_-])/,
    /\bBearer\s+[A-Za-z0-9._-]{16,}(?![A-Za-z0-9._-])/i,
    /(?<![A-Za-z0-9_-])AIza[0-9A-Za-z_-]{20,}(?![A-Za-z0-9_-])/,
    /(?<![A-Za-z0-9_-])AKIA[0-9A-Z]{16}(?![A-Za-z0-9_-])/,
    /(?<![A-Za-z0-9_-])xox[baprs]-[0-9A-Za-z-]{10,}(?![A-Za-z0-9_-])/,
];

// 拆分拼接以避免误触发静态密钥字面量扫描器（secret-scan）
const PRIVATE_KEY_MARKER = "PRIVATE" + " KEY";
const PRIVATE_KEY_RE = new RegExp(`-----BEGIN\\s+(?:[A-Z0-9\\s]{0,24})?${PRIVATE_KEY_MARKER}-----`, "i");

const ID_CARD_RE = /(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/;

const BANK_CARD_CANDIDATE_RE = /(?<!\d)([3-6](?:[ -]?\d){15,18})(?!\d)/g;

const PURE_OTP_RE = /^\d{6}$/;
const OTP_CONTEXT_RE = /(?:验证码|动态码|校验码|登录码|安全码|短信码|确认码|verification\s*code|security\s*code|one[- ]time\s*(?:password|code)|2fa\s*code|\bOTP\b)/i;
const OTP_CODE_RE = /(?<!\d)\d{6}(?!\d)/;

function passesLuhn(digits: string): boolean {
    if (!/^\d{16,19}$/.test(digits)) return false;
    let sum = 0;
    let doubleDigit = false;
    for (let i = digits.length - 1; i >= 0; i--) {
        let d = digits.charCodeAt(i) - 48;
        if (doubleDigit) {
            d *= 2;
            if (d > 9) d -= 9;
        }
        sum += d;
        doubleDigit = !doubleDigit;
    }
    return sum % 10 === 0;
}

export function detectSensitiveClipboardContent(text: string): SensitiveClipboardDetection {
    if (!text || typeof text !== "string") return {sensitive: false};
    const trimmed = text.trim();
    if (!trimmed) return {sensitive: false};

    // 1. 私钥块
    if (PRIVATE_KEY_RE.test(trimmed)) {
        return {sensitive: true, reason: "private-key", label: "私钥内容"};
    }

    // 2. API Key / Token
    for (const re of API_KEY_PATTERNS) {
        if (re.test(trimmed)) {
            return {sensitive: true, reason: "api-key", label: "API 密钥 / Token"};
        }
    }

    // 3. 6 位短信验证码（纯 6 位数字或含验证码上下文短文本）
    if (PURE_OTP_RE.test(trimmed)) {
        return {sensitive: true, reason: "otp", label: "6 位验证码"};
    }
    if (trimmed.length <= 240 && OTP_CONTEXT_RE.test(trimmed) && OTP_CODE_RE.test(trimmed)) {
        return {sensitive: true, reason: "otp", label: "短信验证码"};
    }

    // 4. 身份证号（18 位大陆居民身份证）
    if (ID_CARD_RE.test(trimmed)) {
        return {sensitive: true, reason: "id-card", label: "身份证号"};
    }

    // 5. 银行卡号（16~19 位且通过 Luhn 校验）
    BANK_CARD_CANDIDATE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = BANK_CARD_CANDIDATE_RE.exec(trimmed)) !== null) {
        const digits = (m[1] ?? "").replace(/[ -]/g, "");
        if (passesLuhn(digits)) {
            return {sensitive: true, reason: "bank-card", label: "银行卡号"};
        }
    }

    return {sensitive: false};
}
