/** 变量记忆隐私过滤（T-P1-04）：仅排除密码/密钥/Token/验证码；普通电话姓名保持既有记忆能力。 */
const SENSITIVE_LABEL = /(?:密码|口令|密钥|私钥|令牌|验证码|pass(?:word|wd)|pwd|secret|token|api[-_ ]?key|private[-_ ]?key|otp)/i;
const SENSITIVE_VALUE = /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk|ghp|gho|ghu|github_pat|xox[baprs])[-_][A-Za-z0-9_-]{12,}|\bAKIA[0-9A-Z]{16}\b)/;
export function isSensitiveVariableLabel(label: string): boolean {
    return SENSITIVE_LABEL.test(label ?? "");
}
export function isSensitiveVariableValue(value: string): boolean {
    return SENSITIVE_VALUE.test(value ?? "");
}
