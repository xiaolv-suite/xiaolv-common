// 真机验收环境准备（R147）：全新工作区 + 隔离内核 + 插件安装 + 信任/语言/库/启用 全流程。
// 用法：node scripts/real-acceptance-prep.cjs [--port 6812] [--ws <目录>] [--dist <目录>]
// 输出 PREP_RESULT 行（origin/token/doc），供调用方注入 real-acceptance.cjs 的环境变量。
// 内核保持运行；验收脚本的 graceful exit 会关闭它。
"use strict";

const {spawn, spawnSync} = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
    DEFAULT_FORBIDDEN_PORTS,
    assertManagedSandboxWorkspace,
    getListeningPids,
    inspectProcessIdentity,
    isSiYuanKernelExecutablePath,
    resolveVerifiedSiYuanKernel,
    safeRemoveManagedWorkspace,
    stopVerifiedKernel,
    verifyOwnerMarker,
    writeOwnerMarker,
} = require("./lib/isolated-sandbox-guard.cjs");

const XLC_PREP_OWNER = "xiaolv-common-real-acceptance-prep";
const ACCEPTANCE_SANDBOX_ROOT = path.join(os.tmpdir(), "xlc-acceptance-sandboxes");

function parsePrepArgs(argv = process.argv.slice(2)) {
    const flag = (name, def) => {
        const i = argv.indexOf(name);
        return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : def;
    };
    const port = Number(flag("--port", 6812));
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || DEFAULT_FORBIDDEN_PORTS.has(port)) {
        throw new Error(`[prep] 非法或禁止使用的端口: ${port}`);
    }
    const root = path.resolve(__dirname, "..");
    const dist = path.resolve(root, flag("--dist", "dist"));
    const rawWs = flag("--ws", path.join(ACCEPTANCE_SANDBOX_ROOT, `acc-${port}`));
    return {
        port,
        portStr: String(port),
        origin: `http://127.0.0.1:${port}`,
        root,
        dist,
        rawWs,
        noConfig: argv.includes("--no-config"),
    };
}

function resolveKernel() {
    return resolveVerifiedSiYuanKernel().kernel;
}

async function probe(origin) {
    try {
        const r = await fetch(`${origin}/api/system/version`, {method: "POST", headers: {"Content-Type": "application/json"}, body: "{}", signal: AbortSignal.timeout(1500)});
        return r.ok ? r.json() : null;
    } catch {
        return null;
    }
}

