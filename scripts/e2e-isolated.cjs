// 独立后台 E2E（B-001 解除方案，R136）：用本机思源自带内核起一个隔离实例——
// 独立工作区 + 独立端口（默认 16806），令牌直接从测试工作区 conf 读出，不触碰正在运行的
// 主思源实例，无需用户授权令牌。默认跑 acceptance，可用 --discovery-only 跑发现验收。
//
// 全链路 Fail-Closed 归属围栏：
// 1. 强制受管沙箱根（E2E_SANDBOX_ROOTS）+ canonical realpath + 祖先无重解析点；
// 2. 专属 owner marker（.xiaolv-sandbox-owner.json）+ 实际写/日志/读取路径 assertSafeManagedTargetPath 逐段核验；
// 3. 启动后每次 HTTP 写入前校验本次 spawned PID & 回环监听归属，绝不向未知进程写入；
// 4. 退出清理走 stopVerifiedKernel（二次重验归属防 PID 重用）。
//
// 用法：node scripts/e2e-isolated.cjs [--discovery-only] [--keep] [--port 16806] [--kernel <内核exe路径>]
"use strict";

const {spawn} = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
    DEFAULT_FORBIDDEN_PORTS,
    OWNER_MARKER_FILE,
    assertLoopbackHttpOrigin,
    assertManagedSandboxWorkspace,
    assertSafeManagedTargetPath,
    getListeningPids,
    inspectProcessIdentity,
    isSiYuanKernelExecutablePath,
    resolveCanonicalPath,
    resolveVerifiedSiYuanKernel,
    stopVerifiedKernel,
    verifyOwnedKernelProcess,
    verifyOwnerMarker,
    writeOwnerMarker,
} = require("./lib/isolated-sandbox-guard.cjs");

const XLC_E2E_OWNER = "xiaolv-common-e2e-isolated";
const DEFAULT_E2E_PORT = 16806;
const E2E_SANDBOX_ROOTS = [
    path.join("D:\\Temp", "xiaolv-e2e-ws"),
    path.join("D:\\Temp", "xlc-e2e-sandboxes"),
    path.join(os.tmpdir(), "xiaolv-e2e-ws"),
    path.join(os.tmpdir(), "xlc-e2e-sandboxes"),
];

function parseE2eConfig(argv = process.argv.slice(2), env = process.env, {fsOps = fs} = {}) {
    const flag = (name) => {
        const i = argv.indexOf(name);
        return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : "") : null;
    };
    const keep = argv.includes("--keep");
    const discoveryOnly = argv.includes("--discovery-only");
    const kernelArg = flag("--kernel") || "";
    const rawPort = String(flag("--port") || env.SIYUAN_E2E_PORT || DEFAULT_E2E_PORT);
    if (!/^\d+$/.test(rawPort)) {
        throw new Error(`[SANDBOX-PORT] 非法端口参数: ${rawPort}`);
    }
    const port = Number(rawPort);
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || DEFAULT_FORBIDDEN_PORTS.has(port)) {
        throw new Error(`[SANDBOX-PORT] 非法或禁止使用的隔离端口: ${rawPort}`);
    }
    const {origin} = assertLoopbackHttpOrigin(`http://127.0.0.1:${port}`, DEFAULT_FORBIDDEN_PORTS);

    const rawWs = env.SIYUAN_E2E_WS
        ? env.SIYUAN_E2E_WS
        : (fsOps.existsSync("D:\\Temp") || fsOps.existsSync("D:\\"))
            ? path.join("D:\\Temp", "xiaolv-e2e-ws")
            : path.join(os.tmpdir(), "xiaolv-e2e-ws");

    return {
        keep,
        discoveryOnly,
        kernelArg,
        port,
        portStr: String(port),
        origin,
        rawWs,
    };
}

function resolveE2eKernel(kernelArg = "", {env = process.env, fsOps = fs} = {}) {
    if (kernelArg) {
        if (!fsOps.existsSync(kernelArg) || !isSiYuanKernelExecutablePath(kernelArg, "", fsOps)) {
            throw new Error(`[SANDBOX-SECURITY] --kernel 未指向合法 SiYuan-Kernel.exe: ${kernelArg}`);
        }
        const canonicalKernel = resolveCanonicalPath(kernelArg, fsOps);
        return {kernel: canonicalKernel, appDir: path.resolve(path.dirname(canonicalKernel), "..")};
    }
    if (env.SIYUAN_KERNEL) {
        if (!fsOps.existsSync(env.SIYUAN_KERNEL) || !isSiYuanKernelExecutablePath(env.SIYUAN_KERNEL, "", fsOps)) {
            throw new Error(`[SANDBOX-SECURITY] SIYUAN_KERNEL 未指向合法 SiYuan-Kernel.exe: ${env.SIYUAN_KERNEL}`);
        }
        const canonicalKernel = resolveCanonicalPath(env.SIYUAN_KERNEL, fsOps);
        return {kernel: canonicalKernel, appDir: path.resolve(path.dirname(canonicalKernel), "..")};
    }
    return resolveVerifiedSiYuanKernel();
}

