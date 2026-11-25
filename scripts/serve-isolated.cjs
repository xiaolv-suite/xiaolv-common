/**
 * 隔离环境独立网页服务脚本 (Isolated Live Web Environment)
 *
 * 专门用于为用户拉起一个完全隔离的、带完整图形界面的真实思源桌面网页端：
 * 1. 默认独立工作区位于 D:\思源插件配套\测试工作区\小驴常用-isolated-preview，零占用 C 盘空间；
 * 2. 挂载真实思源内核与思源官方桌面 Web 前端 (http://127.0.0.1:43920/stage/build/desktop/)；
 * 3. 自动同步安装最新 dist/ 构建产物（小驴常用），开启集市信任与插件挂载；
 * 4. 自动预置测试笔记本、体验文档与常用库，开箱即用无需重复引导；
 * 5. 以 Windows 后台独立进程守护运行（关闭终端不丢失，支持随时刷新浏览器）；
 * 6. 支持 node scripts/serve-isolated.cjs --stop 一键优雅退出清理。
 */
"use strict";

const {spawn, spawnSync, execSync} = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const {
    OWNER_MARKER_FILE,
    assertManagedSandboxWorkspace,
    assertSafeManagedTargetPath,
    getListeningPids,
    inspectProcessIdentity,
    isSiYuanKernelExecutablePath,
    resolveVerifiedSiYuanKernel,
    safeRemoveManagedWorkspace,
    stopVerifiedKernel,
    verifyOwnedKernelProcess,
    verifyOwnerMarker,
    writeOwnerMarker,
} = require("./lib/isolated-sandbox-guard.cjs");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const PLUGIN_ID = "xiaolv-common";
const HOST = "127.0.0.1";
const XLC_SERVE_OWNER = "xiaolv-common-serve-isolated";
// 专属独立测试端口：43925（避开日常思源 6806、小驴管家 43919、小驴人脉 43920、小驴考试 43921 与小驴拾遗 46919）
const PREFERRED_PORT = 43925;
const FORBIDDEN_PORTS = new Set([2727, 3727, 6806, 6807, 6808, 14680, 43919, 43920, 43921, 43928, 43929, 43930, 43939, 46919]);
const INSTANCE_RECORD = path.join(ROOT, "scripts", ".last-live-instance.json");
const DEFAULT_PREVIEW_DIR = path.join("D:\\思源插件配套", "测试工作区", "小驴常用-isolated-preview");
const DEFAULT_TMP_PREVIEW_DIR = path.join(os.tmpdir(), "xiaolv-common-live-workspace");
const DEFAULT_TMP_SANDBOX_ROOT = path.join(os.tmpdir(), "xiaolv-common-live-sandboxes");
const DEFAULT_MANAGED_ROOTS = [DEFAULT_PREVIEW_DIR, DEFAULT_TMP_PREVIEW_DIR, DEFAULT_TMP_SANDBOX_ROOT];

function resolveWorkspace() {
    if (process.env.SIYUAN_LIVE_WS) {
        return assertManagedSandboxWorkspace(process.env.SIYUAN_LIVE_WS, {
            managedRoots: DEFAULT_MANAGED_ROOTS,
            allowExactManagedRoot: true,
        }).canonical;
    }
    if (process.platform === "win32" && fs.existsSync("D:\\")) {
        return DEFAULT_PREVIEW_DIR;
    }
    return DEFAULT_TMP_PREVIEW_DIR;
}
const WORKSPACE = process.env.SIYUAN_LIVE_WS
    ? path.resolve(process.env.SIYUAN_LIVE_WS)
    : ((process.platform === "win32" && fs.existsSync("D:\\")) ? DEFAULT_PREVIEW_DIR : DEFAULT_TMP_PREVIEW_DIR);

const args = process.argv.slice(2);
const IS_STOP = args.includes("--stop");
const IS_RESTART = args.includes("--restart");
const IS_FRESH = args.includes("--fresh");

function checkPortFree(port) {
    return new Promise((resolve) => {
        const srv = net.createServer();
        srv.once("error", () => resolve(false));
        srv.listen({host: HOST, port, exclusive: true}, () => srv.close(() => resolve(true)));
    });
}

async function findAvailablePort(startPort = PREFERRED_PORT) {
    const portBusy = (p) => {
        try {
            if (process.platform === "win32" && getListeningPids(p).size > 0) return true;
        } catch {
            return true;
        }
        return false;
    };
    if (!FORBIDDEN_PORTS.has(startPort) && !portBusy(startPort) && (await checkPortFree(startPort))) return startPort;
    for (let p = startPort + 1; p < startPort + 50; p++) {
        if (FORBIDDEN_PORTS.has(p)) continue;
        if (!portBusy(p) && (await checkPortFree(p))) return p;
    }
    throw new Error("未找到可用的回环测试端口");
}

