// 真内核集成测试（R140）：起隔离内核 → 建库文档 → 打包 integration-entry.ts →
// 让 library.ts 全生命周期（索引/CRUD/搜索/健康/往返）对真实内核跑一遍 → 关内核。
// 用法：node scripts/integration-kernel.cjs（零 npm 依赖，需本机思源内核，见 e2e-isolated 说明）。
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
    stopVerifiedKernel,
    verifyOwnedKernelProcess,
    verifyOwnerMarker,
    writeOwnerMarker,
} = require("./lib/isolated-sandbox-guard.cjs");

const ROOT = path.resolve(__dirname, "..");
const XLC_IT_OWNER = "xiaolv-common-integration-kernel";
const IT_SANDBOX_ROOT = path.join(os.tmpdir(), "xiaolv-common-it-sandboxes");

function parseItConfig(env = process.env) {
    const port = Number(env.IT_PORT || 16807);
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || DEFAULT_FORBIDDEN_PORTS.has(port)) {
        throw new Error(`[it] 非法或禁止使用的端口: ${port}`);
    }
    const rawWs = env.IT_WS || path.join(IT_SANDBOX_ROOT, `it-${port}`);
    return {
        port,
        portStr: String(port),
        origin: `http://127.0.0.1:${port}`,
        rawWs,
    };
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

function verifyOrRefuseExistingItKernel(ws, port, deps = {}) {
    const managedRoots = deps.managedRoots || [IT_SANDBOX_ROOT];
    const fsOps = deps.fsOps || fs;
    const {canonical} = assertManagedSandboxWorkspace(ws, {
        managedRoots,
        allowExactManagedRoot: false,
        fsOps,
    });
    const listeners = getListeningPids(port, {
        platform: deps.platform ?? process.platform,
        portProbeFn: deps.portProbeFn || null,
    });
    if (listeners.size === 0) {
        return {occupied: false, reused: false, canonicalWs: canonical};
    }

    // 端口有监听者：绝不盲目复用未知监听者！必须核验 owner marker + 完整 OS 进程归属！
    let marker;
    try {
        ({marker} = verifyOwnerMarker(canonical, {
            expectedOwner: XLC_IT_OWNER,
            managedRoots,
            allowExactManagedRoot: false,
            fsOps,
        }));
    } catch (err) {
        throw new Error(`[it] 端口 ${port} 已被未受管监听者占用，拒绝复用或写入: ${err.message}`);
    }

    const ownership = verifyOwnedKernelProcess({
        pid: Number(marker.kernelPid),
        expectedPort: port,
        expectedWorkspace: canonical,
        expectedKernelPath: marker.kernelPath || "",
        expectedCreatedAtMs: marker.kernelCreatedAtMs,
        expectedProcessCreationDate: marker.processCreationDate || "",
        managedRoots,
        allowExactManagedRoot: false,
        platform: deps.platform ?? process.platform,
        portProbeFn: deps.portProbeFn || null,
        processInspectorFn: deps.processInspectorFn || null,
        fsOps,
    });
    if (!ownership.owned) {
        throw new Error(`[it] 端口 ${port} 监听进程未通过归属核验 (${ownership.reason})，拒绝复用或写入`);
    }
    return {occupied: true, reused: true, canonicalWs: canonical, marker, ownership};
}