function prepareHermeticKernelHome(canonicalWs, {env = process.env, fsOps = fs} = {}) {
    const homeDir = assertSafeManagedTargetPath(path.join(canonicalWs, ".xlc-hermetic-home"), canonicalWs, {
        fsOps,
        checkExistingTree: false,
    });
    const tmpDir = assertSafeManagedTargetPath(path.join(canonicalWs, ".xlc-hermetic-tmp"), canonicalWs, {
        fsOps,
        checkExistingTree: false,
    });
    for (const dir of [
        homeDir,
        path.join(homeDir, ".config", "siyuan"),
        path.join(homeDir, "AppData", "Roaming"),
        path.join(homeDir, "AppData", "Local"),
        tmpDir,
    ]) {
        fsOps.mkdirSync(dir, {recursive: true});
    }
    const hermeticEnv = {
        ...env,
        USERPROFILE: homeDir,
        HOME: homeDir,
        XDG_CONFIG_HOME: path.join(homeDir, ".config"),
        APPDATA: path.join(homeDir, "AppData", "Roaming"),
        LOCALAPPDATA: path.join(homeDir, "AppData", "Local"),
        TEMP: tmpDir,
        TMP: tmpDir,
        TMPDIR: tmpDir,
    };
    return {homeDir, tmpDir, hermeticEnv};
}

function assertE2eWorkspaceTargetsSafe(canonicalWs, fsOps = fs) {
    assertSafeManagedTargetPath(path.join(canonicalWs, "conf", "conf.json"), canonicalWs, {fsOps, checkExistingTree: false});
    assertSafeManagedTargetPath(path.join(canonicalWs, "conf.json"), canonicalWs, {fsOps, checkExistingTree: false});
    assertSafeManagedTargetPath(path.join(canonicalWs, "data", "plugins", "xiaolv-common"), canonicalWs, {fsOps, checkExistingTree: true});
    assertSafeManagedTargetPath(path.join(canonicalWs, "data", "storage", "petal", "petals.json"), canonicalWs, {fsOps, checkExistingTree: false});
    assertSafeManagedTargetPath(path.join(canonicalWs, ".kernel.log"), canonicalWs, {fsOps, checkExistingTree: false});
    assertSafeManagedTargetPath(path.join(canonicalWs, OWNER_MARKER_FILE), canonicalWs, {fsOps, checkExistingTree: false});
}

function prepareE2eWorkspace(
    rawWs,
    {
        managedRoots = E2E_SANDBOX_ROOTS,
        allowExactManagedRoot = true,
        fsOps = fs,
    } = {},
) {
    const {canonical} = assertManagedSandboxWorkspace(rawWs, {
        managedRoots,
        allowExactManagedRoot,
        fsOps,
    });
    if (fsOps.existsSync(canonical)) {
        const entries = fsOps.readdirSync(canonical);
        if (entries.length > 0) {
            verifyOwnerMarker(canonical, {
                expectedOwner: XLC_E2E_OWNER,
                managedRoots,
                allowExactManagedRoot,
                fsOps,
            });
        }
        assertE2eWorkspaceTargetsSafe(canonical, fsOps);
    }
    fsOps.mkdirSync(canonical, {recursive: true});
    assertE2eWorkspaceTargetsSafe(canonical, fsOps);
    return canonical;
}

function openE2eKernelLog(
    workspace,
    {
        managedRoots = E2E_SANDBOX_ROOTS,
        allowExactManagedRoot = true,
        fsOps = fs,
    } = {},
) {
    const {canonical} = assertManagedSandboxWorkspace(workspace, {
        managedRoots,
        allowExactManagedRoot,
        fsOps,
    });
    const logPath = assertSafeManagedTargetPath(path.join(canonical, ".kernel.log"), canonical, {
        fsOps,
        checkExistingTree: false,
    });
    const logFd = fsOps.openSync(logPath, "a");
    return {logPath, logFd};
}

