// i18n 字面量扫描与「只降不增」基线门禁（topic#158 WP4）。
//
// 扫描用户可见层 src/ui、src/service、src/index.ts 的 .ts/.tsx 源文件中的
// 中文字符串/模板字面量，按文件计数并对比基线快照
// tests/fixtures/i18n-literals-baseline.json：
//   - 当前任一文件计数 > 基线（含基线中不存在的新文件 > 0）即失败；
//   - 当前总数 > 基线上限也失败；
//   - 只降不增：允许下降（建议同时用 --write-baseline 下调基线并审阅提交）。
//
// 词法口径（不使用正则逐行猜字符串；自实现轻量 TS/JS 词法扫描，无外部依赖）：
//   - 跳过 // 行注释、/* * / 块注释、JSDoc、正则字面量；
//   - 跳过 console.*(...) 调用实参内的字面量（日志/诊断输出，含嵌套表达式）；
//   - 跳过以 http(s)://、ws(s)://、ftp://、file://、mailto: 开头的完整 URL 字面量；
//   - 仅统计含汉字（\u3400-\u4dbf / \u4e00-\u9fff）的 '...'、"..."、`...` 字面量；
//     纯符号/数字/ASCII/emoji 字面量自然不计；模板字面量静态片段含汉字计 1 次，
//     模板 ${...} 表达式内的独立字符串字面量按独立节点分别判断；
//   - 仅扫 src/ui、src/service、src/index.ts；跳过 *.test.ts / *.spec.ts、tests/、
//     __tests__/、fixtures/；共享 kit src/libs、模型/内核层 src/model、src/kernel 不计。
//
// 用法：
//   node scripts/check-i18n-literals.cjs            # 门禁（超基线退出 1）
//   node scripts/check-i18n-literals.cjs --json     # 机器可读结果
//   node scripts/check-i18n-literals.cjs --list     # 列出当前命中（文件:行 + 片段）
//   node scripts/check-i18n-literals.cjs --write-baseline  # 写/下调基线快照
//   node scripts/check-i18n-literals.cjs --baseline <file> --root <dir>  # 测试/调试
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const SCHEMA_VERSION = 1;
const DEFAULT_BASELINE_REL = "tests/fixtures/i18n-literals-baseline.json";
const SCAN_ROOTS = ["src/ui", "src/service", "src/index.ts"];
const SOURCE_EXT_RE = /\.(?:ts|tsx)$/;
const TEST_PATH_RE = /(?:^|\/)(?:__tests__|tests?|fixtures)\//;
const TEST_FILE_RE = /\.(?:test|spec)\.(?:ts|tsx)$/;
const HAN_RE = /[\u3400-\u4dbf\u4e00-\u9fff]/;
const URL_RE = /^(?:https?|wss?|ftp|file):\/\/|^mailto:/i;
const EXEMPT_RULES = [
    "comments: line/block/JSDoc comments are skipped by the lexer",
    "console: literals inside console.*(...) call arguments are skipped as logs/diagnostics",
    "url: complete URL literals (http(s)://, ws(s)://, ftp://, file://, mailto:) are skipped",
    "non-han: only string/template literals containing Han (\\u3400-\\u4dbf, \\u4e00-\\u9fff) are counted; bare symbols/numbers/ASCII/emoji are not",
    "scope: only src/ui, src/service, src/index.ts .ts/.tsx; shared src/libs, src/model, src/kernel and test/fixture paths are not scanned",
    "regex: regular-expression literals are skipped and never treated as string literals",
];
const KEYWORDS_BEFORE_REGEX = new Set([
    "return", "throw", "case", "else", "do", "in", "of", "typeof", "void",
    "delete", "new", "yield", "await", "instanceof",
]);
const PUNCT_BEFORE_REGEX = new Set([
    "(", "[", "{", ",", ";", ":", "=", "!", "?", "&&", "||", "??", "+", "-",
    "*", "%", "<", ">", "&", "|", "^", "~", "=>",
]);

function walkFiles(dir, out) {
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === "node_modules" || entry.name === ".git") continue;
            walkFiles(full, out);
        } else if (SOURCE_EXT_RE.test(entry.name)) {
            out.push(full);
        }
    }
}

