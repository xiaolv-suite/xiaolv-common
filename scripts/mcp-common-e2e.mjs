// MCP 隔离 E2E：小驴常用 lv_common 只读内核能力 → 官方 /mcp
// - 自起隔离空工作区（shared hermetic-sandbox：--home-dir + 环境重定向 + --fixed-port=false）
// - 只安装本仓 dist（含 kernel.js）；不连接 D:\SIYUAN / 6806 主区
// - 验证：4 个只读 action、真实内核 SQL/attrs 元数据边界、关闭/加密本 fail-closed、无 token 401、
//   2026-07-28 无状态现代协议、2025-11-25/2025-03-26 传统协议、只读模式拒绝 POST /mcp、清理与宿主配置不变
// 用法：node scripts/mcp-common-e2e.mjs
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";

if (!process.env.XIAOLV_E2E_KERNEL_PATH) {
    const defaultKernel = "D:/RJ/SiYuan/resources/kernel/SiYuan-Kernel.exe";
    if (existsSync(defaultKernel)) {
        process.env.XIAOLV_E2E_KERNEL_PATH = defaultKernel;
        if (!process.env.XIAOLV_E2E_KERNEL_APP_DIR) process.env.XIAOLV_E2E_KERNEL_APP_DIR = path.dirname(defaultKernel);
    }
}
const { loadSharedSandbox, pickAvailableSandboxPort } = await import("./lib/hermetic-sandbox-runner.mjs");

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST_DIR = path.join(ROOT, "dist");
const REPORT_DIR = path.join(ROOT, "output", "mcp-common-e2e");
const RUNS_ROOT = process.env.MCP_E2E_RUNS_ROOT || path.resolve(ROOT, "..", "mcp-common-e2e", "runs");
const PLUGIN_NAME = "xiaolv-common";
const CAPABILITY_PREFIX = "plugin__xiaolv_common__lv_common__";
const isPluginToolName = (name) => String(name || "").startsWith(CAPABILITY_PREFIX);

if (!existsSync(path.join(DIST_DIR, "index.js")) || !existsSync(path.join(DIST_DIR, "kernel.js")) || !existsSync(path.join(DIST_DIR, "plugin.json"))) {
    throw new Error("dist/ 缺少 index.js / kernel.js / plugin.json，请先 pnpm build");
}

const checks = [];
const report = { startedAt: new Date().toISOString(), node: process.version, plugin: PLUGIN_NAME, runsRoot: RUNS_ROOT, checks, evidence: {} };

