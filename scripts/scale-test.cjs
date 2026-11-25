// R155 规模性能实证驱动：全新隔离内核 + 库文档 → 打包 scale-entry → 运行 → 清理。
// 用法：node scripts/scale-test.cjs [--n 2000] [--port 6816]
"use strict";

const {spawn} = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const esbuild = require("esbuild");
const {
    DEFAULT_FORBIDDEN_PORTS,
    assertManagedSandboxWorkspace,
    getListeningPids,
    inspectProcessIdentity,
    isSiYuanKernelExecutablePath,
    resolveVerifiedSiYuanKernel,
    safeRemoveManagedWorkspace,
    stopVerifiedKernel,
    writeOwnerMarker,
} = require("./lib/isolated-sandbox-guard.cjs");

const XLC_SCALE_OWNER = "xiaolv-common-scale-test";
const SCALE_SANDBOX_ROOT = path.join(os.tmpdir(), "xlc-scale-sandboxes");

function parseScaleArgs(argv = process.argv.slice(2)) {
    const flag = (name, def) => {
        const i = argv.indexOf(name);
        return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : def;
    };
    const port = Number(flag("--port", 6816));
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || DEFAULT_FORBIDDEN_PORTS.has(port)) {
        throw new Error(`[scale] 非法或禁止使用的端口: ${port}`);
    }
    const root = path.resolve(__dirname, "..");
    return {
        port,
        portStr: String(port),
        origin: `http://127.0.0.1:${port}`,
        nItems: String(flag("--n", 2000)),
        root,
        distDir: path.join(root, "dist"),
        rawWs: flag("--ws", path.join(SCALE_SANDBOX_ROOT, `scale-${port}`)),
    };
}

function prepareScaleWorkspace(rawWs, {managedRoots = [SCALE_SANDBOX_ROOT], fsOps = fs} = {}) {
    const {canonical} = assertManagedSandboxWorkspace(rawWs, {
        managedRoots,
        allowExactManagedRoot: false,
        fsOps,
    });
    if (fsOps.existsSync(canonical)) {
        const entries = fsOps.readdirSync(canonical);
        if (entries.length > 0) {
            safeRemoveManagedWorkspace(canonical, {
                expectedOwner: XLC_SCALE_OWNER,
                managedRoots,
                allowExactManagedRoot: false,
                fsOps,
            });
        }
    }
    return canonical;
}