function collectSourceFiles(root, roots = SCAN_ROOTS) {
    const out = [];
    const base = path.resolve(root);
    for (const relRoot of roots) {
        const full = path.join(base, relRoot);
        if (!fs.existsSync(full)) continue;
        const stat = fs.statSync(full);
        if (stat.isDirectory()) walkFiles(full, out);
        else if (stat.isFile() && SOURCE_EXT_RE.test(full)) out.push(full);
    }
    const unique = [...new Set(out)].map((f) => {
        const rel = path.relative(base, f).split(path.sep).join("/");
        return {full: f, rel};
    });
    unique.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
    return unique.filter((item) => !TEST_PATH_RE.test(item.rel) && !TEST_FILE_RE.test(item.rel));
}

/**
 * Scan one TS/TSX source text with a small state-machine lexer.
 * Returns {file, count, occurrences:[{line, kind, text}]}.
 */
function scanSource(source, relPath = "<source>") {
    const occurrences = [];
    let i = 0;
    let line = 1;
    let prevTokens = [];
    const parenStack = [];
    let consoleDepth = 0;

    function pushToken(token) {
        prevTokens.push(token);
        if (prevTokens.length > 16) prevTokens.shift();
    }

    function isConsoleCall() {
        const n = prevTokens.length;
        if (n >= 3 && prevTokens[n - 3] === "console" && (prevTokens[n - 2] === "." || prevTokens[n - 2] === "?.")) {
            return true;
        }
        // console["log"](...) / console['warn'](...)
        if (n >= 4 && prevTokens[n - 4] === "console" && prevTokens[n - 3] === "[" && prevTokens[n - 2] === "LITERAL" && prevTokens[n - 1] === "]") {
            return true;
        }
        return false;
    }

    function recordLiteral(kind, text, startLine) {
        if (consoleDepth > 0) return;
        if (!HAN_RE.test(text)) return;
        if (URL_RE.test(text.trim())) return;
        occurrences.push({
            line: startLine,
            kind,
            text: text.replace(/\s+/g, " ").trim().slice(0, 90),
        });
    }

    function parseQuoted() {
        const quote = source[i];
        const startLine = line;
        i += 1;
        let content = "";
        while (i < source.length) {
            const ch = source[i];
            if (ch === "\\") {
                if (i + 1 < source.length) {
                    const next = source[i + 1];
                    if (next === "\n") line += 1;
                    else content += next;
                    i += 2;
                } else {
                    i += 1;
                }
                continue;
            }
            if (ch === quote) {
                i += 1;
                break;
            }
            if (ch === "\n") line += 1;
            content += ch;
            i += 1;
        }
        pushToken("LITERAL");
        recordLiteral("string", content, startLine);
    }

    function parseRegex() {
        let j = i + 1;
        let inClass = false;
        while (j < source.length) {
            const ch = source[j];
            if (ch === "\\") {
                j += 2;
                continue;
            }
            if (ch === "\n") return false;
            if (ch === "[") inClass = true;
            else if (ch === "]") inClass = false;
            else if (ch === "/" && !inClass) {
                j += 1;
                while (j < source.length && /[a-z]/i.test(source[j])) j += 1;
                i = j;
                pushToken("REGEX");
                return true;
            }
            j += 1;
        }
        return false;
    }

    function canStartRegex() {
        if (prevTokens.length === 0) return true;
        const last = prevTokens[prevTokens.length - 1];
        return PUNCT_BEFORE_REGEX.has(last) || KEYWORDS_BEFORE_REGEX.has(last);
    }

    function parseTemplate() {
        const startLine = line;
        i += 1;
        let content = "";
        while (i < source.length) {
            const ch = source[i];
            if (ch === "\\") {
                if (i + 1 < source.length) {
                    const next = source[i + 1];
                    if (next === "\n") line += 1;
                    else content += next;
                    i += 2;
                } else {
                    i += 1;
                }
                continue;
            }
            if (ch === "`") {
                i += 1;
                break;
            }
            if (ch === "$" && source[i + 1] === "{") {
                i += 2;
                scanCode(true);
                continue;
            }
            if (ch === "\n") line += 1;
            content += ch;
            i += 1;
        }
        pushToken("LITERAL");
        recordLiteral("template", content, startLine);
    }

    function scanCode(stopOnBrace) {
        let braceDepth = 0;
        while (i < source.length) {
            const ch = source[i];
            if (ch === "\n") {
                line += 1;
                i += 1;
                continue;
            }
            if (ch === " " || ch === "\t" || ch === "\r") {
                i += 1;
                continue;
            }
            if (ch === "/" && source[i + 1] === "/") {
                while (i < source.length && source[i] !== "\n") i += 1;
                continue;
            }
            if (ch === "/" && source[i + 1] === "*") {
                i += 2;
                while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
                    if (source[i] === "\n") line += 1;
                    i += 1;
                }
                i += 2;
                continue;
            }
            if (ch === "/" && canStartRegex() && parseRegex()) continue;
            if (ch === "'" || ch === "\"") {
                parseQuoted();
                continue;
            }
            if (ch === "`") {
                parseTemplate();
                continue;
            }
            if (/[A-Za-z_$]/.test(ch)) {
                let j = i + 1;
                while (j < source.length && /[A-Za-z0-9_$]/.test(source[j])) j += 1;
                pushToken(source.slice(i, j));
                i = j;
                continue;
            }
            if (/[0-9]/.test(ch)) {
                let j = i + 1;
                while (j < source.length && /[0-9A-Za-z_.]/.test(source[j])) j += 1;
                pushToken("NUMBER");
                i = j;
                continue;
            }
            const two = source.slice(i, i + 2);
            if (two === "?." || two === "=>" || two === "&&" || two === "||" || two === "??") {
                pushToken(two);
                i += 2;
                continue;
            }
            if (ch === "(") {
                const isConsole = isConsoleCall();
                parenStack.push({isConsole});
                if (isConsole) consoleDepth += 1;
                pushToken("(");
                i += 1;
                continue;
            }
            if (ch === ")") {
                const frame = parenStack.pop();
                if (frame && frame.isConsole) consoleDepth = Math.max(0, consoleDepth - 1);
                pushToken(")");
                i += 1;
                continue;
            }
            if (ch === "{") {
                braceDepth += 1;
                pushToken("{");
                i += 1;
                continue;
            }
            if (ch === "}") {
                if (stopOnBrace && braceDepth === 0) {
                    i += 1;
                    return;
                }
                if (braceDepth > 0) braceDepth -= 1;
                pushToken("}");
                i += 1;
                continue;
            }
            pushToken(ch);
            i += 1;
        }
    }

    scanCode(false);
    return {file: relPath, count: occurrences.length, occurrences};
}