function resolveKernel() {
    return resolveVerifiedSiYuanKernel();
}

async function probe(url) {
    try {
        const r = await fetch(`${url}/api/system/version`, {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: "{}",
            signal: AbortSignal.timeout(1500),
        });
        return r.ok ? await r.json() : null;
    } catch {
        return null;
    }
}

function verifyLiveInstanceRecord(info, deps = {}) {
    const managedRoots = deps.managedRoots || DEFAULT_MANAGED_ROOTS;
    const allowExactManagedRoot = deps.allowExactManagedRoot ?? true;
    const fsOps = deps.fsOps || fs;
    if (!info || typeof info !== "object") {
        return {owned: false, reason: "invalid_instance_record"};
    }
    try {
        verifyOwnerMarker(info.workspace, {
            expectedOwner: XLC_SERVE_OWNER,
            managedRoots,
            allowExactManagedRoot,
            fsOps,
        });
    } catch (err) {
        return {owned: false, reason: err.message};
    }
    return verifyOwnedKernelProcess({
        pid: Number(info.pid),
        expectedPort: Number(info.port),
        expectedWorkspace: info.workspace,
        expectedKernelPath: info.kernelPath || "",
        expectedCreatedAtMs: info.kernelCreatedAtMs,
        expectedProcessCreationDate: info.processCreationDate || "",
        managedRoots,
        allowExactManagedRoot,
        platform: deps.platform ?? process.platform,
        portProbeFn: deps.portProbeFn || null,
        processInspectorFn: deps.processInspectorFn || null,
        fsOps,
    });
}

async function stopLiveInstance(deps = {}) {
    const fsOps = deps.fsOps || fs;
    const recordPath = deps.instanceRecordPath || INSTANCE_RECORD;
    if (!fsOps.existsSync(recordPath)) {
        console.log("ℹ 未发现运行中的隔离测试实例。");
        return {stopped: false, refused: false, reason: "no_instance_record"};
    }
    let info;
    try {
        info = JSON.parse(fsOps.readFileSync(recordPath, "utf8"));
    } catch (err) {
        return {stopped: false, refused: true, reason: `invalid_record:${err.message}`};
    }
    const res = await stopVerifiedKernel({
        pid: Number(info.pid),
        port: Number(info.port),
        workspace: info.workspace,
        expectedOwner: XLC_SERVE_OWNER,
        kernelPath: info.kernelPath || "",
        createdAtMs: info.kernelCreatedAtMs,
        processCreationDate: info.processCreationDate || "",
        token: info.token || "",
        managedRoots: deps.managedRoots || DEFAULT_MANAGED_ROOTS,
        allowExactManagedRoot: deps.allowExactManagedRoot ?? true,
        platform: deps.platform ?? process.platform,
        portProbeFn: deps.portProbeFn || null,
        processInspectorFn: deps.processInspectorFn || null,
        fetchImpl: deps.fetchImpl || globalThis.fetch,
        killFn: deps.killFn || null,
        fsOps,
    });
    if (res.refused) {
        console.warn(`[serve-isolated] 实例归属校验失败 (${res.reason})，拒绝发送 /api/system/exit 或终止 PID=${info?.pid}`);
        return res;
    }
    try { fsOps.unlinkSync(recordPath); } catch {}
    console.log("✔ 已成功停止隔离网页测试服务！");
    return res;
}

function assertWorkspaceTargetsSafe(canonicalWs, fsOps = fs) {
    assertSafeManagedTargetPath(path.join(canonicalWs, "conf", "conf.json"), canonicalWs, {fsOps, checkExistingTree: false});
    assertSafeManagedTargetPath(path.join(canonicalWs, "data", "plugins", PLUGIN_ID), canonicalWs, {fsOps, checkExistingTree: true});
    assertSafeManagedTargetPath(path.join(canonicalWs, "data", "storage", "petal", "petals.json"), canonicalWs, {fsOps, checkExistingTree: false});
    assertSafeManagedTargetPath(path.join(canonicalWs, "data", "storage", "petal", "xiaolv-common", "config.json"), canonicalWs, {fsOps, checkExistingTree: false});
    assertSafeManagedTargetPath(path.join(canonicalWs, "kernel.log"), canonicalWs, {fsOps, checkExistingTree: false});
    assertSafeManagedTargetPath(path.join(canonicalWs, OWNER_MARKER_FILE), canonicalWs, {fsOps, checkExistingTree: false});
}