async function main() {
    const cfg = parseItConfig();
    const {kernel: kernelExe} = resolveVerifiedSiYuanKernel();
    const state = verifyOrRefuseExistingItKernel(cfg.rawWs, cfg.port);
    const ws = state.canonicalWs;

    let child = null;
    let procInfo = null;
    if (state.reused) {
        console.log(`[it] 经完整归属核验后复用受管隔离内核 ${cfg.origin} (PID=${state.marker.kernelPid})`);
    } else {
        if (fs.existsSync(ws)) {
            const entries = fs.readdirSync(ws);
            if (entries.length > 0) {
                verifyOwnerMarker(ws, {
                    expectedOwner: XLC_IT_OWNER,
                    managedRoots: [IT_SANDBOX_ROOT],
                    allowExactManagedRoot: false,
                });
            }
        }
        fs.mkdirSync(ws, {recursive: true});
        writeOwnerMarker(ws, {
            owner: XLC_IT_OWNER,
            workspace: ws,
            port: cfg.port,
            pid: process.pid,
            kernelPid: null,
            kernelCreatedAtMs: null,
            processCreationDate: "",
            startedAt: new Date().toISOString(),
            kernelPath: kernelExe,
        }, {managedRoots: [IT_SANDBOX_ROOT], allowExactManagedRoot: false});

        const log = fs.openSync(path.join(ws, ".kernel.log"), "a");
        child = spawn(kernelExe, ["serve", "-w", ws, "--port", cfg.portStr], {stdio: ["ignore", log, log]});
        procInfo = inspectProcessIdentity(child.pid);
        if (!procInfo || !isSiYuanKernelExecutablePath(procInfo.executablePath, kernelExe)) {
            throw new Error(`[it] 启动 PID=${child.pid} 未通过 SiYuan-Kernel.exe 身份校验`);
        }
        writeOwnerMarker(ws, {
            owner: XLC_IT_OWNER,
            workspace: ws,
            port: cfg.port,
            pid: process.pid,
            kernelPid: child.pid,
            kernelCreatedAtMs: procInfo.creationTimeMs,
            processCreationDate: procInfo.processCreationDate || "",
            startedAt: new Date().toISOString(),
            kernelPath: procInfo.executablePath || kernelExe,
        }, {managedRoots: [IT_SANDBOX_ROOT], allowExactManagedRoot: false});

        let up = null;
        const deadline = Date.now() + 30_000;
        while (Date.now() < deadline && !up) {
            await new Promise((r) => setTimeout(r, 800));
            up = await probe(cfg.origin);
        }
        if (!up) {
            await stopVerifiedKernel({
                pid: child.pid,
                port: cfg.port,
                workspace: ws,
                expectedOwner: XLC_IT_OWNER,
                kernelPath: kernelExe,
                createdAtMs: procInfo.creationTimeMs,
                managedRoots: [IT_SANDBOX_ROOT],
            });
            throw new Error("[it] 内核 30s 未就绪");
        }
    }

    const token = readToken(ws);
    if (!token) {
        if (child?.pid && procInfo) {
            await stopVerifiedKernel({
                pid: child.pid,
                port: cfg.port,
                workspace: ws,
                expectedOwner: XLC_IT_OWNER,
                kernelPath: kernelExe,
                createdAtMs: procInfo.creationTimeMs,
                managedRoots: [IT_SANDBOX_ROOT],
            });
        }
        throw new Error("[it] 无法读取内核令牌");
    }

    // 笔记本与库文档
    let nb = (await api(cfg.origin, token, "/api/notebook/lsNotebooks")).data?.notebooks?.find((n) => !n.closed);
    if (!nb) {
        await api(cfg.origin, token, "/api/notebook/createNotebook", {name: "xiaolv-it"});
        nb = (await api(cfg.origin, token, "/api/notebook/lsNotebooks")).data?.notebooks?.find((n) => !n.closed);
    }
    const docTitle = `XLC集成测试库 ${Date.now()}`;
    let docId = "";
    for (let attempt = 0; attempt < 30 && !/^\d{14}-[0-9a-z]{7}$/.test(docId); attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, 1000));
        docId = String((await api(cfg.origin, token, "/api/filetree/createDocWithMd", {notebook: nb.id, path: `/${docTitle}`, markdown: ""})).data ?? "");
    }
    if (!/^\d{14}-[0-9a-z]{7}$/.test(docId)) {
        if (child?.pid && procInfo) {
            await stopVerifiedKernel({
                pid: child.pid,
                port: cfg.port,
                workspace: ws,
                expectedOwner: XLC_IT_OWNER,
                kernelPath: kernelExe,
                createdAtMs: procInfo.creationTimeMs,
                token,
                managedRoots: [IT_SANDBOX_ROOT],
            });
        }
        throw new Error("[it] 建库文档失败");
    }
    console.log(`[it] 库文档 ${docId}`);

    const entry = path.join(__dirname, "harness", "integration-entry.ts");
    const outfile = path.join(ws, "integration-entry.cjs");
    esbuild.buildSync({entryPoints: [entry], outfile, bundle: true, format: "cjs", platform: "node", target: "node18", logLevel: "silent"});
    const exitCode = await new Promise((resolve) => {
        const proc = spawn(process.execPath, [outfile], {stdio: "inherit", env: {...process.env, IT_ORIGIN: cfg.origin, IT_TOKEN: token, IT_DOC: docId}});
        proc.on("exit", (code) => resolve(code ?? 1));
    });

    try {
        await api(cfg.origin, token, "/api/filetree/removeDoc", {notebook: nb.id, path: `/${docId}.sy`});
    } catch {}
    if (child?.pid && procInfo) {
        console.log("[it] 经核验关闭隔离内核");
        await stopVerifiedKernel({
            pid: child.pid,
            port: cfg.port,
            workspace: ws,
            expectedOwner: XLC_IT_OWNER,
            kernelPath: procInfo.executablePath || kernelExe,
            createdAtMs: procInfo.creationTimeMs,
            token,
            managedRoots: [IT_SANDBOX_ROOT],
        });
    }
    process.exit(exitCode);
}

module.exports = {
    XLC_IT_OWNER,
    IT_SANDBOX_ROOT,
    parseItConfig,
    verifyOrRefuseExistingItKernel,
};

if (require.main === module) {
    main().catch((err) => {
        console.error(`[it] ${err.message}`);
        process.exit(1);
    });
}