function api(origin, token, endpoint, payload = {}) {
    return fetch(`${origin}${endpoint}`, {
        signal: AbortSignal.timeout(10_000),
        method: "POST",
        headers: {"Content-Type": "application/json", ...(token ? {Authorization: `Token ${token}`} : {})},
        body: JSON.stringify(payload),
    }).then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status} @ ${endpoint}`);
        return r.json();
    });
}

function readToken(ws) {
    for (const p of [path.join(ws, "conf", "conf.json"), path.join(ws, "conf.json")]) {
        try {
            const conf = JSON.parse(fs.readFileSync(p, "utf8"));
            if (conf.api?.token) return conf.api.token;
        } catch {}
    }
    return "";
}

function prepareAcceptanceWorkspace(rawWs, {managedRoots = [ACCEPTANCE_SANDBOX_ROOT], fsOps = fs} = {}) {
    const {canonical} = assertManagedSandboxWorkspace(rawWs, {
        managedRoots,
        allowExactManagedRoot: false,
        fsOps,
    });
    if (fsOps.existsSync(canonical)) {
        const entries = fsOps.readdirSync(canonical);
        if (entries.length > 0) {
            safeRemoveManagedWorkspace(canonical, {
                expectedOwner: XLC_PREP_OWNER,
                managedRoots,
                allowExactManagedRoot: false,
                fsOps,
            });
        }
    }
    return canonical;
}

function waitKernel(origin, deadlineMs) {
    const deadline = Date.now() + deadlineMs;
    const poll = async () => {
        while (Date.now() < deadline) {
            const up = await probe(origin);
            if (up) return true;
            await new Promise((r) => setTimeout(r, 800));
        }
        return false;
    };
    return poll();
}

async function main(argv = process.argv.slice(2)) {
    const opts = parsePrepArgs(argv);
    const kernel = resolveKernel();
    const WS = prepareAcceptanceWorkspace(opts.rawWs);

    // 严禁复用未知端口占用者（fail-closed）
    const preListeners = getListeningPids(opts.port);
    if (preListeners.size > 0 || (await probe(opts.origin))) {
        throw new Error(`[prep] 端口 ${opts.port} 已被占用 (PIDs=[${[...preListeners].join(",")}])，拒绝启动或复用`);
    }

    // 1) 全新工作区 + 插件安装 + 写入 owner marker
    fs.mkdirSync(path.join(WS, "data", "plugins", "xiaolv-common"), {recursive: true});
    writeOwnerMarker(WS, {
        owner: XLC_PREP_OWNER,
        workspace: WS,
        port: opts.port,
        pid: process.pid,
        kernelPid: null,
        kernelCreatedAtMs: null,
        processCreationDate: "",
        startedAt: new Date().toISOString(),
        kernelPath: kernel,
    }, {managedRoots: [ACCEPTANCE_SANDBOX_ROOT], allowExactManagedRoot: false});
    fs.cpSync(opts.dist, path.join(WS, "data", "plugins", "xiaolv-common"), {recursive: true});
    console.log(`[prep] 工作区 ${WS}，插件已安装（dist ${fs.statSync(path.join(opts.dist, "index.js")).size}B）`);

    // 2) 启动内核（首次）
    const bootLog = () => fs.openSync(path.join(WS, ".kernel.log"), "a");
    let child = spawn(kernel, ["serve", "-w", WS, "--port", opts.portStr], {stdio: ["ignore", bootLog(), bootLog()], detached: true});
    child.unref();
    let procInfo = inspectProcessIdentity(child.pid);
    if (!procInfo || !isSiYuanKernelExecutablePath(procInfo.executablePath, kernel)) {
        throw new Error(`[prep] 首次启动 PID=${child.pid} 未通过 SiYuan-Kernel.exe 校验`);
    }
    writeOwnerMarker(WS, {
        owner: XLC_PREP_OWNER,
        workspace: WS,
        port: opts.port,
        pid: process.pid,
        kernelPid: child.pid,
        kernelCreatedAtMs: procInfo.creationTimeMs,
        processCreationDate: procInfo.processCreationDate || "",
        startedAt: new Date().toISOString(),
        kernelPath: procInfo.executablePath || kernel,
    }, {managedRoots: [ACCEPTANCE_SANDBOX_ROOT], allowExactManagedRoot: false});

    let up = await waitKernel(opts.origin, 30_000);
    if (!up) {
        await stopVerifiedKernel({
            pid: child.pid,
            port: opts.port,
            workspace: WS,
            expectedOwner: XLC_PREP_OWNER,
            kernelPath: kernel,
            createdAtMs: procInfo.creationTimeMs,
            managedRoots: [ACCEPTANCE_SANDBOX_ROOT],
        });
        throw new Error("[prep] 内核 30s 未就绪");
    }
    let token = readToken(WS);
    if (!token) {
        await stopVerifiedKernel({
            pid: child.pid,
            port: opts.port,
            workspace: WS,
            expectedOwner: XLC_PREP_OWNER,
            kernelPath: kernel,
            createdAtMs: procInfo.creationTimeMs,
            token: "",
            managedRoots: [ACCEPTANCE_SANDBOX_ROOT],
        });
        throw new Error("[prep] 令牌读取失败");
    }

    // 3) 信任 + 语言（经核验停止首次内核后写盘，再重启内核生效）
    const confPath = path.join(WS, "conf", "conf.json");
    const conf = JSON.parse(fs.readFileSync(confPath, "utf8"));
    conf.bazaar = conf.bazaar || {};
    conf.bazaar.trust = true;
    conf.lang = "zh-CN";
    fs.writeFileSync(confPath, JSON.stringify(conf, null, 2) + "\n");
    await stopVerifiedKernel({
        pid: child.pid,
        port: opts.port,
        workspace: WS,
        expectedOwner: XLC_PREP_OWNER,
        kernelPath: procInfo.executablePath || kernel,
        createdAtMs: procInfo.creationTimeMs,
        token,
        managedRoots: [ACCEPTANCE_SANDBOX_ROOT],
    });
    for (let i = 0; i < 30; i += 1) {
        if (getListeningPids(opts.port).size === 0) break;
        await new Promise((r) => setTimeout(r, 200));
    }

    child = spawn(kernel, ["serve", "-w", WS, "--port", opts.portStr], {stdio: ["ignore", bootLog(), bootLog()], detached: true});
    child.unref();
    procInfo = inspectProcessIdentity(child.pid);
    if (!procInfo || !isSiYuanKernelExecutablePath(procInfo.executablePath, kernel)) {
        throw new Error(`[prep] 重启后 PID=${child.pid} 未通过 SiYuan-Kernel.exe 校验`);
    }
    writeOwnerMarker(WS, {
        owner: XLC_PREP_OWNER,
        workspace: WS,
        port: opts.port,
        pid: process.pid,
        kernelPid: child.pid,
        kernelCreatedAtMs: procInfo.creationTimeMs,
        processCreationDate: procInfo.processCreationDate || "",
        startedAt: new Date().toISOString(),
        kernelPath: procInfo.executablePath || kernel,
    }, {managedRoots: [ACCEPTANCE_SANDBOX_ROOT], allowExactManagedRoot: false});

    up = await waitKernel(opts.origin, 45_000);
    if (!up) {
        await stopVerifiedKernel({
            pid: child.pid,
            port: opts.port,
            workspace: WS,
            expectedOwner: XLC_PREP_OWNER,
            kernelPath: kernel,
            createdAtMs: procInfo.creationTimeMs,
            managedRoots: [ACCEPTANCE_SANDBOX_ROOT],
        });
        throw new Error("[prep] 内核重启未就绪");
    }
    token = readToken(WS);

    // 4) 笔记本 + 库文档 + 侧车配置 + 启用插件
    const nb = await api(opts.origin, token, "/api/notebook/createNotebook", {name: "XLC验收"});
    const nbId = nb.data.notebook.id;
    const doc = await api(opts.origin, token, "/api/filetree/createDocWithMd", {notebook: nbId, path: "/常用内容库", markdown: "欢迎页"});
    const docId = String(doc.data ?? "");
    if (!/^\d{14}-[0-9a-z]{7}$/.test(docId)) {
        await stopVerifiedKernel({
            pid: child.pid,
            port: opts.port,
            workspace: WS,
            expectedOwner: XLC_PREP_OWNER,
            kernelPath: kernel,
            createdAtMs: procInfo.creationTimeMs,
            token,
            managedRoots: [ACCEPTANCE_SANDBOX_ROOT],
        });
        throw new Error("[prep] 建库文档失败");
    }
    const petalDir = path.join(WS, "data", "storage", "petal", "xiaolv-common");
    fs.mkdirSync(petalDir, {recursive: true});
    if (!opts.noConfig) {
        fs.writeFileSync(path.join(petalDir, "config.json"), JSON.stringify({configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: [docId], createdDocIds: [docId], configuredAt: Date.now()}));
    }
    for (const f of ["desktop", "browser-desktop"]) {
        await api(opts.origin, token, "/api/petal/setPetalEnabled", {frontend: f, packageName: "xiaolv-common", enabled: true});
    }

    console.log(`[prep] 就绪。`);
    console.log(`PREP_RESULT origin=${opts.origin} token=${token} doc=${docId} ws=${WS} kernelPid=${child.pid}`);
    // 内核保持运行，由 real-acceptance 校验完整归属后调用 graceful exit 关闭
}

module.exports = {
    XLC_PREP_OWNER,
    ACCEPTANCE_SANDBOX_ROOT,
    parsePrepArgs,
    prepareAcceptanceWorkspace,
};

if (require.main === module) {
    main().catch((err) => {
        console.error(`[prep] ${err.message}`);
        process.exit(1);
    });
}