function prepareFreshWorkspace(targetWs, {isFresh = false, managedRoots = DEFAULT_MANAGED_ROOTS, allowExactManagedRoot = true, fsOps = fs} = {}) {
    const {canonical} = assertManagedSandboxWorkspace(targetWs, {
        managedRoots,
        allowExactManagedRoot,
        fsOps,
    });
    if (isFresh && fsOps.existsSync(canonical)) {
        verifyOwnerMarker(canonical, {
            expectedOwner: XLC_SERVE_OWNER,
            managedRoots,
            allowExactManagedRoot,
            fsOps,
        });
        assertWorkspaceTargetsSafe(canonical, fsOps);
        safeRemoveManagedWorkspace(canonical, {
            expectedOwner: XLC_SERVE_OWNER,
            managedRoots,
            allowExactManagedRoot,
            fsOps,
        });
    } else if (fsOps.existsSync(canonical)) {
        const entries = fsOps.readdirSync(canonical);
        if (entries.length > 0) {
            verifyOwnerMarker(canonical, {
                expectedOwner: XLC_SERVE_OWNER,
                managedRoots,
                allowExactManagedRoot,
                fsOps,
            });
        }
        assertWorkspaceTargetsSafe(canonical, fsOps);
    }
    fsOps.mkdirSync(canonical, {recursive: true});
    assertWorkspaceTargetsSafe(canonical, fsOps);
    return canonical;
}

function copyDistToWorkspace(
    workspace,
    {
        fsOps = fs,
        managedRoots = DEFAULT_MANAGED_ROOTS,
        allowExactManagedRoot = true,
        skipBuild = false,
        distDir = DIST,
        rootDir = ROOT,
        execSyncFn = execSync,
    } = {},
) {
    const {canonical: canonicalWs} = assertManagedSandboxWorkspace(workspace, {
        managedRoots,
        allowExactManagedRoot,
        fsOps,
    });
    const pluginDst = assertSafeManagedTargetPath(
        path.join(canonicalWs, "data", "plugins", PLUGIN_ID),
        canonicalWs,
        {fsOps, checkExistingTree: true},
    );
    if (!skipBuild && !fsOps.existsSync(path.join(distDir, "index.js"))) {
        console.log("[serve-isolated] 正在构建最新插件产物 dist/…");
        execSyncFn("pnpm run build", {cwd: rootDir, stdio: "inherit"});
    }
    assertSafeManagedTargetPath(pluginDst, canonicalWs, {fsOps, checkExistingTree: true});
    fsOps.mkdirSync(pluginDst, {recursive: true});
    assertSafeManagedTargetPath(pluginDst, canonicalWs, {fsOps, checkExistingTree: true});
    fsOps.cpSync(distDir, pluginDst, {recursive: true});
    return pluginDst;
}

function writePetalsConfig(workspace, {fsOps = fs, managedRoots = DEFAULT_MANAGED_ROOTS, allowExactManagedRoot = true} = {}) {
    const {canonical: canonicalWs} = assertManagedSandboxWorkspace(workspace, {
        managedRoots,
        allowExactManagedRoot,
        fsOps,
    });
    const petalsPath = assertSafeManagedTargetPath(
        path.join(canonicalWs, "data", "storage", "petal", "petals.json"),
        canonicalWs,
        {fsOps, checkExistingTree: false},
    );
    fsOps.mkdirSync(path.dirname(petalsPath), {recursive: true});
    assertSafeManagedTargetPath(petalsPath, canonicalWs, {fsOps, checkExistingTree: false});
    const petals = [
        {
            name: PLUGIN_ID,
            displayName: "小驴常用",
            version: "0.10.80",
            enabled: true,
            incompatible: false,
            disabledInPublish: true,
            userDisabledInPublish: false,
            disallowInstall: false,
            js: "",
            css: "",
            i18n: null,
            kernel: {js: "", existed: true, incompatible: false},
        },
    ];
    fsOps.writeFileSync(petalsPath, JSON.stringify(petals, null, 2), "utf8");
    return petalsPath;
}