function record(name, ok, detail = "") {
    checks.push({ name, ok: Boolean(ok), detail });
    console.log(`${ok ? "✓" : "✗ FAIL"} ${name}${detail ? " — " + detail : ""}`);
    return Boolean(ok);
}
function must(name, ok, detail = "") {
    if (!record(name, ok, detail)) throw new Error(`${name}${detail ? ": " + detail : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function snippet(value, max = 160) {
    const s = typeof value === "string" ? value : JSON.stringify(value ?? "");
    return s.length > max ? s.slice(0, max) + "…" : s;
}

const manifest = JSON.parse(readFileSync(path.join(ROOT, "plugin.json"), "utf8"));
const shared = await loadSharedSandbox();
const hostBefore = shared.captureHostConfigHashes();
const port = await pickAvailableSandboxPort(shared);
const runId = `mcp-common-e2e-${Date.now()}-${process.pid}`;
const run = shared.createSandboxRun({ runsRoot: RUNS_ROOT, runId, port });
const TOKEN = randomBytes(24).toString("hex");
const BASE = run.baseURL;
report.runId = runId;
report.port = port;
report.baseURL = BASE;

let kernel = null;
let fatalError = null;
let reportSaved = false;
function saveReport() {
    try {
        mkdirSync(REPORT_DIR, { recursive: true });
        report.finishedAt = new Date().toISOString();
        report.fatalError = fatalError ? String(fatalError.message || fatalError) : null;
        writeFileSync(path.join(REPORT_DIR, "e2e-report.json"), JSON.stringify(report, null, 2), "utf8");
        reportSaved = true;
    } catch (e) {
        console.error("saveReport failed:", snippet(e?.message || e));
    }
}

function prepareWorkspace() {
    mkdirSync(path.join(run.wsDir, "conf"), { recursive: true });
    mkdirSync(path.join(run.wsDir, "data", "plugins", PLUGIN_NAME), { recursive: true });
    mkdirSync(path.join(run.wsDir, "data", "storage", "petal"), { recursive: true });
    mkdirSync(path.join(run.wsDir, "data", "assets"), { recursive: true });
    writeFileSync(
        path.join(run.wsDir, "conf", "conf.json"),
        JSON.stringify({
            confVersion: 8,
            appearance: { mode: 0, lang: "zh_CN", themeJS: false },
            lang: "zh_CN",
            bazaar: { trust: true, petalDisabled: false },
            onboarding: false,
            showChangelog: false,
            accessAuthCode: "mcp-poc-lock-only",
            api: { token: TOKEN },
        }, null, 2),
        "utf8",
    );
    writeFileSync(
        path.join(run.wsDir, "data", "storage", "petal", "petals.json"),
        JSON.stringify([
            {
                name: PLUGIN_NAME,
                displayName: manifest.displayName?.["zh-CN"] ?? "小驴常用",
                version: manifest.version,
                enabled: true,
                incompatible: false,
                disabledInPublish: true,
                userDisabledInPublish: false,
                disallowInstall: false,
                js: "",
                css: "",
                i18n: null,
                kernel: { js: "", existed: true, incompatible: false },
            },
        ], null, 2),
        "utf8",
    );
    cpSync(DIST_DIR, path.join(run.wsDir, "data", "plugins", PLUGIN_NAME), { recursive: true });
}

async function startKernel(extraArgs = ["--mode", "prod"]) {
    kernel = await shared.startIsolatedKernel({ run, extraArgs, timeoutMs: 60000 });
    report.evidence.kernelVersion = kernel.version;
    return kernel;
}
async function stopKernel() {
    if (!kernel) return;
    const current = kernel;
    kernel = null;
    await shared.stopIsolatedKernel({ kernel: current, port: run.port, expectedMarker: current.expectedMarker || null });
    const free = await shared.waitForPortFree(run.port, 10000);
    if (!free) throw new Error("port did not become free after kernel stop");
}
function readConf() { return JSON.parse(readFileSync(path.join(run.wsDir, "conf", "conf.json"), "utf8")); }
function writeConf(conf) { writeFileSync(path.join(run.wsDir, "conf", "conf.json"), JSON.stringify(conf, null, 2), "utf8"); }

async function api(apiPath, body = {}) {
    let attempts = 0;
    for (;;) {
        const res = await fetch(BASE + apiPath, {
            method: "POST",
            headers: { Authorization: `Token ${TOKEN}`, "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        const text = await res.text();
        if (!res.ok) throw new Error(`kernel api ${apiPath} HTTP ${res.status}`);
        let json;
        try { json = JSON.parse(text); } catch { throw new Error(`kernel api ${apiPath} non-JSON response`); }
        if (json.code !== 0 && /metadata is not ready|indexUnavailable/i.test(String(json.msg ?? "")) && attempts++ < 8) {
            await sleep(400);
            continue;
        }
        if (json.code !== 0) throw new Error(`kernel api ${apiPath} code=${json.code} msg=${snippet(json.msg, 100)}`);
        return json.data;
    }
}

function parseMcpResponse(contentType, text) {
    const messages = [];
    if (String(contentType || "").includes("text/event-stream")) {
        let dataLines = [];
        const flush = () => {
            if (!dataLines.length) return;
            const raw = dataLines.join("\n").trim();
            dataLines = [];
            if (!raw) return;
            try { messages.push(JSON.parse(raw)); } catch { /* ignore */ }
        };
        for (const line of String(text || "").split(/\r?\n/)) {
            if (line === "") { flush(); continue; }
            if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
        }
        flush();
    } else if (String(text || "").trim()) {
        try {
            const parsed = JSON.parse(text);
            if (Array.isArray(parsed)) messages.push(...parsed);
            else messages.push(parsed);
        } catch { /* non-JSON */ }
    }
    return messages;
}

class McpClient {
    constructor() {
        this.sessionId = "";
        this.protocolVersion = "";
        this.nextId = 1;
    }
    headers(extra = {}) {
        const h = { Authorization: `Token ${TOKEN}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...extra };
        if (this.sessionId) h["Mcp-Session-Id"] = this.sessionId;
        if (this.protocolVersion) h["MCP-Protocol-Version"] = this.protocolVersion;
        return h;
    }
    async post(payload, { allowEmpty = false } = {}) {
        const res = await fetch(BASE + "/mcp", { method: "POST", headers: this.headers(), body: JSON.stringify(payload) });
        const sid = res.headers.get("mcp-session-id");
        if (sid) this.sessionId = sid;
        const text = await res.text();
        if (!res.ok) {
            if (allowEmpty && (res.status === 202 || res.status === 204)) return { status: res.status, messages: [] };
            throw new Error(`/mcp HTTP ${res.status}: ${snippet(text, 160)}`);
        }
        return { status: res.status, messages: parseMcpResponse(res.headers.get("content-type"), text) };
    }
    async request(method, params) {
        const id = this.nextId++;
        const { messages } = await this.post({ jsonrpc: "2.0", id, method, params });
        const response = messages.find((m) => m && m.id === id);
        if (!response) throw new Error(`no JSON-RPC response for ${method}`);
        if (response.error) throw new Error(`RPC ${method} error ${response.error.code}: ${snippet(response.error.message, 200)}`);
        return response.result;
    }
    async initialize(requestedVersion = "2026-07-28") {
        const result = await this.request("initialize", {
            protocolVersion: requestedVersion,
            capabilities: {},
            clientInfo: { name: "xiaolv-common-mcp-e2e", version: "0.1.0" },
        });
        this.protocolVersion = result?.protocolVersion || requestedVersion;
        const note = await this.post({ jsonrpc: "2.0", method: "notifications/initialized" }, { allowEmpty: true });
        if (![200, 202, 204].includes(note.status)) throw new Error(`notifications/initialized HTTP ${note.status}`);
        return result;
    }
    async listTools() { return await this.request("tools/list", {}); }
    async callTool(name, args) { return await this.request("tools/call", { name, arguments: args }); }
}