function scanRepository(root, roots = SCAN_ROOTS) {
    const base = path.resolve(root);
    const files = collectSourceFiles(base, roots);
    const perFile = {};
    const occurrences = [];
    let total = 0;
    for (const {full, rel} of files) {
        const info = scanSource(fs.readFileSync(full, "utf8"), rel);
        if (info.count > 0) perFile[rel] = info.count;
        total += info.count;
        for (const occurrence of info.occurrences) {
            occurrences.push({file: rel, line: occurrence.line, kind: occurrence.kind, text: occurrence.text});
        }
    }
    const sortedFiles = {};
    for (const key of Object.keys(perFile).sort()) sortedFiles[key] = perFile[key];
    return {
        schemaVersion: SCHEMA_VERSION,
        scanRoots: [...roots],
        total,
        files: sortedFiles,
        occurrences,
    };
}

function compareWithBaseline(current, baseline) {
    if (!baseline || typeof baseline !== "object" || typeof baseline.files !== "object") {
        throw new Error("基线文件格式无效：缺少 files 对象");
    }
    const violations = [];
    const allowedFiles = baseline.files || {};
    for (const [file, count] of Object.entries(current.files)) {
        const allowed = Number(allowedFiles[file] ?? 0);
        if (!Number.isFinite(allowed)) {
            violations.push({kind: "invalid-baseline", file, baseline: allowedFiles[file], current: count});
            continue;
        }
        if (count > allowed) {
            violations.push({
                kind: allowed === 0 ? "new-file-literals" : "literal-increase",
                file,
                baseline: allowed,
                current: count,
                delta: count - allowed,
            });
        }
    }
    const baseTotal = Number(baseline.total ?? 0);
    if (!Number.isFinite(baseTotal) || current.total > baseTotal) {
        violations.push({
            kind: "total-increase",
            file: "<total>",
            baseline: baseTotal,
            current: current.total,
            delta: current.total - baseTotal,
        });
    }
    return {
        ok: violations.length === 0,
        currentTotal: current.total,
        baselineTotal: baseTotal,
        totalDelta: current.total - baseTotal,
        fileDelta: Object.keys(current.files).length,
        violations,
    };
}

function buildBaselinePayload(current) {
    return {
        schemaVersion: SCHEMA_VERSION,
        generatedBy: "scripts/check-i18n-literals.cjs",
        scanRoots: [...current.scanRoots],
        baselineNote: "只降不增：新增中文字面量超过本快照即门禁失败；修复后请用 --write-baseline 下调并审阅 diff。",
        exemptRules: EXEMPT_RULES,
        total: current.total,
        files: current.files,
    };
}