function writeWorkspaceConf(workspace, {fsOps = fs, managedRoots = DEFAULT_MANAGED_ROOTS, allowExactManagedRoot = true} = {}) {
    const {canonical: canonicalWs} = assertManagedSandboxWorkspace(workspace, {
        managedRoots,
        allowExactManagedRoot,
        fsOps,
    });
    const confPath = assertSafeManagedTargetPath(
        path.join(canonicalWs, "conf", "conf.json"),
        canonicalWs,
        {fsOps, checkExistingTree: false},
    );
    let conf = {};
    if (fsOps.existsSync(confPath)) {
        try {
            assertSafeManagedTargetPath(confPath, canonicalWs, {fsOps, checkExistingTree: false});
            conf = JSON.parse(fsOps.readFileSync(confPath, "utf8"));
        } catch (err) {
            if (err && String(err.message || "").includes("[SANDBOX-SECURITY]")) throw err;
        }
    }
    conf.bazaar = conf.bazaar || {};
    conf.bazaar.trust = true;
    conf.bazaar.petal = true;
    conf.lang = "zh_CN";
    fsOps.mkdirSync(path.dirname(confPath), {recursive: true});
    assertSafeManagedTargetPath(confPath, canonicalWs, {fsOps, checkExistingTree: false});
    fsOps.writeFileSync(confPath, JSON.stringify(conf, null, 2), "utf8");
    return confPath;
}

function openKernelLog(workspace, {fsOps = fs, managedRoots = DEFAULT_MANAGED_ROOTS, allowExactManagedRoot = true} = {}) {
    const {canonical: canonicalWs} = assertManagedSandboxWorkspace(workspace, {
        managedRoots,
        allowExactManagedRoot,
        fsOps,
    });
    const logPath = assertSafeManagedTargetPath(
        path.join(canonicalWs, "kernel.log"),
        canonicalWs,
        {fsOps, checkExistingTree: false},
    );
    const logFd = fsOps.openSync(logPath, "a");
    return {logPath, logFd};
}

function readWorkspaceToken(workspace, {fsOps = fs, managedRoots = DEFAULT_MANAGED_ROOTS, allowExactManagedRoot = true} = {}) {
    const {canonical: canonicalWs} = assertManagedSandboxWorkspace(workspace, {
        managedRoots,
        allowExactManagedRoot,
        fsOps,
    });
    const confPath = assertSafeManagedTargetPath(
        path.join(canonicalWs, "conf", "conf.json"),
        canonicalWs,
        {fsOps, checkExistingTree: false},
    );
    try {
        if (!fsOps.existsSync(confPath)) return "";
        const conf = JSON.parse(fsOps.readFileSync(confPath, "utf8"));
        return conf?.api?.token || "";
    } catch (err) {
        if (err && String(err.message || "").includes("[SANDBOX-SECURITY]")) throw err;
        return "";
    }
}