function toolText(result) {
    const content = Array.isArray(result?.content) ? result.content : [];
    return String(content.find((c) => c && c.type === "text")?.text ?? "");
}
function parseToolPayload(result) {
    const text = toolText(result);
    try { return { payload: JSON.parse(text), rawText: text }; } catch { return { payload: null, rawText: text }; }
}

async function waitForPluginTool(client) {
    let lastNames = [];
    for (let i = 0; i < 30; i++) {
        const tools = await client.listTools();
        lastNames = (tools?.tools || []).map((t) => t?.name).filter(Boolean);
        if (lastNames.some(isPluginToolName)) return tools;
        await sleep(500);
    }
    throw new Error(`plugin tool not found; names=${JSON.stringify(lastNames.slice(0, 20))}`);
}

async function waitForSql(statement, predicate, timeoutMs = 20000) {
    const deadline = Date.now() + timeoutMs;
    let last;
    while (Date.now() < deadline) {
        try {
            last = await api("/api/query/sql", { stmt: statement });
            if (predicate(last)) return last;
        } catch { /* index not ready yet */ }
        await sleep(300);
    }
    throw new Error(`SQL wait timeout: ${statement} last=${snippet(last, 120)}`);
}

let seededData = null;

async function seedTestData() {
    async function createNotebook(name) {
        const data = await api("/api/notebook/createNotebook", { name });
        const id = data?.notebook?.id ?? data?.notebook ?? data?.id ?? "";
        if (!id) throw new Error(`createNotebook returned no notebook id for ${name}`);
        return id;
    }
    async function createDoc(notebook, docPath, title, marker) {
        const docData = await api("/api/filetree/createDocWithMd", {
            notebook,
            path: docPath,
            markdown: `# ${title}\n\n${marker} body content.\n`,
        });
        const docId = typeof docData === "string" ? docData : docData?.id || "";
        if (!docId) throw new Error(`createDocWithMd failed for ${title}`);
        await api("/api/block/appendBlock", { dataType: "markdown", data: `${marker}\n`, parentID: docId });
        await waitForSql(
            `SELECT id FROM blocks WHERE root_id = '${docId}' AND content LIKE '%${marker}%' AND type <> 'd' LIMIT 1`,
            (rows) => Array.isArray(rows) && rows.length > 0,
        );
        const rows = await api("/api/query/sql", { stmt: `SELECT id FROM blocks WHERE root_id = '${docId}' AND content LIKE '%${marker}%' AND type <> 'd' LIMIT 1` });
        const blockId = String(rows?.[0]?.id || "");
        if (!blockId) throw new Error(`item block not found for ${title}`);
        return {docId, blockId};
    }
    async function setItemAttrs(blockId, attrs) {
        await api("/api/attr/setBlockAttrs", { id: blockId, attrs });
    }

    const openNid = await createNotebook("lv-common-mcp-open");
    const closedNid = await createNotebook("lv-common-mcp-closed");
    const encNid = await createNotebook("lv-common-mcp-enc");
    const otherNid = await createNotebook("lv-common-mcp-other");

    const openRoot = await createDoc(openNid, "/07-小驴常用/MCP库", "MCP 常用库样例", "OPEN_ROOT_SECRET_BODY");
    // 复用同一根文档下的独立块：在 openRoot 文档追加第二个条目块。
    await api("/api/block/appendBlock", { dataType: "markdown", data: "ITEM2_MARKER_REAL\n", parentID: openRoot.docId });
    const item2Rows = await waitForSql(
        `SELECT id FROM blocks WHERE root_id = '${openRoot.docId}' AND content LIKE '%ITEM2_MARKER_REAL%' AND type <> 'd' LIMIT 1`,
        (rows) => Array.isArray(rows) && rows.length > 0,
    );
    const item2Block = String(item2Rows?.[0]?.id || "");
    if (!item2Block) throw new Error("failed to seed open items");

    await setItemAttrs(openRoot.blockId, {
        "custom-xlc-id": "xlc-e2eitem0001",
        "custom-xlc-type": "text",
        "custom-xlc-title": "发票抬头",
        "custom-xlc-alias": "fapiao",
        "custom-xlc-shortcode": ":fp",
        "custom-xlc-tags": "财务,报销",
        "custom-xlc-category": "工作/财务",
        "custom-xlc-vars": "3",
        "custom-xlc-src-doc": openRoot.docId,
        "custom-xlc-src-block": openRoot.blockId,
        "custom-xlc-src-type": "block",
        "custom-xlc-created": String(Date.now() - 3000),
        "custom-xlc-updated": String(Date.now()),
        "custom-xlc-url": "https://secret.example/TOKEN_SECRET_URL",
        "custom-xlc-summary": "SECRET_SUMMARY_REAL",
    });
    await setItemAttrs(item2Block, {
        "custom-xlc-id": "xlc-e2eitem0002",
        "custom-xlc-type": "code",
        "custom-xlc-title": "退款模板",
        "custom-xlc-alias": "tuikuan",
        "custom-xlc-shortcode": ";tk",
        "custom-xlc-tags": "财务/退款,模板",
        "custom-xlc-category": "工作/财务/退款",
        "custom-xlc-vars": "0",
        "custom-xlc-src-type": "manual",
        "custom-xlc-created": String(Date.now() - 5000),
        "custom-xlc-updated": String(Date.now() - 1000),
    });
    // 第三个开放条目：复用 openRoot 文档再加一个块
    await api("/api/block/appendBlock", { dataType: "markdown", data: "ITEM3_MARKER_REAL\n", parentID: openRoot.docId });
    const item3Rows = await waitForSql(
        `SELECT id FROM blocks WHERE root_id = '${openRoot.docId}' AND content LIKE '%ITEM3_MARKER_REAL%' AND type <> 'd' LIMIT 1`,
        (rows) => Array.isArray(rows) && rows.length > 0,
    );
    const item3Block = String(item3Rows?.[0]?.id || "");
    if (!item3Block) throw new Error("failed to seed item3");
    await setItemAttrs(item3Block, {
        "custom-xlc-id": "xlc-e2eitem0003",
        "custom-xlc-type": "url",
        "custom-xlc-title": "行政地址",
        "custom-xlc-alias": "xingzheng",
        "custom-xlc-shortcode": "",
        "custom-xlc-tags": "行政",
        "custom-xlc-category": "生活",
        "custom-xlc-vars": "1",
        "custom-xlc-src-type": "external",
        "custom-xlc-created": String(Date.now() - 7000),
        "custom-xlc-updated": String(Date.now() - 2000),
    });

    const closedItem = await createDoc(closedNid, "/关闭本/保密", "SECRET_CLOSED_TITLE_REAL", "SECRET_CLOSED_BODY_REAL");
    await setItemAttrs(closedItem.blockId, {
        "custom-xlc-id": "xlc-e2eclosed01",
        "custom-xlc-title": "SECRET_CLOSED_TITLE_REAL",
        "custom-xlc-tags": "SECRET_CLOSED_TAG_REAL",
        "custom-xlc-category": "SECRET_CLOSED_CAT_REAL",
    });
    const encItem = await createDoc(encNid, "/加密本/保密", "SECRET_ENC_TITLE_REAL", "SECRET_ENC_BODY_REAL");
    await setItemAttrs(encItem.blockId, {
        "custom-xlc-id": "xlc-e2eenc0001",
        "custom-xlc-title": "SECRET_ENC_TITLE_REAL",
        "custom-xlc-tags": "SECRET_ENC_TAG_REAL",
        "custom-xlc-category": "SECRET_ENC_CAT_REAL",
    });
    const otherItem = await createDoc(otherNid, "/其他本/越界", "SECRET_OTHER_TITLE_REAL", "SECRET_OTHER_BODY_REAL");
    await setItemAttrs(otherItem.blockId, {
        "custom-xlc-id": "xlc-e2eother001",
        "custom-xlc-title": "SECRET_OTHER_TITLE_REAL",
        "custom-xlc-tags": "SECRET_OTHER_TAG_REAL",
        "custom-xlc-category": "SECRET_OTHER_CAT_REAL",
    });

    await waitForSql(
        "SELECT COUNT(*) AS c FROM attributes WHERE name = 'custom-xlc-id'",
        (rows) => Number(rows?.[0]?.c ?? 0) >= 6,
    );
    report.evidence.seed = { openNid, closedNid, encNid, otherNid, openRootDoc: openRoot.docId, openRootBlock: openRoot.blockId, item2Block, item3Block, closedBlock: closedItem.blockId, encBlock: encItem.blockId, otherBlock: otherItem.blockId };

    await api("/api/notebook/closeNotebook", { notebook: closedNid });
    const lsAfterClose = await api("/api/notebook/lsNotebooks", {});
    const closedMeta = (lsAfterClose?.notebooks || []).find((nb) => nb.id === closedNid);
    if (!closedMeta || closedMeta.closed !== true) throw new Error("closed notebook did not report closed=true");

    const pluginPetalDir = path.join(run.wsDir, "data", "storage", "petal", PLUGIN_NAME);
    mkdirSync(pluginPetalDir, { recursive: true });
    writeFileSync(
        path.join(pluginPetalDir, "config.json"),
        JSON.stringify({
            configVersion: 1,
            mode: "doc",
            notebookIds: [],
            containerDocIds: [openRoot.docId, closedItem.docId],
            createdDocIds: [],
            configuredAt: Date.now(),
        }, null, 2),
        "utf8",
    );
    return {
        openNid, closedNid, encNid, otherNid,
        docIds: { item1: "xlc-e2eitem0001", item2: "xlc-e2eitem0002", item3: "xlc-e2eitem0003", closed: "xlc-e2eclosed01", enc: "xlc-e2eenc0001", other: "xlc-e2eother001" },
        blockIds: { item1: openRoot.blockId, item2: item2Block, item3: item3Block },
        encDocId: encItem.docId,
    };
}