function parseArgs(argv) {
    const opts = {
        json: false,
        list: false,
        writeBaseline: false,
        root: path.resolve(__dirname, ".."),
        baseline: DEFAULT_BASELINE_REL,
    };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === "--json") opts.json = true;
        else if (arg === "--list") opts.list = true;
        else if (arg === "--write-baseline") opts.writeBaseline = true;
        else if (arg === "--root") opts.root = path.resolve(argv[++i]);
        else if (arg === "--baseline") opts.baseline = argv[++i];
        else if (arg === "--help" || arg === "-h") opts.help = true;
        else throw new Error(`未知参数：${arg}`);
    }
    opts.baselinePath = path.isAbsolute(opts.baseline) ? opts.baseline : path.resolve(opts.root, opts.baseline);
    return opts;
}

function main(argv) {
    const opts = parseArgs(argv);
    if (opts.help) {
        console.log("用法：node scripts/check-i18n-literals.cjs [--json] [--list] [--write-baseline] [--baseline <file>] [--root <dir>]");
        return 0;
    }
    const current = scanRepository(opts.root, SCAN_ROOTS);
    if (opts.writeBaseline) {
        const payload = buildBaselinePayload(current);
        fs.mkdirSync(path.dirname(opts.baselinePath), {recursive: true});
        fs.writeFileSync(opts.baselinePath, JSON.stringify(payload, null, 2) + "\n", "utf8");
        if (opts.json) console.log(JSON.stringify({written: opts.baselinePath, total: current.total, files: current.files}, null, 2));
        else console.log(`已写入基线 ${path.relative(opts.root, opts.baselinePath).replace(/\\/g, "/")}：total=${current.total} files=${Object.keys(current.files).length}`);
        return 0;
    }
    let baseline;
    try {
        baseline = JSON.parse(fs.readFileSync(opts.baselinePath, "utf8"));
    } catch (err) {
        const message = `无法读取/解析基线 ${opts.baselinePath}: ${err.message}`;
        if (opts.json) console.log(JSON.stringify({ok: false, error: message}, null, 2));
        else console.error("i18n-literals 门禁失败：" + message);
        return 1;
    }
    const result = compareWithBaseline(current, baseline);
    const payload = {
        ok: result.ok,
        scanRoots: current.scanRoots,
        total: current.total,
        baselineTotal: result.baselineTotal,
        totalDelta: result.totalDelta,
        files: current.files,
        baselineFiles: baseline.files,
        violations: result.violations,
        baselineCanBeLowered: current.total < result.baselineTotal,
        occurrences: opts.list ? current.occurrences : undefined,
    };
    if (opts.json) {
        console.log(JSON.stringify(payload, null, 2));
    } else if (opts.list) {
        for (const occ of current.occurrences) {
            console.log(`${occ.file}:${occ.line} [${occ.kind}] ${JSON.stringify(occ.text)}`);
        }
    }
    if (!opts.json) {
        if (result.ok) {
            console.log(`i18n-literals ✓：当前 ${current.total}（基线 ${result.baselineTotal}，差值 ${result.totalDelta >= 0 ? "+" : ""}${result.totalDelta}），${Object.keys(current.files).length} 个文件有命中`);
            if (current.total < result.baselineTotal) {
                console.log("提示：当前总数低于基线，可用 --write-baseline 下调基线并审阅 diff（只降不增）。");
            }
        } else {
            console.error(`i18n-literals ✖：当前 ${current.total} / 基线 ${result.baselineTotal}，${result.violations.length} 处超基线：`);
            for (const v of result.violations) {
                if (v.kind === "total-increase") {
                    console.error(`  - 总数 ${v.current} > 基线 ${v.baseline}（+${v.delta}）`);
                } else if (v.file) {
                    console.error(`  - ${v.file}: ${v.current} > 基线 ${v.baseline}（+${v.delta}）`);
                }
            }
        }
    }
    return result.ok ? 0 : 1;
}

if (require.main === module) {
    try {
        process.exitCode = main(process.argv.slice(2));
    } catch (err) {
        console.error(`i18n-literals 错误：${err.message}`);
        process.exitCode = 1;
    }
}

module.exports = {
    SCHEMA_VERSION,
    DEFAULT_BASELINE_REL,
    SCAN_ROOTS,
    EXEMPT_RULES,
    scanSource,
    scanRepository,
    compareWithBaseline,
    buildBaselinePayload,
};