async function api(base, token, route, body = {}, {fetchImpl = globalThis.fetch, verifyListenerFn = null} = {}) {
    if (typeof verifyListenerFn === "function") {
        verifyListenerFn();
    }
    const res = await fetchImpl(`${base}${route}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...(token ? {Authorization: `Token ${token}`} : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
    });
    return res.json();
}

async function tryReuseLiveInstance(deps = {}) {
    const fsOps = deps.fsOps || fs;
    const recordPath = deps.instanceRecordPath || INSTANCE_RECORD;
    if (!fsOps.existsSync(recordPath)) return {reused: false};
    if (fsOps.lstatSync(recordPath).isSymbolicLink()) {
        return {reused: false, refused: true, reason: "instance_record_is_symlink"};
    }
    let info;
    try {
        info = JSON.parse(fsOps.readFileSync(recordPath, "utf8"));
    } catch (err) {
        return {reused: false, refused: true, reason: `invalid_record:${err.message}`};
    }
    const ownership = verifyLiveInstanceRecord(info, deps);
    if (!ownership.owned) {
        return {reused: false, refused: true, reason: ownership.reason, info};
    }
    const probeFn = deps.probeFn || probe;
    const alive = await probeFn(`http://${HOST}:${info.port}`);
    if (!alive) {
        return {reused: false, reason: "kernel_http_unresponsive", info};
    }
    return {reused: true, info};
}

async function main() {
    if (IS_STOP) {
        const res = await stopLiveInstance();
        if (res.refused) process.exitCode = 1;
        return;
    }

    if (!IS_RESTART && fs.existsSync(INSTANCE_RECORD)) {
        const reuse = await tryReuseLiveInstance();
        if (reuse.reused) {
            const info = reuse.info;
            console.log("\n======================================================================");
            console.log(" 🐴 小驴常用 · 隔离环境独立网页服务已在后台运行中（已通过归属核验）：");
            console.log(` 🌐 浏览器直达链接: ${info.url}`);
            console.log(` 📡 隔离内核地址:   http://${HOST}:${info.port}`);
            console.log(` 📂 隔离工作区:     ${info.workspace}`);
            console.log(` 🛑 停止服务命令:   pnpm run serve:isolated --stop`);
            console.log("======================================================================\n");
            return;
        }
        if (reuse.refused) {
            throw new Error(`[serve-isolated] 拒绝复用未通过归属校验的实例: ${reuse.reason}`);
        }
    }

    if (IS_RESTART) {
        const stopRes = await stopLiveInstance();
        if (stopRes.refused) {
            throw new Error(`[serve-isolated] 无法重启：现有实例未通过归属校验 (${stopRes.reason})`);
        }
    }

    const activeWorkspace = resolveWorkspace();
    const {kernel, appDir} = resolveKernel();
    const port = await findAvailablePort(PREFERRED_PORT);
    const preListeners = getListeningPids(port);
    if (preListeners.size > 0) {
        throw new Error(`[serve-isolated] 端口 ${port} 已被未知 PID [${[...preListeners].join(", ")}] 占用，拒绝启动`);
    }
    const base = `http://${HOST}:${port}`;
    const appUrl = `${base}/stage/build/desktop/`;

    const canonicalWs = prepareFreshWorkspace(activeWorkspace, {isFresh: IS_FRESH});
    const startedAt = new Date().toISOString();

    writeOwnerMarker(canonicalWs, {
        owner: XLC_SERVE_OWNER,
        workspace: canonicalWs,
        port,
        pid: process.pid,
        kernelPid: null,
        kernelCreatedAtMs: null,
        processCreationDate: "",
        startedAt,
        kernelPath: kernel,
    }, {managedRoots: DEFAULT_MANAGED_ROOTS, allowExactManagedRoot: true});

    // 预写入 conf.json（保证初次冷启动即信任集市插件）
    writeWorkspaceConf(canonicalWs);

    copyDistToWorkspace(canonicalWs);
    writePetalsConfig(canonicalWs);

    console.log(`[serve-isolated] 准备启动独立思源实例（端口=${port}，工作区=${canonicalWs}）…`);

    const {logPath, logFd} = openKernelLog(canonicalWs);

    const child = spawn(
        kernel,
        ["serve", "--workspace", canonicalWs, "--wd", appDir, "--port", String(port), "--lang", "zh-CN"],
        {
            stdio: ["ignore", logFd, logFd],
            detached: true,
            windowsHide: true,
        }
    );
    child.unref();
    const pid = child.pid;
    const spawnedProc = inspectProcessIdentity(pid);
    if (!spawnedProc || !isSiYuanKernelExecutablePath(spawnedProc.executablePath, kernel)) {
        throw new Error(`[serve-isolated] 启动后的 PID=${pid} 未通过 SiYuan-Kernel.exe 身份核验`);
    }

    let isReady = false;
    for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 600));
        if (await probe(base)) { isReady = true; break; }
    }
    if (!isReady) {
        await stopVerifiedKernel({
            pid,
            port,
            workspace: canonicalWs,
            expectedOwner: XLC_SERVE_OWNER,
            kernelPath: kernel,
            createdAtMs: spawnedProc.creationTimeMs,
            managedRoots: DEFAULT_MANAGED_ROOTS,
            allowExactManagedRoot: true,
        });
        throw new Error(`隔离思源内核启动超时 (${base})，请查看日志：${logPath}`);
    }

    writeOwnerMarker(canonicalWs, {
        owner: XLC_SERVE_OWNER,
        workspace: canonicalWs,
        port,
        pid: process.pid,
        kernelPid: pid,
        kernelCreatedAtMs: spawnedProc.creationTimeMs,
        processCreationDate: spawnedProc.processCreationDate || "",
        startedAt,
        kernelPath: spawnedProc.executablePath || kernel,
    }, {managedRoots: DEFAULT_MANAGED_ROOTS, allowExactManagedRoot: true});

    const verifySpawnedListener = () => {
        verifyOwnerMarker(canonicalWs, {
            expectedOwner: XLC_SERVE_OWNER,
            managedRoots: DEFAULT_MANAGED_ROOTS,
            allowExactManagedRoot: true,
        });
        const ownership = verifyOwnedKernelProcess({
            pid,
            expectedPort: port,
            expectedWorkspace: canonicalWs,
            expectedKernelPath: spawnedProc.executablePath || kernel,
            expectedCreatedAtMs: spawnedProc.creationTimeMs,
            expectedProcessCreationDate: spawnedProc.processCreationDate || "",
            managedRoots: DEFAULT_MANAGED_ROOTS,
            allowExactManagedRoot: true,
        });
        if (!ownership.owned) {
            throw new Error(`[SANDBOX-SECURITY] 启动后监听归属校验失败 (${ownership.reason})，拒绝后续 HTTP 写入`);
        }
    };

    const token = readWorkspaceToken(canonicalWs);
    const callApi = (route, body = {}) => api(base, token, route, body, {verifyListenerFn: verifySpawnedListener});

    // 确保插件已在桌面端与桌面浏览器前端挂载
    for (const frontend of ["desktop", "browser-desktop"]) {
        try {
            await callApi("/api/petal/setPetalEnabled", {frontend, packageName: PLUGIN_ID, enabled: true});
        } catch (err) {
            if (err && String(err.message || "").includes("[SANDBOX-")) throw err;
        }
    }

    // 预置笔记本与开箱即用的测试文档及常用语库
    let nbId = "";
    try {
        const nbs = ((await callApi("/api/notebook/lsNotebooks")).data?.notebooks ?? []);
        const opened = nbs.filter((n) => !n.closed);
        if (opened.length > 0) {
            nbId = opened[0].id;
        } else if (nbs.length > 0) {
            nbId = nbs[0].id;
            await callApi("/api/notebook/openNotebook", {notebook: nbId});
        } else {
            const nbCreated = await callApi("/api/notebook/createNotebook", {name: "小驴常用体验空间"});
            nbId = nbCreated.data?.notebook?.id ?? "";
            if (nbId) {
                await callApi("/api/notebook/openNotebook", {notebook: nbId});
            }
        }
    } catch (err) {
        if (err && String(err.message || "").includes("[SANDBOX-")) throw err;
    }

    if (nbId) {
        let sampleDocId = "";
        try {
            const docRes = await callApi("/api/filetree/createDocWithMd", {
                notebook: nbId,
                path: "/体验与测试笔记",
                markdown: `# 体验与测试笔记\n\n欢迎在独立浏览器环境中测试「小驴常用」插件！\n\n在当前行输入 \`/常用\`、\`/cy\` 或 \`/新建常用\` 可就地唤起内联斜杠菜单；或按 **⌥⇧C (Alt+Shift+C)** 唤起常用搜索面板。\n\n也可以划选上面文字、或右键点击任意段落块标测试存入小驴常用。`,
            });
            sampleDocId = docRes.data || "";
        } catch (err) {
            if (err && String(err.message || "").includes("[SANDBOX-")) throw err;
        }

        let libDocId = "";
        try {
            const libRes = await callApi("/api/filetree/createDocWithMd", {
                notebook: nbId,
                path: "/常用内容库",
                markdown: `# 常用内容库\n\n此文档是小驴常用条目的本体承载文档。在思源中直接修改此处的块，插件会实时双向同步。`,
            });
            libDocId = libRes.data || "";
        } catch (err) {
            if (err && String(err.message || "").includes("[SANDBOX-")) throw err;
        }

        if (libDocId) {
            const cfgFilePath = assertSafeManagedTargetPath(
                path.join(canonicalWs, "data", "storage", "petal", "xiaolv-common", "config.json"),
                canonicalWs,
                {checkExistingTree: true},
            );
            const cfgDir = path.dirname(cfgFilePath);
            fs.mkdirSync(cfgDir, {recursive: true});
            assertSafeManagedTargetPath(cfgFilePath, canonicalWs, {checkExistingTree: false});
            const cfg = {
                configVersion: 1,
                mode: "doc",
                notebookIds: [],
                containerDocIds: [libDocId],
                createdDocIds: [libDocId],
                configuredAt: Date.now(),
            };
            fs.writeFileSync(cfgFilePath, JSON.stringify(cfg, null, 2), "utf8");
            try {
                const apologyMd = `{{{row\n尊敬的{{xlc:ask:王总:客户名称}}：\n\n非常抱歉，由于近期系统机房升级，您反馈的问题预计将于{{xlc:ask:明天下午:预计解决时间}}恢复正常。\n\n感谢您的理解与支持！\n}}}`;
                const appendRes = await callApi("/api/block/appendBlock", {
                    parentID: libDocId,
                    dataType: "markdown",
                    data: apologyMd,
                });
                const apId = appendRes?.data?.[0]?.doOperations?.[0]?.id;
                if (apId) {
                    await callApi("/api/attr/setBlockAttrs", {
                        id: apId,
                        attrs: {
                            "custom-xlc-id": "xlc-livedemo0001",
                            "custom-xlc-type": "structure",
                            "custom-xlc-title": "客户故障致歉与预计恢复说明",
                            "custom-xlc-shortcode": ":apology",
                            "custom-xlc-tags": "客服,致歉,高频",
                            "custom-xlc-category": "客服回复",
                            "custom-xlc-vars": "2",
                            "custom-xlc-created": String(Date.now()),
                            "custom-xlc-updated": String(Date.now()),
                        },
                    });
                }

                const sqlMd = "```sql\nSELECT id, name, created_at\nFROM users\nWHERE status = 'active'\nORDER BY created_at DESC\nLIMIT 20;\n```";
                const appendSql = await callApi("/api/block/appendBlock", {
                    parentID: libDocId,
                    dataType: "markdown",
                    data: sqlMd,
                });
                const sqlId = appendSql?.data?.[0]?.doOperations?.[0]?.id;
                if (sqlId) {
                    await callApi("/api/attr/setBlockAttrs", {
                        id: sqlId,
                        attrs: {
                            "custom-xlc-id": "xlc-livedemo0002",
                            "custom-xlc-type": "code",
                            "custom-xlc-title": "活跃用户分页查询 SQL",
                            "custom-xlc-tags": "开发,SQL,数据库",
                            "custom-xlc-category": "开发模板",
                            "custom-xlc-created": String(Date.now()),
                            "custom-xlc-updated": String(Date.now()),
                        },
                    });
                }

                const addrMd = "北京市海淀区中关村南大街 1 号创新大厦 8 层行政部 #快递# #常用地址#";
                const appendAddr = await callApi("/api/block/appendBlock", {
                    parentID: libDocId,
                    dataType: "markdown",
                    data: addrMd,
                });
                const addrId = appendAddr?.data?.[0]?.doOperations?.[0]?.id;
                if (addrId) {
                    await callApi("/api/attr/setBlockAttrs", {
                        id: addrId,
                        attrs: {
                            "custom-xlc-id": "xlc-livedemo0003",
                            "custom-xlc-type": "text",
                            "custom-xlc-title": "北京总部收件地址",
                            "custom-xlc-tags": "快递,常用地址",
                            "custom-xlc-category": "个人日常",
                            "custom-xlc-created": String(Date.now()),
                            "custom-xlc-updated": String(Date.now()),
                        },
                    });
                }

                const phone1Res = await callApi("/api/block/appendBlock", {
                    parentID: libDocId,
                    dataType: "markdown",
                    data: "18588888888@手机号",
                });
                const phone1Id = phone1Res?.data?.[0]?.doOperations?.[0]?.id;
                if (phone1Id) {
                    await callApi("/api/attr/setBlockAttrs", {
                        id: phone1Id,
                        attrs: {
                            "custom-xlc-id": "xlc-livedemophone01",
                            "custom-xlc-type": "text",
                            "custom-xlc-title": "常用主手机号",
                            "custom-xlc-tags": "手机号,联系电话",
                            "custom-xlc-category": "联系方式",
                            "custom-xlc-created": String(Date.now()),
                            "custom-xlc-updated": String(Date.now()),
                        },
                    });
                }

                const phone2Res = await callApi("/api/block/appendBlock", {
                    parentID: libDocId,
                    dataType: "markdown",
                    data: "13800138000 @备用手机",
                });
                const phone2Id = phone2Res?.data?.[0]?.doOperations?.[0]?.id;
                if (phone2Id) {
                    await callApi("/api/attr/setBlockAttrs", {
                        id: phone2Id,
                        attrs: {
                            "custom-xlc-id": "xlc-livedemophone02",
                            "custom-xlc-type": "text",
                            "custom-xlc-title": "备用手机号",
                            "custom-xlc-tags": "备用手机,电话",
                            "custom-xlc-category": "联系方式",
                            "custom-xlc-created": String(Date.now()),
                            "custom-xlc-updated": String(Date.now()),
                        },
                    });
                }

                const email1Res = await callApi("/api/block/appendBlock", {
                    parentID: libDocId,
                    dataType: "markdown",
                    data: "service@xiaolv.com @客服工作邮箱",
                });
                const email1Id = email1Res?.data?.[0]?.doOperations?.[0]?.id;
                if (email1Id) {
                    await callApi("/api/attr/setBlockAttrs", {
                        id: email1Id,
                        attrs: {
                            "custom-xlc-id": "xlc-livedemoemail01",
                            "custom-xlc-type": "text",
                            "custom-xlc-title": "官方客服邮箱",
                            "custom-xlc-tags": "客服邮箱,工作邮箱",
                            "custom-xlc-category": "邮箱",
                            "custom-xlc-created": String(Date.now()),
                            "custom-xlc-updated": String(Date.now()),
                        },
                    });
                }

                const email2Res = await callApi("/api/block/appendBlock", {
                    parentID: libDocId,
                    dataType: "markdown",
                    data: "contact@domain.com @工作邮箱",
                });
                const email2Id = email2Res?.data?.[0]?.doOperations?.[0]?.id;
                if (email2Id) {
                    await callApi("/api/attr/setBlockAttrs", {
                        id: email2Id,
                        attrs: {
                            "custom-xlc-id": "xlc-livedemoemail02",
                            "custom-xlc-type": "text",
                            "custom-xlc-title": "个人工作对接邮箱",
                            "custom-xlc-tags": "工作邮箱,商务对接",
                            "custom-xlc-category": "邮箱",
                            "custom-xlc-created": String(Date.now()),
                            "custom-xlc-updated": String(Date.now()),
                        },
                    });
                }

                const taxRes = await callApi("/api/block/appendBlock", {
                    parentID: libDocId,
                    dataType: "markdown",
                    data: "[公司税号] 91110108MA00000000",
                });
                const taxId = taxRes?.data?.[0]?.doOperations?.[0]?.id;
                if (taxId) {
                    await callApi("/api/attr/setBlockAttrs", {
                        id: taxId,
                        attrs: {
                            "custom-xlc-id": "xlc-livedemotax001",
                            "custom-xlc-type": "text",
                            "custom-xlc-title": "企业统一社会信用代码（税号）",
                            "custom-xlc-tags": "公司税号,发票,财务",
                            "custom-xlc-category": "财务",
                            "custom-xlc-created": String(Date.now()),
                            "custom-xlc-updated": String(Date.now()),
                        },
                    });
                }
            } catch (err) {
                if (err && String(err.message || "").includes("[SANDBOX-")) throw err;
            }
        }
    }

    const record = {
        owner: XLC_SERVE_OWNER,
        pid,
        port,
        url: appUrl,
        base,
        workspace: canonicalWs,
        kernelPath: spawnedProc.executablePath || kernel,
        kernelCreatedAtMs: spawnedProc.creationTimeMs,
        processCreationDate: spawnedProc.processCreationDate || "",
        token,
        startedAt,
    };
    if (fs.existsSync(INSTANCE_RECORD) && fs.lstatSync(INSTANCE_RECORD).isSymbolicLink()) {
        throw new Error(`[SANDBOX-SECURITY] 实例记录路径为符号链接，拒绝写入: ${INSTANCE_RECORD}`);
    }
    fs.writeFileSync(INSTANCE_RECORD, JSON.stringify(record, null, 2), "utf8");

    console.log("\n======================================================================");
    console.log(" 🎉 小驴常用 · 隔离环境独立网页服务已成功拉起并在后台保持运行！");
    console.log("----------------------------------------------------------------------");
    console.log(` 🌐 浏览器直达网页: ${appUrl}`);
    console.log(` 📡 隔离内核地址:   ${base}`);
    console.log(` 📂 独立工作区:     ${canonicalWs}`);
    console.log(` 🔑 API 访问令牌:   ${token}`);
    console.log(` ⚙️ 守护进程 PID:   ${pid}`);
    console.log("----------------------------------------------------------------------");
    console.log(" 💡 使用指南：");
    console.log("  1. 复制上方【浏览器直达网页】在 Chrome / Edge / 内置浏览器直接打开；");
    console.log("  2. 已自动预置「体验与测试笔记」与已初始化的「常用内容库」；");
    console.log("  3. 在笔记正文中输入 /常用 或按 Alt+Shift+C 即可随心测试；");
    console.log("  4. 随时可以根据网页上的实际体验告诉 AI 哪里需要修改；");
    console.log("  5. 需要停止时在终端执行：pnpm run serve:isolated --stop");
    console.log("======================================================================\n");
}

module.exports = {
    XLC_SERVE_OWNER,
    DEFAULT_MANAGED_ROOTS,
    PREFERRED_PORT,
    FORBIDDEN_PORTS,
    WORKSPACE,
    resolveWorkspace,
    findAvailablePort,
    resolveKernel,
    stopLiveInstance,
    tryReuseLiveInstance,
    verifyLiveInstanceRecord,
    prepareFreshWorkspace,
    copyDistToWorkspace,
    writePetalsConfig,
    writeWorkspaceConf,
    openKernelLog,
    readWorkspaceToken,
};

if (require.main === module) {
    main().catch((err) => {
        console.error(`[serve-isolated] 启动失败：${err.stack || err.message}`);
        process.exit(1);
    });
}