const SECRET_MARKERS = [
    "SECRET_CLOSED", "SECRET_ENC", "SECRET_OTHER",
    "SECRET_BODY_ITEM1_REAL", "SECRET_SUMMARY_REAL", "TOKEN_SECRET_URL",
];

async function runNormalScenario() {
    await startKernel(["--mode", "prod"]);
    try {
        const initPayload = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2026-07-28", capabilities: {}, clientInfo: { name: "anon", version: "0" } } });
        for (const [label, headers] of [
            ["无 token", { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }],
            ["错误 token", { Authorization: "Token not-a-valid-token", "Content-Type": "application/json", Accept: "application/json, text/event-stream" }],
        ]) {
            const res = await fetch(BASE + "/mcp", { method: "POST", headers, body: initPayload });
            const text = await res.text();
            report.evidence[label === "无 token" ? "auth_missing" : "auth_wrong"] = { status: res.status, body: snippet(text, 120) };
            const rejected = res.status === 401 || res.status === 403 || (String(text || "").includes('"code":-1') && !String(text || "").includes("serverInfo"));
            must(`/mcp ${label} 被拒绝（401/403 或业务拒绝码）`, rejected, `HTTP ${res.status}`);
        }
        const client = new McpClient();
        const init = await client.initialize();
        must("initialize 成功并建立会话", Boolean(init?.serverInfo) && Boolean(client.sessionId), `protocol=${init?.protocolVersion}`);
        const tools = await waitForPluginTool(client);
        const pluginTools = (tools?.tools || []).filter((t) => isPluginToolName(t?.name));
        const pluginTool = pluginTools[0];
        must("tools/list 出现 plugin__xiaolv_common__lv_common__* 工具", Boolean(pluginTool), pluginTool?.name || "");
        report.evidence.tool = { name: pluginTool.name, title: pluginTool.title, description: snippet(pluginTool.description, 280), inputSchema: pluginTool.inputSchema, annotations: pluginTool.annotations ?? null };
        must("工具 inputSchema 为 additionalProperties:false 且 required=[action]", pluginTool.inputSchema?.additionalProperties === false && Array.isArray(pluginTool.inputSchema?.required) && pluginTool.inputSchema.required.includes("action"));
        must(
            "工具 schema 暴露 4 个只读 action 枚举",
            JSON.stringify(pluginTool.inputSchema?.properties?.action?.enum) === JSON.stringify(["stats", "list_items", "search_items", "get_item"]),
            JSON.stringify(pluginTool.inputSchema?.properties?.action?.enum),
        );

        const seed = await seedTestData();
        seededData = seed;

        const call = async (action, extra = {}) => {
            try {
                const result = await client.callTool(pluginTool.name, { action, ...extra });
                return { result, parsed: parseToolPayload(result) };
            } catch (e) {
                return { result: { thrown: String(e?.message || e) }, parsed: { payload: null, rawText: String(e?.message || e) } };
            }
        };

        const stats = await call("stats");
        const st = stats.parsed.payload;
        must("stats 元数据统计正确（total=3 / byType / categories / withVariables）",
            st?.ok === true && st?.data?.configured === true && st?.data?.total === 3 &&
                st.data.byType?.text === 1 && st.data.byType?.code === 1 && st.data.byType?.url === 1 &&
                st.data.withVariables === 2 &&
                Array.isArray(st.data.categories) && st.data.categories.some((c) => c.name === "工作/财务") &&
                Array.isArray(st.data.tags) && st.data.tags.some((t) => t.name === "财务"),
            snippet(st?.data ?? st, 260));
        const statsRaw = JSON.stringify(stats.result);
        for (const secret of SECRET_MARKERS) must(`stats 不泄露 ${secret}`, !statsRaw.includes(secret));

        const list = await call("list_items", { limit: 50 });
        const li = list.parsed.payload;
        const openItems = li?.data?.items || [];
        must("list_items 返回 3 个开放元数据条目且无正文/摘要/URL/变量值",
            li?.ok === true && li?.data?.total === 3 && openItems.length === 3 &&
                openItems.every((it) => !("content" in it) && !("summary" in it) && !("url" in it) && !("markdown" in it) && !("vars" in it)) &&
                openItems.some((it) => it.title === "发票抬头" && it.alias === "fapiao" && it.shortcode === ":fp") &&
                !JSON.stringify(list.result).includes("SECRET_"),
            snippet(openItems.map((i) => i.title), 160));
        const page = await call("list_items", { limit: 1, offset: 1 });
        must("list_items 分页 limit=1/offset=1 正确", page.parsed.payload?.ok === true && page.parsed.payload?.data?.items?.length === 1 && page.parsed.payload?.data?.total === 3);

        const byTitle = await call("search_items", { query: "发票" });
        must("search_items(query=发票) 命中条目1", byTitle.parsed.payload?.ok === true && byTitle.parsed.payload?.data?.items?.map((i) => i.id).join(",") === seed.docIds.item1);
        const byAlias = await call("search_items", { keyword: "FAPIAO" });
        must("search_items(keyword=FAPIAO 别名) 命中条目1", byAlias.parsed.payload?.ok === true && byAlias.parsed.payload?.data?.items?.map((i) => i.id).join(",") === seed.docIds.item1);
        const byCode = await call("search_items", { query: "tk" });
        must("search_items(query=tk 简码) 命中条目2", byCode.parsed.payload?.ok === true && byCode.parsed.payload?.data?.items?.map((i) => i.id).join(",") === seed.docIds.item2);
        const byTag = await call("search_items", { tag: "财务" });
        must("search_items(tag=财务 层级) 命中条目1+2", byTag.parsed.payload?.ok === true && byTag.parsed.payload?.data?.total === 2);
        const byCategory = await call("search_items", { category: "工作/财务/退款" });
        must("search_items(category=工作/财务/退款) 命中条目2", byCategory.parsed.payload?.ok === true && byCategory.parsed.payload?.data?.items?.map((i) => i.id).join(",") === seed.docIds.item2);
        const noContentSearch = await call("search_items", { query: "SECRET_BODY" });
        must("search_items 不搜索正文/摘要/URL（密文关键字零命中）", noContentSearch.parsed.payload?.ok === true && noContentSearch.parsed.payload?.data?.total === 0);

        const detail = await call("get_item", { id: seed.docIds.item1 });
        must("get_item(id) 返回元数据且无敏感字段",
            detail.parsed.payload?.ok === true && detail.parsed.payload?.data?.item?.id === seed.docIds.item1 &&
                detail.parsed.payload?.data?.item?.title === "发票抬头" &&
                !("content" in detail.parsed.payload.data.item) && !("summary" in detail.parsed.payload.data.item) && !("url" in detail.parsed.payload.data.item) &&
                !JSON.stringify(detail.result).includes("SECRET_"));
        const byBlock = await call("get_item", { blockId: seed.blockIds.item2 });
        must("get_item(blockId) 命中条目2", byBlock.parsed.payload?.ok === true && byBlock.parsed.payload?.data?.item?.id === seed.docIds.item2);

        for (const [label, id] of [["关闭本", seed.docIds.closed], ["加密本", seed.docIds.enc], ["越界本", seed.docIds.other]]) {
            const r = await call("get_item", { id });
            must(`get_item 拒绝 ${label} 条目（ITEM_NOT_FOUND 且无泄露）`, r.parsed.payload?.ok === false && r.parsed.payload?.error?.code === "ITEM_NOT_FOUND" && !JSON.stringify(r.result).includes("SECRET_"));
        }
        for (const [label, q] of [["关闭本", "SECRET_CLOSED"], ["加密本", "SECRET_ENC"], ["越界本", "SECRET_OTHER"]]) {
            const r = await call("search_items", { query: q });
            must(`search_items 不泄露 ${label} 内容`, r.parsed.payload?.ok === true && r.parsed.payload?.data?.total === 0 && !JSON.stringify(r.result).includes(q));
        }
        const rejected = (r, expectedCode) => (r.parsed?.payload?.ok === false && r.parsed.payload?.error?.code === expectedCode) || r.result?.isError === true;
        const badLimit = await call("list_items", { limit: 51 });
        must("limit>50 被拒绝（schema/INVALID_ARGUMENT）", rejected(badLimit, "INVALID_ARGUMENT"));
        const unknown = await call("delete_item");
        must("未知 action 被拒绝（UNKNOWN_ACTION/schema）", rejected(unknown, "UNKNOWN_ACTION"));
        let extraRejected = false;
        try {
            const extraRes = await client.callTool(pluginTool.name, { action: "stats", bogus: 1 });
            extraRejected = Boolean(extraRes?.isError) || /bogus|INVALID_ARGUMENT/.test(String(extraRes?.content?.[0]?.text || ""));
        } catch { extraRejected = true; }
        must("additionalProperties:false 拒绝未知参数 bogus", extraRejected);
        const dryRead = await call("stats", { dryRun: true });
        must("只读 action 拒绝 dryRun 控制参数", rejected(dryRead, "INVALID_ARGUMENT"));

        // 2026-07-28 现代无状态协议
        const modernMeta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
        let modernReqId = 1;
        const modernPost = async (method, params, extraHeaders = {}) => {
            const res = await fetch(BASE + "/mcp", {
                method: "POST",
                headers: {
                    Authorization: `Token ${TOKEN}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream",
                    "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": method, ...extraHeaders,
                },
                body: JSON.stringify({ jsonrpc: "2.0", id: modernReqId++, method, params: { ...params, _meta: modernMeta } }),
            });
            const text = await res.text();
            let json = null;
            try { json = JSON.parse(text); } catch { /* keep text */ }
            return { status: res.status, json, text, sessionId: res.headers.get("mcp-session-id") };
        };
        const modernInit = await modernPost("initialize", { protocolVersion: "2026-07-28", capabilities: {}, clientInfo: { name: "xiaolv-common-mcp-e2e-modern", version: "0.1.0" } });
        must("2026-07-28 现代协议为无状态协议：initialize 返回 JSON-RPC -32601（无会话）",
            modernInit.json?.error?.code === -32601 && !modernInit.sessionId,
            `HTTP ${modernInit.status}, error=${snippet(modernInit.json?.error ?? modernInit.text, 120)}, sid=${modernInit.sessionId || "none"}`);
        const modernList = await modernPost("tools/list", {});
        const modernTools = modernList.json?.result?.tools || [];
        must("现代协议 tools/list（Mcp-Method + _meta）返回插件工具", modernList.status === 200 && modernTools.some((t) => isPluginToolName(t?.name)), `HTTP ${modernList.status}, tools=${modernTools.length}`);
        const modernCall = await modernPost("tools/call", { name: pluginTool.name, arguments: { action: "stats" } }, { "Mcp-Name": pluginTool.name });
        const modernCallParsed = JSON.parse(toolText(modernCall.json?.result) || "{}");
        must("现代协议 tools/call（Mcp-Method + Mcp-Name + _meta）返回 stats 成功信封",
            modernCall.status === 200 && modernCallParsed?.ok === true && modernCallParsed?.data?.total === 3,
            `HTTP ${modernCall.status}, total=${modernCallParsed?.data?.total}`);
        const modernNoMethod = await (async () => {
            const res = await fetch(BASE + "/mcp", {
                method: "POST",
                headers: { Authorization: `Token ${TOKEN}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2026-07-28" },
                body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "tools/list", params: { _meta: modernMeta } }),
            });
            const text = await res.text();
            let json = null;
            try { json = JSON.parse(text); } catch { /* keep */ }
            return { status: res.status, json };
        })();
        must("现代协议缺少 Mcp-Method 被 400 header mismatch 拒绝", modernNoMethod.status === 400 && Boolean(modernNoMethod.json?.error), `HTTP ${modernNoMethod.status}`);

        // legacy 2025-03-26 回退 + 2025-11-25 显式兼容
        const legacyClient = new McpClient();
        const legacyInit = await legacyClient.initialize("2025-03-26");
        const legacyList = await legacyClient.listTools();
        const legacyPluginTools = (legacyList?.tools || []).filter((t) => isPluginToolName(t?.name));
        must("legacy 2025-03-26 回退协商成功且 tools/list 可见插件工具",
            Boolean(legacyInit?.serverInfo) && ["2025-03-26", "2025-11-25"].includes(String(legacyInit?.protocolVersion || "")) && legacyPluginTools.some((t) => t?.name === pluginTool.name));
        const client1125 = new McpClient();
        const init1125 = await client1125.initialize("2025-11-25");
        const list1125 = await client1125.listTools();
        must("2025-11-25 协商成功且 tools/list 可见插件工具",
            Boolean(init1125?.serverInfo) && init1125.protocolVersion === "2025-11-25" && (list1125?.tools || []).some((t) => t?.name === pluginTool.name),
            `negotiated=${init1125?.protocolVersion}`);
        report.evidence.legacy = { legacy0326: legacyInit?.protocolVersion, legacy1125: init1125?.protocolVersion };

        const allRaw = JSON.stringify([stats.result, list.result, detail.result]);
        must("tool 响应不泄露测试 API token", !allRaw.includes(TOKEN));
        const kernelLogs = (kernel?.getLogs?.() || []).filter((l) => /plugin:xiaolv-common|lv_common|kernel plugin manager/i.test(l));
        report.evidence.kernelLogs = kernelLogs.slice(-40);
        must("内核日志记录能力注册名且不含 token", kernelLogs.some((l) => l.includes(CAPABILITY_PREFIX)) && !kernelLogs.join("\n").includes(TOKEN), `logLines=${kernelLogs.length}`);
    } finally {
        await stopKernel();
    }
}

