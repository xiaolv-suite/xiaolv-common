/** Convert any JavaScript thrown value into stable user-visible text. */
export function toErrorMessage(error: unknown, fallback = "Unknown error"): string {
    try {
        if (error instanceof Error) return error.message || error.name || fallback;
        if (typeof error === "string") return error || fallback;
        if (error && typeof error === "object") {
            let message: unknown;
            try {
                message = (error as {message?: unknown}).message;
            } catch {
                // A throwing getter is still a valid thrown value.
            }
            if (typeof message === "string" && message) return message;
            try {
                const serialized = JSON.stringify(error);
                if (serialized) return serialized;
            } catch {
                // Fall through to String() for circular or hostile objects.
            }
        }
        const text = String(error);
        return text || fallback;
    } catch {
        // Proxies can throw during instanceof, property access, serialization,
        // or coercion. The error path must never hide the original operation.
        return fallback;
    }
}

/** Read optional metadata from a thrown value without trusting getters/proxies. */
export function getErrorProperty(error: unknown, key: string): unknown {
    try {
        if (!error || (typeof error !== "object" && typeof error !== "function")) return undefined;
        return (error as Record<string, unknown>)[key];
    } catch {
        return undefined;
    }
}

/** Map AiUnavailableError reasons to localized user guidance without pulling service dependencies. */
export function formatAiError(
    error: unknown,
    t: (key: string, ...args: string[]) => string,
    maxContentChars = 4000,
): string {
    const name = getErrorProperty(error, "name");
    const code = getErrorProperty(error, "code");
    if (name === "LvAiPolicyBlockedError" || code === "LV_AI_POLICY_BLOCKED") {
        return toErrorMessage(error, t("aiDisabled"));
    }
    if (name === "AiUnavailableError") {
        const reason = getErrorProperty(error, "reason");
        switch (reason) {
            case "disabled": return t("aiDisabled");
            case "not-configured": return t("aiNotConfigured");
            case "empty-response": return t("aiEmpty");
            case "parse": return t("aiParseFailed");
            case "timeout": return t("aiTimeout");
            case "content-not-allowed": return t("aiContentNotAllowed");
            case "content-too-long": return t("aiContentTooLong", String(maxContentChars));
            case "transport": return t("aiTransport");
            case "cancelled": return t("aiCancelled");
        }
    }
    return toErrorMessage(error, t("aiTransport"));
}

/**
 * 将内核或网络底层异常脱敏转写为面向终端用户的友好中文提示：
 * 剥离 `/api/...` 路由、`kernel error on ...`、`code=-1 msg=...` 等内部实现细节。
 */
export function formatKernelErrorForUser(error: unknown, fallback = "操作未完成，请稍后重试"): string {
    const raw = toErrorMessage(error, "").trim();
    const kind = String(getErrorProperty(error, "kind") ?? "");
    const name = String(getErrorProperty(error, "name") ?? "");
    const lower = raw.toLowerCase();

    if (
        raw.includes("正在应用同步改动")
        || raw.includes("同步过程中")
        || raw.includes("同步中止")
        || raw.includes("正在同步")
        || lower.includes("database is locked")
        || lower.includes("resource locked")
        || lower.includes("file is locked")
        || lower.includes("busy")
    ) {
        return "思源正在同步数据，请稍后重试";
    }
    if (kind === "cancelled" || name === "KernelCancelledError" || name === "AbortError" || lower.includes("cancelled") || lower.includes("aborted")) {
        return "已取消操作";
    }
    if (kind === "timeout" || name === "KernelTimeoutError" || lower.includes("timed out") || lower.includes("timeout")) {
        return "请求超时，请稍后重试";
    }
    if (kind === "auth") {
        return "鉴权已失效，请检查思源连接状态";
    }
    if (kind === "permission" || raw.includes("只读") || lower.includes("readonly") || lower.includes("read-only")) {
        return "当前无写入权限，请确认未处于只读模式";
    }
    if (kind === "network" || lower.includes("network") || lower.includes("fetch") || lower.includes("econnrefused") || lower.includes("offline")) {
        return "无法连接思源服务，请确认思源正在运行后重试";
    }

    const cleaned = raw
        .replace(/\[?\/api\/[a-zA-Z0-9_/-]+\]?/g, "")
        .replace(/kernel\s+error\s*(on)?\s*:?/gi, "")
        .replace(/\(?(?:code|status)\s*[=：:]\s*-?\d+\)?/gi, "")
        .replace(/\bmsg\s*[=：:]\s*/gi, "")
        .replace(/^[:：\-\s]+|[:：\-\s]+$/g, "")
        .trim();

    if (!cleaned || /^[\x00-\x7F]+$/.test(cleaned)) {
        return fallback;
    }
    return cleaned;
}