function readToken(
    ws,
    {
        managedRoots = E2E_SANDBOX_ROOTS,
        allowExactManagedRoot = true,
        fsOps = fs,
    } = {},
) {
    const {canonical} = assertManagedSandboxWorkspace(ws, {
        managedRoots,
        allowExactManagedRoot,
        fsOps,
    });
    for (const rawPath of [path.join(canonical, "conf", "conf.json"), path.join(canonical, "conf.json")]) {
        const safePath = assertSafeManagedTargetPath(rawPath, canonical, {fsOps, checkExistingTree: false});
        try {
            if (!fsOps.existsSync(safePath)) continue;
            const conf = JSON.parse(fsOps.readFileSync(safePath, "utf8"));
            const token = conf.api?.token ?? conf.apiToken ?? "";
            if (token) return token;
        } catch (err) {
            if (err && String(err.message || "").includes("[SANDBOX-")) throw err;
        }
    }
    return "";
}

function verifySpawnedE2eListener({
    origin,
    port,
    workspace,
    spawnedPid,
    kernelPath = "",
    kernelCreatedAtMs,
    processCreationDate = "",
    managedRoots = E2E_SANDBOX_ROOTS,
    allowExactManagedRoot = true,
    platform = process.platform,
    portProbeFn = null,
    processInspectorFn = null,
    fsOps = fs,
} = {}) {
    const {origin: safeOrigin, port: parsedPort} = assertLoopbackHttpOrigin(origin, DEFAULT_FORBIDDEN_PORTS);
    if (parsedPort !== Number(port)) {
        throw new Error(`[SANDBOX-SECURITY] E2E origin 端口 (${parsedPort}) 与目标端口 (${port}) 不一致`);
    }
    const numPid = Number(spawnedPid);
    if (!Number.isSafeInteger(numPid) || numPid <= 4) {
        throw new Error(`[SANDBOX-SECURITY] E2E 启动内核 PID 无效 (${spawnedPid})，拒绝 HTTP 写入`);
    }
    const {canonical, marker} = verifyOwnerMarker(workspace, {
        expectedOwner: XLC_E2E_OWNER,
        managedRoots,
        allowExactManagedRoot,
        fsOps,
    });
    if (marker.kernelPid !== null && marker.kernelPid !== undefined && Number(marker.kernelPid) !== numPid) {
        throw new Error(`[SANDBOX-SECURITY] E2E owner marker kernelPid (${marker.kernelPid}) 与本次 spawned PID (${numPid}) 不一致，拒绝 HTTP 写入`);
    }
    const ownership = verifyOwnedKernelProcess({
        pid: numPid,
        expectedPort: parsedPort,
        expectedWorkspace: canonical,
        expectedKernelPath: kernelPath || marker.kernelPath || "",
        expectedCreatedAtMs: kernelCreatedAtMs ?? marker.kernelCreatedAtMs,
        expectedProcessCreationDate: processCreationDate || marker.processCreationDate || "",
        managedRoots,
        allowExactManagedRoot,
        platform,
        portProbeFn,
        processInspectorFn,
        fsOps,
    });
    if (!ownership.owned) {
        throw new Error(`[SANDBOX-SECURITY] E2E 监听归属校验失败 (${ownership.reason})，拒绝后续 HTTP 写入`);
    }
    return {
        origin: safeOrigin,
        port: parsedPort,
        workspace: canonical,
        pid: numPid,
        marker,
        ownership,
    };
}

async function probe(origin, {fetchImpl = globalThis.fetch} = {}) {
    try {
        const resp = await fetchImpl(`${origin}/api/system/version`, {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: "{}",
            signal: AbortSignal.timeout(1500),
        });
        return resp.ok ? await resp.json() : null;
    } catch {
        return null;
    }
}