async function runEncryptedScenario() {
    if (!seededData) throw new Error("seededData missing before encrypted scenario");
    const { encNid } = seededData;
    const nbConfPath = path.join(run.wsDir, "data", encNid, ".siyuan", "conf.json");
    if (!existsSync(nbConfPath)) throw new Error("encrypted notebook conf missing: " + nbConfPath);
    const nbConf = JSON.parse(readFileSync(nbConfPath, "utf8"));
    nbConf.encrypted = true;
    writeFileSync(nbConfPath, JSON.stringify(nbConf, null, 2), "utf8");
    const configPath = path.join(run.wsDir, "data", "storage", "petal", PLUGIN_NAME, "config.json");
    const pluginConfig = JSON.parse(readFileSync(configPath, "utf8"));
    pluginConfig.containerDocIds = Array.from(new Set([...(pluginConfig.containerDocIds || []), seededData.encDocId]));
    writeFileSync(configPath, JSON.stringify(pluginConfig, null, 2), "utf8");
    await startKernel(["--mode", "prod"]);
    try {
        const ls = await api("/api/notebook/lsNotebooks", {});
        const encMeta = (ls?.notebooks || []).find((nb) => nb.id === encNid);
        report.evidence.encryptedNotebook = encMeta ? { id: encMeta.id, encrypted: encMeta.encrypted, closed: encMeta.closed, unlocked: encMeta.unlocked, state: encMeta.state ?? null } : null;
        must("隔离真核 lsNotebooks 将 encNid 标记为 encrypted=true", Boolean(encMeta && encMeta.encrypted === true), snippet(encMeta ?? null, 160));
        const client = new McpClient();
        await client.initialize();
        const tools = await waitForPluginTool(client);
        const pluginTool = (tools?.tools || []).find((t) => isPluginToolName(t?.name));
        const call = async (action, extra = {}) => parseToolPayload(await client.callTool(pluginTool.name, { action, ...extra })).payload;
        const stats = await call("stats");
        must("加密本/关闭本/越界本均被剔除（total=3 且无密文泄露）",
            stats?.ok === true && stats.data.total === 3 && !SECRET_MARKERS.some((m) => JSON.stringify(stats).includes(m)),
            snippet(stats?.data ?? stats, 240));
        for (const [label, id, marker] of [["加密本", seededData.docIds.enc, "SECRET_ENC"], ["关闭本", seededData.docIds.closed, "SECRET_CLOSED"], ["越界本", seededData.docIds.other, "SECRET_OTHER"]]) {
            const get = await call("get_item", { id });
            must(`${label} get_item 返回 ITEM_NOT_FOUND 且不泄露`, get?.ok === false && get?.error?.code === "ITEM_NOT_FOUND" && !JSON.stringify(get).includes(marker));
        }
    } finally {
        await stopKernel();
    }
}