async function probe(origin) {
    try {
        const r = await fetch(`${origin}/api/system/version`, {method: "POST", headers: {"Content-Type": "application/json"}, body: "{}", signal: AbortSignal.timeout(1500)});
        return r.ok ? r.json() : null;
    } catch { return null; }
}
async function api(origin, token, endpoint, payload = {}) {
    const r = await fetch(`${origin}${endpoint}`, {method: "POST", headers: {"Content-Type": "application/json", ...(token ? {Authorization: `Token ${token}`} : {})}, body: JSON.stringify(payload)});
    if (!r.ok) throw new Error(`HTTP ${r.status} @ ${endpoint}`);
    return r.json();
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

async function main(argv = process.argv.slice(2)) {
    const opts = parseScaleArgs(argv);
    const {kernel} = resolveVerifiedSiYuanKernel();
    const WS = prepareScaleWorkspace(opts.rawWs);

    const preListeners = getListeningPids(opts.port);
    if (preListeners.size > 0 || (await probe(opts.origin))) {
        throw new Error(`[scale] 端口 ${opts.port} 已被占用 (PIDs=[${[...preListeners].join(",")}])，拒绝启动或复用`);
    }

    fs.mkdirSync(path.join(WS, "data", "plugins", "xiaolv-common"), {recursive: true});
    writeOwnerMarker(WS, {
        owner: XLC_SCALE_OWNER,
        workspace: WS,
        port: opts.port,
        pid: process.pid,
        kernelPid: null,
        kernelCreatedAtMs: null,
        processCreationDate: "",
        startedAt: new Date().toISOString(),
        kernelPath: kernel,
    }, {managedRoots: [SCALE_SANDBOX_ROOT], allowExactManagedRoot: false});
    fs.cpSync(opts.distDir, path.join(WS, "data", "plugins", "xiaolv-common"), {recursive: true});
    console.log(`[scale] 工作区 ${WS}，插件已安装（dist）`);

    const bootLog = () => fs.openSync(path.join(WS, ".kernel.log"), "a");
    const child = spawn(kernel, ["serve", "-w", WS, "--port", opts.portStr], {stdio: ["ignore", bootLog(), bootLog()]});
    const procInfo = inspectProcessIdentity(child.pid);
    if (!procInfo || !isSiYuanKernelExecutablePath(procInfo.executablePath, kernel)) {
        throw new Error(`[scale] 启动 PID=${child.pid} 未通过 SiYuan-Kernel.exe 身份校验`);
    }
    writeOwnerMarker(WS, {
        owner: XLC_SCALE_OWNER,
        workspace: WS,
        port: opts.port,
        pid: process.pid,
        kernelPid: child.pid,
        kernelCreatedAtMs: procInfo.creationTimeMs,
        processCreationDate: procInfo.processCreationDate || "",
        startedAt: new Date().toISOString(),
        kernelPath: procInfo.executablePath || kernel,
    }, {managedRoots: [SCALE_SANDBOX_ROOT], allowExactManagedRoot: false});

    let up = null;
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && !up) {
        await new Promise((r) => setTimeout(r, 800));
        up = await probe(opts.origin);
    }
    if (!up) {
        await stopVerifiedKernel({
            pid: child.pid,
            port: opts.port,
            workspace: WS,
            expectedOwner: XLC_SCALE_OWNER,
            kernelPath: kernel,
            createdAtMs: procInfo.creationTimeMs,
            managedRoots: [SCALE_SANDBOX_ROOT],
        });
        throw new Error("[scale] 内核 30s 未就绪");
    }

    const token = readToken(WS);
    if (!token) {
        await stopVerifiedKernel({
            pid: child.pid,
            port: opts.port,
            workspace: WS,
            expectedOwner: XLC_SCALE_OWNER,
            kernelPath: kernel,
            createdAtMs: procInfo.creationTimeMs,
            managedRoots: [SCALE_SANDBOX_ROOT],
        });
        throw new Error("[scale] 令牌读取失败");
    }

    const nb = await api(opts.origin, token, "/api/notebook/createNotebook", {name: "XLC规模"});
    const nbId = nb.data?.notebook?.id || nb.data?.id || "";
    await api(opts.origin, token, "/api/notebook/openNotebook", {notebook: nbId});
    await new Promise((r) => setTimeout(r, 600));
    const doc = await api(opts.origin, token, "/api/filetree/createDocWithMd", {notebook: nbId, path: "/常用内容库", markdown: "欢迎页"});
    const docId = String(doc.data);
    const petalDir = path.join(WS, "data", "storage", "petal", "xiaolv-common");
    fs.mkdirSync(petalDir, {recursive: true});
    fs.writeFileSync(path.join(petalDir, "config.json"), JSON.stringify({configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: [docId], createdDocIds: [docId], configuredAt: Date.now()}));

    // 打包 scale-entry（TS → CJS）并运行
    const entry = path.join(__dirname, "harness", "scale-entry.ts");
    const outfile = path.join(WS, "scale-entry.cjs");
    esbuild.buildSync({entryPoints: [entry], outfile, bundle: true, format: "cjs", platform: "node", target: "node18", logLevel: "silent"});
    let exitCode = 1;
    await new Promise((resolve) => {
        const proc = spawn(process.execPath, [outfile], {stdio: "inherit", env: {...process.env, IT_ORIGIN: opts.origin, IT_TOKEN: token, IT_DOC: docId, IT_N: opts.nItems}});
        proc.on("exit", (code) => {
            exitCode = code ?? 0;
            resolve(exitCode);
        });
    });

    console.log("[scale] 关闭隔离内核");
    await stopVerifiedKernel({
        pid: child.pid,
        port: opts.port,
        workspace: WS,
        expectedOwner: XLC_SCALE_OWNER,
        kernelPath: procInfo.executablePath || kernel,
        createdAtMs: procInfo.creationTimeMs,
        token,
        managedRoots: [SCALE_SANDBOX_ROOT],
    });
    process.exit(exitCode);
}

module.exports = {
    XLC_SCALE_OWNER,
    SCALE_SANDBOX_ROOT,
    parseScaleArgs,
    prepareScaleWorkspace,
};

if (require.main === module) {
    main().catch((err) => {
        console.error(err.message);
        process.exit(1);
    });
}