async function api(origin, token, endpoint, payload = {}, {fetchImpl = globalThis.fetch, verifyListenerFn = null} = {}) {
    assertLoopbackHttpOrigin(origin, DEFAULT_FORBIDDEN_PORTS);
    if (typeof verifyListenerFn !== "function") {
        throw new Error("[SANDBOX-SECURITY] E2E HTTP 写入缺少监听归属校验回调，拒绝发送请求");
    }
    verifyListenerFn();
    const r = await fetchImpl(`${origin}${endpoint}`, {
        method: "POST",
        headers: {"Content-Type": "application/json", ...(token ? {Authorization: `Token ${token}`} : {})},
        body: JSON.stringify(payload),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status} @ ${endpoint}`);
    return r.json();
}

async function warmupAndSeedE2eNotebook(
    origin,
    token,
    {
        fetchImpl = globalThis.fetch,
        verifyListenerFn = null,
        sleepFn = (ms) => new Promise((r) => setTimeout(r, ms)),
    } = {},
) {
    const callApi = (endpoint, payload = {}) => api(origin, token, endpoint, payload, {fetchImpl, verifyListenerFn});
    let nb = await callApi("/api/notebook/lsNotebooks");
    let list = (nb.data?.notebooks ?? []).filter((n) => !n.closed);
    if (list.length === 0) {
        await callApi("/api/notebook/createNotebook", {name: "xiaolv-e2e"});
        console.log('[isolated] 空工作区，已创建笔记本 "xiaolv-e2e"');
        nb = await callApi("/api/notebook/lsNotebooks");
        list = (nb.data?.notebooks ?? []).filter((n) => !n.closed);
    }
    const nbId = list[0]?.id || "";
    if (nbId) {
        for (let i = 0; i < 30; i++) {
            const probeDoc = await callApi("/api/filetree/createDocWithMd", {
                notebook: nbId,
                path: `/__xlc_warmup_${Date.now()}`,
                markdown: "",
            });
            if (probeDoc && probeDoc.code === 0 && probeDoc.data) {
                await callApi("/api/filetree/removeDoc", {notebook: nbId, path: `/${probeDoc.data}.sy`});
                break;
            }
            await sleepFn(800);
        }
    }
    return {nbId};
}

async function runE2eIsolated(deps = {}) {
    const fsOps = deps.fsOps || fs;
    const argv = deps.argv || process.argv.slice(2);
    const env = deps.env || process.env;
    const managedRoots = deps.managedRoots || E2E_SANDBOX_ROOTS;
    const allowExactManagedRoot = deps.allowExactManagedRoot ?? true;
    const platform = deps.platform ?? process.platform;
    const fetchImpl = deps.fetchImpl || globalThis.fetch;
    const portProbeFn = deps.portProbeFn || null;
    const processInspectorFn = deps.processInspectorFn || null;
    const spawnFn = deps.spawnFn || spawn;
    const killFn = deps.killFn || null;
    const sleepFn = deps.sleepFn || ((ms) => new Promise((r) => setTimeout(r, ms)));

    const cfg = parseE2eConfig(argv, env, {fsOps});
    // 1. Fail-closed workspace & target path checks BEFORE any mkdir / open / spawn / HTTP!
    const canonicalWs = prepareE2eWorkspace(cfg.rawWs, {
        managedRoots,
        allowExactManagedRoot,
        fsOps,
    });

    const resolveKernelFn = deps.resolveKernelFn || (() => resolveE2eKernel(cfg.kernelArg, {env, fsOps}));
    const {kernel} = resolveKernelFn();

    const preListeners = getListeningPids(cfg.port, {platform, portProbeFn});
    if (preListeners.size > 0 || (await probe(cfg.origin, {fetchImpl}))) {
        throw new Error(`[SANDBOX-SECURITY] 端口 ${cfg.port} 已有监听或内核 (PIDs=[${[...preListeners].join(",")}])；拒绝写入非隔离或未知工作区`);
    }

    const {logPath, logFd} = openE2eKernelLog(canonicalWs, {
        managedRoots,
        allowExactManagedRoot,
        fsOps,
    });
    const startedAt = new Date().toISOString();
    writeOwnerMarker(canonicalWs, {
        owner: XLC_E2E_OWNER,
        workspace: canonicalWs,
        port: cfg.port,
        pid: process.pid,
        kernelPid: null,
        kernelCreatedAtMs: null,
        processCreationDate: "",
        startedAt,
        kernelPath: kernel,
    }, {managedRoots, allowExactManagedRoot, fsOps});

    const {homeDir, hermeticEnv} = prepareHermeticKernelHome(canonicalWs, {env, fsOps});

    console.log(`[isolated] 启动隔离内核：${kernel}`);
    console.log(`[isolated]   工作区 ${canonicalWs}`);
    console.log(`[isolated]   隔离家 ${homeDir}`);
    console.log(`[isolated]   端口   ${cfg.portStr}（日志 ${logPath}）`);

    const child = spawnFn(kernel, [
        "serve",
        "-w", canonicalWs,
        "--home-dir", homeDir,
        "--port", cfg.portStr,
        "--fixed-port=false",
    ], {
        stdio: ["ignore", logFd, logFd],
        env: hermeticEnv,
        windowsHide: true,
    });
    const spawnedPid = Number(child?.pid);
    const spawnedProc = inspectProcessIdentity(spawnedPid, {platform, processInspectorFn, fsOps});
    if (!spawnedProc || !isSiYuanKernelExecutablePath(spawnedProc.executablePath, kernel, fsOps)) {
        throw new Error(`[SANDBOX-SECURITY] 启动后的 PID=${spawnedPid} 未通过 SiYuan-Kernel.exe 身份核验`);
    }

    writeOwnerMarker(canonicalWs, {
        owner: XLC_E2E_OWNER,
        workspace: canonicalWs,
        port: cfg.port,
        pid: process.pid,
        kernelPid: spawnedPid,
        kernelCreatedAtMs: spawnedProc.creationTimeMs,
        processCreationDate: spawnedProc.processCreationDate || "",
        startedAt,
        kernelPath: spawnedProc.executablePath || kernel,
    }, {managedRoots, allowExactManagedRoot, fsOps});

    const verifyListener = () => verifySpawnedE2eListener({
        origin: cfg.origin,
        port: cfg.port,
        workspace: canonicalWs,
        spawnedPid,
        kernelPath: spawnedProc.executablePath || kernel,
        kernelCreatedAtMs: spawnedProc.creationTimeMs,
        processCreationDate: spawnedProc.processCreationDate || "",
        managedRoots,
        allowExactManagedRoot,
        platform,
        portProbeFn,
        processInspectorFn,
        fsOps,
    });

    const stopThisKernel = async (tokenValue = "") => stopVerifiedKernel({
        pid: spawnedPid,
        port: cfg.port,
        workspace: canonicalWs,
        expectedOwner: XLC_E2E_OWNER,
        kernelPath: spawnedProc.executablePath || kernel,
        createdAtMs: spawnedProc.creationTimeMs,
        processCreationDate: spawnedProc.processCreationDate || "",
        token: tokenValue,
        managedRoots,
        allowExactManagedRoot,
        platform,
        portProbeFn,
        processInspectorFn,
        fetchImpl,
        killFn,
        fsOps,
    });

    const deadline = Date.now() + 30_000;
    let ready = null;
    while (Date.now() < deadline) {
        await sleepFn(800);
        ready = await probe(cfg.origin, {fetchImpl});
        if (ready) break;
    }
    if (!ready) {
        await stopThisKernel("");
        throw new Error("[isolated] 内核 30s 未就绪，查看工作区 .kernel.log");
    }
    console.log(`[isolated] 内核就绪 v${ready?.data ?? ready}`);

    verifyListener();
    const token = readToken(canonicalWs, {managedRoots, allowExactManagedRoot, fsOps});
    if (!token) {
        await stopThisKernel("");
        throw new Error(`[isolated] 未能从 ${canonicalWs} 读到 api token（conf.api.token）`);
    }

    try {
        await warmupAndSeedE2eNotebook(cfg.origin, token, {
            fetchImpl,
            verifyListenerFn: verifyListener,
            sleepFn,
        });
    } catch (err) {
        await stopThisKernel(token);
        throw err;
    }

    const acceptanceName = cfg.discoveryOnly ? "e2e-discovery.cjs" : "e2e-acceptance.cjs";
    const acceptance = path.join(__dirname, acceptanceName);
    verifyListener();

    let exitCode = 0;
    if (typeof deps.runChildSuiteFn === "function") {
        exitCode = await deps.runChildSuiteFn({acceptance, origin: cfg.origin, token, workspace: canonicalWs});
    } else {
        console.log(`[isolated] 运行验收 scripts/${acceptanceName} ——\n`);
        exitCode = await new Promise((resolve) => {
            const proc = spawn(process.execPath, [acceptance], {
                stdio: "inherit",
                env: {...env, SIYUAN_ORIGIN: cfg.origin, SIYUAN_TOKEN: token},
            });
            proc.on("exit", (code) => resolve(code ?? 1));
        });
    }

    if (!cfg.keep) {
        console.log("\n[isolated] 关闭受管隔离内核");
        await stopThisKernel(token);
    } else {
        console.log(`\n[isolated] --keep：内核保留在 ${cfg.origin}（工作区 ${canonicalWs}），可直接复跑 scripts/${acceptanceName}`);
    }
    return exitCode;
}

module.exports = {
    XLC_E2E_OWNER,
    DEFAULT_E2E_PORT,
    E2E_SANDBOX_ROOTS,
    parseE2eConfig,
    resolveE2eKernel,
    prepareE2eWorkspace,
    openE2eKernelLog,
    readToken,
    verifySpawnedE2eListener,
    api,
    warmupAndSeedE2eNotebook,
    runE2eIsolated,
};

if (require.main === module) {
    runE2eIsolated()
        .then((code) => process.exit(code))
        .catch((err) => {
            console.error(`[isolated] ${err.message}`);
            process.exit(1);
        });
}