async function runReadonlyScenario() {
    await startKernel(["--mode", "prod", "--readonly", "true"]);
    try {
        const res = await fetch(BASE + "/mcp", {
            method: "POST",
            headers: { Authorization: `Token ${TOKEN}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2026-07-28", capabilities: {}, clientInfo: { name: "readonly-check", version: "0" } } }),
        });
        const text = await res.text();
        let parsed = null;
        try { parsed = JSON.parse(text); } catch { /* keep */ }
        const businessReject = parsed && typeof parsed === "object" && parsed.code !== undefined && parsed.code !== 0 && !parsed.result;
        const gotServerInfo = Boolean(parsed && parsed.result && parsed.result.serverInfo);
        report.evidence.readonly = { status: res.status, body: snippet(text, 180), businessReject, gotServerInfo };
        must("只读模式下 POST /mcp 被拒（非成功 initialize）", !gotServerInfo && (businessReject || res.status === 401 || res.status === 403), `HTTP ${res.status} ${snippet(text, 140)}`);
    } finally {
        await stopKernel();
    }
}

let dirDeleted;
let hostUnchanged;
try {
    prepareWorkspace();
    report.evidence.initialConfKeys = Object.keys(readConf());
    await runNormalScenario();
    await runEncryptedScenario();
    await runReadonlyScenario();
} catch (e) {
    fatalError = e;
    console.error("FATAL:", snippet(e?.stack || e?.message || e, 800));
} finally {
    try { await stopKernel(); } catch (e) { console.error("stopKernel cleanup error:", snippet(e?.message || e, 300)); }
    try { dirDeleted = shared.safeDeleteSandboxRun(run); } catch (e) { dirDeleted = false; console.error("safeDeleteSandboxRun error:", snippet(e?.message || e, 300)); }
    try {
        const hostCheck = shared.assertHostUnchanged(hostBefore);
        hostUnchanged = Boolean(hostCheck?.ok);
        report.evidence.hostConfigUnchanged = hostUnchanged;
    } catch (e) {
        hostUnchanged = false;
        report.evidence.hostConfigError = snippet(e?.message || e, 200);
    }
    report.evidence.sandboxDirDeleted = dirDeleted;
    record("宿主 .config/siyuan 配置未被修改", hostUnchanged === true, `unchanged=${hostUnchanged}`);
    record("临时沙箱目录已删除", dirDeleted === true, `dir=${run.runDir}`);
    saveReport();
}

const failed = checks.filter((c) => !c.ok);
console.log(`\n${!fatalError && failed.length === 0 ? "ALL MCP POC CHECKS PASSED" : `FAILED ${failed.length} CHECK(S)${fatalError ? " + FATAL" : ""}`} · report=${path.join(REPORT_DIR, "e2e-report.json")}${reportSaved ? "" : " (save failed)"}`);
if (fatalError || failed.length > 0) process.exit(1);
