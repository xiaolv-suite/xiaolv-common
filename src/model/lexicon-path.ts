/** 把思源 HPath `/笔记本/个人词库` 显示为 `笔记本 / 个人词库`。 */
export function formatLexiconDocPath(hpath: string): string {
    return String(hpath ?? "")
        .split("/")
        .map((part) => part.trim())
        .filter(Boolean)
        .join(" / ");
}
