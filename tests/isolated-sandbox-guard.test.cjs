"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
    OWNER_MARKER_FILE,
    assertManagedSandboxWorkspace,
    assertSafeManagedTargetPath,
    verifyOwnedKernelProcess,
    writeOwnerMarker,
} = require("../scripts/lib/isolated-sandbox-guard.cjs");
const {
    XLC_SERVE_OWNER,
    stopLiveInstance,
    tryReuseLiveInstance,
    prepareFreshWorkspace,
    copyDistToWorkspace,
    writePetalsConfig,
    writeWorkspaceConf,
    openKernelLog,
    readWorkspaceToken,
} = require("../scripts/serve-isolated.cjs");
const {
    XLC_E2E_OWNER,
    prepareE2eWorkspace,
    openE2eKernelLog,
    readToken: readE2eToken,
    verifySpawnedE2eListener,
    api: e2eApi,
    warmupAndSeedE2eNotebook,
    runE2eIsolated,
} = require("../scripts/e2e-isolated.cjs");
const {
    XLC_PREP_OWNER,
    prepareAcceptanceWorkspace,
} = require("../scripts/real-acceptance-prep.cjs");
const {
    XLC_SCALE_OWNER,
    prepareScaleWorkspace,
} = require("../scripts/scale-test.cjs");
const {
    XLC_CHECKLIST_OWNER,
    prepareChecklistWorkspace,
} = require("../scripts/e2e-real-checklist.cjs");
const {
    XLC_IT_OWNER,
    verifyOrRefuseExistingItKernel,
} = require("../scripts/integration-kernel.cjs");
const {
    verifyAcceptanceTarget,
    safeGracefulExit,
} = require("../scripts/real-acceptance.cjs");

const tempDirs = [];

function makeTempRoot(prefix = "xlc-guard-test-") {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
}

test.afterEach(() => {
    for (const d of tempDirs.splice(0)) {
        try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
    }
});

test("负例：6 个隔离脚本统一拒绝外部未托管路径、Junction 与无 owner marker 递归删除", () => {
    const root = makeTempRoot();
    for (const badWs of ["D:\\SIYUAN", "C:\\Users\\Admin\\Documents\\Notes", os.tmpdir()]) {
        assert.throws(() => prepareFreshWorkspace(badWs, { isFresh: true, managedRoots: [root], allowExactManagedRoot: false }), /SANDBOX-SECURITY/);
        assert.throws(() => prepareAcceptanceWorkspace(badWs, { managedRoots: [root] }), /SANDBOX-SECURITY/);
        assert.throws(() => prepareScaleWorkspace(badWs, { managedRoots: [root] }), /SANDBOX-SECURITY/);
        assert.throws(() => prepareChecklistWorkspace(badWs, { managedRoots: [root] }), /SANDBOX-SECURITY/);
        assert.throws(() => verifyOrRefuseExistingItKernel(badWs, 16807, { managedRoots: [root], platform: "win32", portProbeFn: () => "TCP 127.0.0.1:1 0.0.0.0:0 LISTENING 1\n" }), /SANDBOX-SECURITY/);
    }

    // Junction 重解析点防御
    const realTarget = path.join(root, "real-notes");
    const junc = path.join(root, "junc-ws");
    fs.mkdirSync(realTarget, { recursive: true });
    fs.writeFileSync(path.join(realTarget, "user-note.txt"), "do-not-delete");
    fs.symlinkSync(realTarget, junc, "junction");
    assert.throws(() => prepareFreshWorkspace(junc, { isFresh: true, managedRoots: [root], allowExactManagedRoot: false }), /SANDBOX-SECURITY/);
    assert.throws(() => prepareAcceptanceWorkspace(junc, { managedRoots: [root] }), /SANDBOX-SECURITY/);
    assert.throws(() => prepareScaleWorkspace(junc, { managedRoots: [root] }), /SANDBOX-SECURITY/);
    assert.throws(() => prepareChecklistWorkspace(junc, { managedRoots: [root] }), /SANDBOX-SECURITY/);
    assert.equal(fs.existsSync(path.join(realTarget, "user-note.txt")), true);

    // 存在非空目录但缺少 owner marker 时绝不可执行递归删除
    for (const [name, fn] of [
        ["serve-isolated", (ws) => prepareFreshWorkspace(ws, { isFresh: true, managedRoots: [root], allowExactManagedRoot: false })],
        ["real-acceptance-prep", (ws) => prepareAcceptanceWorkspace(ws, { managedRoots: [root] })],
        ["scale-test", (ws) => prepareScaleWorkspace(ws, { managedRoots: [root] })],
        ["e2e-real-checklist", (ws) => prepareChecklistWorkspace(ws, { managedRoots: [root] })],
    ]) {
        const unmanaged = path.join(root, `unmanaged-${name}`);
        fs.mkdirSync(unmanaged, { recursive: true });
        fs.writeFileSync(path.join(unmanaged, "keep.txt"), "precious");
        assert.throws(() => fn(unmanaged), /SANDBOX-MARKER/);
        assert.equal(fs.existsSync(path.join(unmanaged, "keep.txt")), true, `${name} 缺少 marker 时绝不删除目录`);
    }
});

test("负例：serve-isolated 拒绝陈旧记录、PID 重用、端口换主与非支持平台（零 /api/system/exit）", async () => {
    const root = makeTempRoot();
    const ws = path.join(root, "xlc-live");
    fs.mkdirSync(ws, { recursive: true });
    const port = 43925;
    const pid = 52345;
    // 进程身份校验以 path.basename 判定可执行文件名；用宿主原生路径拼出
    // SiYuan-Kernel.exe，避免在非 Windows 上把反斜杠当成文件名字符而误判。
    const kernelPath = path.join(root, "SiYuan-Kernel.exe");
    const createdAtMs = 1764000000000;

    writeOwnerMarker(ws, {
        owner: XLC_SERVE_OWNER,
        workspace: ws,
        port,
        pid: process.pid,
        kernelPid: pid,
        kernelCreatedAtMs: createdAtMs,
        kernelPath,
    }, { managedRoots: [root], allowExactManagedRoot: false });

    const recordPath = path.join(root, ".last-live-instance.json");
    fs.writeFileSync(recordPath, JSON.stringify({
        owner: XLC_SERVE_OWNER,
        pid,
        port,
        workspace: ws,
        kernelPath,
        kernelCreatedAtMs: createdAtMs,
    }));

    let fetchCalls = 0;
    let killCalls = 0;
    const baseDeps = {
        managedRoots: [root],
        allowExactManagedRoot: false,
        instanceRecordPath: recordPath,
        platform: "win32",
        fetchImpl: async () => { fetchCalls += 1; return { ok: true }; },
        probeFn: async () => { fetchCalls += 1; return { data: "3.8.6" }; },
        killFn: () => { killCalls += 1; },
    };

    // 端口换主
    const hijackRes = await stopLiveInstance({
        ...baseDeps,
        portProbeFn: () => `  TCP    127.0.0.1:${port}    0.0.0.0:0    LISTENING    99111\n`,
        processInspectorFn: () => ({ pid, name: "SiYuan-Kernel.exe", executablePath: kernelPath, creationTimeMs: createdAtMs, commandLine: `"${kernelPath}" serve --workspace "${ws}" --port ${port}` }),
    });
    assert.equal(hijackRes.refused, true);
    assert.equal(fetchCalls, 0);
    assert.equal(killCalls, 0);

    // PID 重用
    const pidReuseRes = await tryReuseLiveInstance({
        ...baseDeps,
        portProbeFn: () => `  TCP    127.0.0.1:${port}    0.0.0.0:0    LISTENING    ${pid}\n`,
        processInspectorFn: () => ({ pid, name: "SiYuan-Kernel.exe", executablePath: kernelPath, creationTimeMs: createdAtMs + 80_000, commandLine: `"${kernelPath}" serve --workspace "${ws}" --port ${port}` }),
    });
    assert.equal(pidReuseRes.refused, true);
    assert.equal(fetchCalls, 0);

    // 非受支持平台
    const linuxRes = await stopLiveInstance({
        ...baseDeps,
        platform: "linux",
        portProbeFn: () => `  TCP    127.0.0.1:${port}    0.0.0.0:0    LISTENING    ${pid}\n`,
        processInspectorFn: () => ({ pid, name: "SiYuan-Kernel.exe", executablePath: kernelPath, creationTimeMs: createdAtMs, commandLine: `"${kernelPath}" serve --workspace "${ws}" --port ${port}` }),
    });
    assert.equal(linuxRes.refused, true);
    assert.equal(fetchCalls, 0);
    assert.equal(killCalls, 0);

    // 正例
    const okReuse = await tryReuseLiveInstance({
        ...baseDeps,
        portProbeFn: () => `  TCP    127.0.0.1:${port}    0.0.0.0:0    LISTENING    ${pid}\n`,
        processInspectorFn: () => ({ pid, name: "SiYuan-Kernel.exe", executablePath: kernelPath, creationTimeMs: createdAtMs, commandLine: `"${kernelPath}" serve --workspace "${ws}" --port ${port}` }),
    });
    assert.equal(okReuse.reused, true);
    assert.equal(fetchCalls, 1);

    const okStop = await stopLiveInstance({
        ...baseDeps,
        portProbeFn: () => `  TCP    127.0.0.1:${port}    0.0.0.0:0    LISTENING    ${pid}\n`,
        processInspectorFn: () => ({ pid, name: "SiYuan-Kernel.exe", executablePath: kernelPath, creationTimeMs: createdAtMs, commandLine: `"${kernelPath}" serve --workspace "${ws}" --port ${port}` }),
    });
    assert.equal(okStop.stopped, true);
    assert.equal(okStop.httpExitSent, true);
    assert.equal(killCalls, 1);
});

test("负例：integration-kernel 拒绝复用未知端口监听者；real-acceptance 拒绝仅凭 token 对未验证 IT_ORIGIN 写入或退出", async () => {
    const root = makeTempRoot();
    const itWs = path.join(root, "it-ws");
    fs.mkdirSync(itWs, { recursive: true });
    const port = 16807;

    // 1. integration-kernel：端口被未知监听者占用且无合法 marker 时必须 fail-closed 拒绝复用
    assert.throws(
        () => verifyOrRefuseExistingItKernel(itWs, port, {
            managedRoots: [root],
            platform: "win32",
            portProbeFn: () => `  TCP    127.0.0.1:${port}    0.0.0.0:0    LISTENING    88881\n`,
        }),
        /拒绝复用或写入/,
    );

    // 2. integration-kernel：端口被另一工作区的 SiYuan 占用时也必须拒绝复用
    const kernelPath = path.join(root, "SiYuan-Kernel.exe");
    const createdAtMs = 1764000000000;
    const itPid = 77711;
    writeOwnerMarker(itWs, {
        owner: XLC_IT_OWNER,
        workspace: itWs,
        port,
        pid: process.pid,
        kernelPid: itPid,
        kernelCreatedAtMs: createdAtMs,
        kernelPath,
    }, { managedRoots: [root], allowExactManagedRoot: false });
    assert.throws(
        () => verifyOrRefuseExistingItKernel(itWs, port, {
            managedRoots: [root],
            platform: "win32",
            portProbeFn: () => `  TCP    127.0.0.1:${port}    0.0.0.0:0    LISTENING    ${itPid}\n`,
            processInspectorFn: () => ({
                pid: itPid,
                name: "SiYuan-Kernel.exe",
                executablePath: kernelPath,
                creationTimeMs: createdAtMs,
                commandLine: `"${kernelPath}" serve --workspace "D:\\SIYUAN" --port ${port}`,
            }),
        }),
        /拒绝复用或写入/,
    );

    // 3. real-acceptance：仅有 IT_TOKEN 不能向未验证 IT_ORIGIN（如 6808 / 缺失 IT_WS / 端口换主 / 错工作区）写入或发 /api/system/exit
    let fetchCalls = 0;
    await assert.rejects(
        () => safeGracefulExit({
            origin: "http://127.0.0.1:6808",
            workspace: "",
            token: "stolen-token",
            fetchImpl: async () => { fetchCalls += 1; return { ok: true }; },
        }),
        /必须同时提供受管隔离 IT_ORIGIN 与 IT_WS/,
    );
    assert.equal(fetchCalls, 0);

    const accWs = path.join(root, "acc-ws");
    fs.mkdirSync(accWs, { recursive: true });
    const accPort = 6812;
    const accPid = 77722;
    writeOwnerMarker(accWs, {
        owner: XLC_PREP_OWNER,
        workspace: accWs,
        port: accPort,
        pid: process.pid,
        kernelPid: accPid,
        kernelCreatedAtMs: createdAtMs,
        kernelPath,
    }, { managedRoots: [root], allowExactManagedRoot: false });

    // 端口被其他 PID 监听时，即使持有合法 token 也拒绝写入与退出
    await assert.rejects(
        () => safeGracefulExit({
            origin: `http://127.0.0.1:${accPort}`,
            workspace: accWs,
            token: "valid-token",
            managedRoots: [root],
            platform: "win32",
            portProbeFn: () => `  TCP    127.0.0.1:${accPort}    0.0.0.0:0    LISTENING    99992\n`,
            processInspectorFn: () => ({
                pid: accPid,
                name: "SiYuan-Kernel.exe",
                executablePath: kernelPath,
                creationTimeMs: createdAtMs,
                commandLine: `"${kernelPath}" serve --workspace "${accWs}" --port ${accPort}`,
            }),
            fetchImpl: async () => { fetchCalls += 1; return { ok: true }; },
        }),
        /port_listener_mismatch/,
    );
    assert.equal(fetchCalls, 0);

    // 正例：全部归属验证通过后才放行 graceful exit
    const exitOk = await safeGracefulExit({
        origin: `http://127.0.0.1:${accPort}`,
        workspace: accWs,
        token: "valid-token",
        managedRoots: [root],
        platform: "win32",
        portProbeFn: () => `  TCP    127.0.0.1:${accPort}    0.0.0.0:0    LISTENING    ${accPid}\n`,
        processInspectorFn: () => ({
            pid: accPid,
            name: "SiYuan-Kernel.exe",
            executablePath: kernelPath,
            creationTimeMs: createdAtMs,
            commandLine: `"${kernelPath}" serve --workspace "${accWs}" --port ${accPort}`,
        }),
        fetchImpl: async () => { fetchCalls += 1; return { ok: true }; },
    });
    assert.equal(exitOk.exited, true);
    assert.equal(fetchCalls, 1);

    // 正例：real-acceptance verifyAcceptanceTarget 校验通过
    const targetOk = verifyAcceptanceTarget({
        origin: `http://127.0.0.1:${accPort}`,
        workspace: accWs,
        token: "valid-token",
        managedRoots: [root],
        platform: "win32",
        portProbeFn: () => `  TCP    127.0.0.1:${accPort}    0.0.0.0:0    LISTENING    ${accPid}\n`,
        processInspectorFn: () => ({
            pid: accPid,
            name: "SiYuan-Kernel.exe",
            executablePath: kernelPath,
            creationTimeMs: createdAtMs,
            commandLine: `"${kernelPath}" serve --workspace "${accWs}" --port ${accPort}`,
        }),
    });
    assert.equal(targetOk.port, accPort);
});

function createInMemoryFsMock({ root, ws, symlinks = {}, dirs = new Set(), files = {} }) {
    const norm = (p) => path.resolve(p).toLowerCase().replace(/\\/g, "/");
    const writes = [];
    const deletes = [];
    const lstats = [];

    const allDirs = new Set([norm(os.tmpdir()), norm(root), norm(ws), ...[...dirs].map(norm)]);
    const fileMap = new Map();
    for (const [k, v] of Object.entries(files)) {
        fileMap.set(norm(k), String(v));
    }
    const symlinkMap = new Map();
    for (const [k, v] of Object.entries(symlinks)) {
        symlinkMap.set(norm(k), String(v));
    }

    function existsSync(p) {
        const key = norm(p);
        return allDirs.has(key) || fileMap.has(key) || symlinkMap.has(key);
    }

    function lstatSync(p) {
        const resolved = path.resolve(p);
        lstats.push(resolved);
        const key = norm(resolved);
        if (symlinkMap.has(key)) {
            return {
                isSymbolicLink: () => true,
                isDirectory: () => false,
                isFile: () => false,
            };
        }
        if (allDirs.has(key)) {
            return {
                isSymbolicLink: () => false,
                isDirectory: () => true,
                isFile: () => false,
            };
        }
        if (fileMap.has(key)) {
            return {
                isSymbolicLink: () => false,
                isDirectory: () => false,
                isFile: () => true,
            };
        }
        const err = new Error(`ENOENT: no such file or directory, lstat '${resolved}'`);
        err.code = "ENOENT";
        throw err;
    }

    function realpathSync(p) {
        const resolved = path.resolve(p);
        const key = norm(resolved);
        if (symlinkMap.has(key)) return symlinkMap.get(key);
        for (const [linkKey, target] of symlinkMap.entries()) {
            if (key.startsWith(`${linkKey}/`)) {
                const suffix = key.slice(linkKey.length);
                return path.join(target, suffix);
            }
        }
        return resolved;
    }

    function readdirSync(p) {
        const key = norm(p);
        if (!allDirs.has(key) && !symlinkMap.has(key)) {
            const err = new Error(`ENOENT: no such directory '${p}'`);
            err.code = "ENOENT";
            throw err;
        }
        const prefix = `${key}/`;
        const names = new Set();
        for (const candidate of [...allDirs, ...fileMap.keys(), ...symlinkMap.keys()]) {
            if (candidate.startsWith(prefix)) {
                const rest = candidate.slice(prefix.length);
                if (rest && !rest.includes("/")) {
                    names.add(rest);
                }
            }
        }
        return [...names];
    }

    return {
        writes,
        deletes,
        lstats,
        existsSync,
        lstatSync,
        realpathSync,
        readdirSync,
        readFileSync(p) {
            const key = norm(p);
            if (!fileMap.has(key)) {
                const err = new Error(`ENOENT: '${p}'`);
                err.code = "ENOENT";
                throw err;
            }
            return fileMap.get(key);
        },
        mkdirSync(p) {
            writes.push({ op: "mkdirSync", path: path.resolve(p) });
            allDirs.add(norm(p));
        },
        writeFileSync(p, data) {
            writes.push({ op: "writeFileSync", path: path.resolve(p) });
            fileMap.set(norm(p), String(data));
        },
        rmSync(p) {
            deletes.push({ op: "rmSync", path: path.resolve(p) });
        },
        cpSync(src, dst) {
            writes.push({ op: "cpSync", path: path.resolve(dst), src: path.resolve(src) });
        },
        copyFileSync(src, dst) {
            writes.push({ op: "copyFileSync", path: path.resolve(dst), src: path.resolve(src) });
        },
        openSync(p, flags) {
            writes.push({ op: "openSync", path: path.resolve(p), flags });
            return 99;
        },
    };
}

test("serve-isolated 纯 mock 负例：合法 workspace + 合法 owner，子目录 conf 或 data/plugins 为越界 junction 时 0 写 0 删", () => {
    const root = path.join(os.tmpdir(), "xlc-pure-mock-root");
    const ws = path.join(root, "xlc-live");
    const baseFiles = {
        [path.join(ws, OWNER_MARKER_FILE)]: JSON.stringify({
            owner: XLC_SERVE_OWNER,
            workspace: ws,
            port: 43925,
            pid: process.pid,
        }),
    };

    // 1. 子目录 conf 为越界 junction -> prepareFreshWorkspace (非 fresh/fresh)、conf.json 读写全部拦截且 0 写 0 删
    const confMock = createInMemoryFsMock({
        root,
        ws,
        symlinks: {
            [path.join(ws, "conf")]: "D:\\SIYUAN\\conf",
        },
        files: baseFiles,
    });
    assert.throws(
        () => prepareFreshWorkspace(ws, { isFresh: false, managedRoots: [root], allowExactManagedRoot: false, fsOps: confMock }),
        /SANDBOX-SECURITY/,
    );
    assert.throws(
        () => prepareFreshWorkspace(ws, { isFresh: true, managedRoots: [root], allowExactManagedRoot: false, fsOps: confMock }),
        /SANDBOX-SECURITY/,
    );
    assert.throws(
        () => writeWorkspaceConf(ws, { managedRoots: [root], allowExactManagedRoot: false, fsOps: confMock }),
        /SANDBOX-SECURITY/,
    );
    assert.throws(
        () => readWorkspaceToken(ws, { managedRoots: [root], allowExactManagedRoot: false, fsOps: confMock }),
        /SANDBOX-SECURITY/,
    );
    assert.equal(confMock.writes.length, 0);
    assert.equal(confMock.deletes.length, 0);
    assert.ok(confMock.lstats.some((p) => p.toLowerCase().endsWith("\\conf") || p.toLowerCase().endsWith("/conf")));

    // 2. 子目录 data/plugins 为越界 junction -> prepareFreshWorkspace 与 copyDistToWorkspace 拦截且 0 写 0 删
    const pluginsMock = createInMemoryFsMock({
        root,
        ws,
        dirs: new Set([path.join(ws, "data")]),
        symlinks: {
            [path.join(ws, "data", "plugins")]: "D:\\SIYUAN\\data\\plugins",
        },
        files: baseFiles,
    });
    assert.throws(
        () => prepareFreshWorkspace(ws, { isFresh: false, managedRoots: [root], allowExactManagedRoot: false, fsOps: pluginsMock }),
        /SANDBOX-SECURITY/,
    );
    assert.throws(
        () => copyDistToWorkspace(ws, { managedRoots: [root], allowExactManagedRoot: false, skipBuild: true, fsOps: pluginsMock }),
        /SANDBOX-SECURITY/,
    );
    assert.equal(pluginsMock.writes.length, 0);
    assert.equal(pluginsMock.deletes.length, 0);

    // 3. 已存在插件子树内含重解析点 -> 递归检验拦截且 0 写 0 删
    const nestedMock = createInMemoryFsMock({
        root,
        ws,
        dirs: new Set([
            path.join(ws, "data"),
            path.join(ws, "data", "plugins"),
            path.join(ws, "data", "plugins", "xiaolv-common"),
        ]),
        symlinks: {
            [path.join(ws, "data", "plugins", "xiaolv-common", "i18n")]: "D:\\SIYUAN\\i18n",
        },
        files: baseFiles,
    });
    assert.throws(
        () => copyDistToWorkspace(ws, { managedRoots: [root], allowExactManagedRoot: false, skipBuild: true, fsOps: nestedMock }),
        /SANDBOX-SECURITY/,
    );
    assert.equal(nestedMock.writes.length, 0);
    assert.equal(nestedMock.deletes.length, 0);

    // 4. petals.json 与 kernel.log 越界重定向拦截
    const petalLogMock = createInMemoryFsMock({
        root,
        ws,
        dirs: new Set([path.join(ws, "data"), path.join(ws, "data", "storage")]),
        symlinks: {
            [path.join(ws, "data", "storage", "petal")]: "D:\\SIYUAN\\data\\storage\\petal",
            [path.join(ws, "kernel.log")]: "D:\\SIYUAN\\kernel.log",
        },
        files: baseFiles,
    });
    assert.throws(
        () => writePetalsConfig(ws, { managedRoots: [root], allowExactManagedRoot: false, fsOps: petalLogMock }),
        /SANDBOX-SECURITY/,
    );
    assert.throws(
        () => openKernelLog(ws, { managedRoots: [root], allowExactManagedRoot: false, fsOps: petalLogMock }),
        /SANDBOX-SECURITY/,
    );
    assert.equal(petalLogMock.writes.length, 0);
    assert.equal(petalLogMock.deletes.length, 0);
});

test("e2e-isolated 纯 mock 负例：外部非受管 SIYUAN_E2E_WS、子目录 junction 或端口换主时 0 mkdir、0 HTTP 写", async () => {
    const root = path.join(os.tmpdir(), "xlc-e2e-mock-root");
    const ws = path.join(root, "e2e-ws");
    const kernelPath = path.join(root, "SiYuan-Kernel.exe");
    const port = 16806;
    const spawnedPid = 66111;
    const createdAtMs = 1764000000000;

    // 1. 传入外部非受管 SIYUAN_E2E_WS（D:\SIYUAN、用户文档、os.tmpdir） -> runE2eIsolated 直接拒绝，0 mkdir / 0 spawn / 0 HTTP
    for (const badWs of ["D:\\SIYUAN", "C:\\Users\\Admin\\Documents\\Notes", os.tmpdir()]) {
        const mockFs = createInMemoryFsMock({ root, ws });
        let spawnCalls = 0;
        let fetchCalls = 0;
        await assert.rejects(
            () => runE2eIsolated({
                argv: ["--port", String(port)],
                env: { SIYUAN_E2E_WS: badWs },
                managedRoots: [root],
                allowExactManagedRoot: false,
                fsOps: mockFs,
                platform: "win32",
                resolveKernelFn: () => ({ kernel: kernelPath, appDir: "D:\\RJ\\SiYuan\\resources" }),
                spawnFn: () => { spawnCalls += 1; return { pid: spawnedPid }; },
                fetchImpl: async () => { fetchCalls += 1; return { ok: true, json: async () => ({ code: 0, data: {} }) }; },
                portProbeFn: () => "TCP 127.0.0.1:1 0.0.0.0:0 LISTENING 1\n",
            }),
            /SANDBOX-SECURITY/,
        );
        assert.equal(mockFs.writes.length, 0, `${badWs} 不允许任何 mkdir/open/write`);
        assert.equal(spawnCalls, 0);
        assert.equal(fetchCalls, 0);
    }

    // 2. 禁止端口（6806）直接拒绝
    const portMockFs = createInMemoryFsMock({ root, ws });
    await assert.rejects(
        () => runE2eIsolated({
            argv: ["--port", "6806"],
            env: { SIYUAN_E2E_WS: ws },
            managedRoots: [root],
            allowExactManagedRoot: false,
            fsOps: portMockFs,
        }),
        /SANDBOX-PORT/,
    );
    assert.equal(portMockFs.writes.length, 0);

    // 3. 合法 workspace + 合法 owner marker，但子目录 conf 为越界 junction -> prepareE2eWorkspace/openE2eKernelLog/readE2eToken 拦截，0 mkdir/0 写
    const juncFs = createInMemoryFsMock({
        root,
        ws,
        symlinks: {
            [path.join(ws, "conf")]: "D:\\SIYUAN\\conf",
            [path.join(ws, ".kernel.log")]: "D:\\SIYUAN\\kernel.log",
        },
        files: {
            [path.join(ws, OWNER_MARKER_FILE)]: JSON.stringify({
                owner: XLC_E2E_OWNER,
                workspace: ws,
                port,
                pid: process.pid,
                kernelPid: spawnedPid,
                kernelCreatedAtMs: createdAtMs,
                kernelPath,
            }),
        },
    });
    assert.throws(
        () => prepareE2eWorkspace(ws, { managedRoots: [root], allowExactManagedRoot: false, fsOps: juncFs }),
        /SANDBOX-SECURITY/,
    );
    assert.throws(
        () => openE2eKernelLog(ws, { managedRoots: [root], allowExactManagedRoot: false, fsOps: juncFs }),
        /SANDBOX-SECURITY/,
    );
    assert.throws(
        () => readE2eToken(ws, { managedRoots: [root], allowExactManagedRoot: false, fsOps: juncFs }),
        /SANDBOX-SECURITY/,
    );
    assert.equal(juncFs.writes.length, 0);

    // 4. 启动后端口换主（另一 PID 监听端口）-> 每次 HTTP 写入前拦截，0 HTTP 写
    const validFs = createInMemoryFsMock({
        root,
        ws,
        dirs: new Set([path.join(ws, "conf")]),
        files: {
            [path.join(ws, OWNER_MARKER_FILE)]: JSON.stringify({
                owner: XLC_E2E_OWNER,
                workspace: ws,
                port,
                pid: process.pid,
                kernelPid: spawnedPid,
                kernelCreatedAtMs: createdAtMs,
                kernelPath,
            }),
            [path.join(ws, "conf", "conf.json")]: JSON.stringify({ api: { token: "tok-e2e" } }),
        },
    });

    let httpWriteCalls = 0;
    const hijackVerify = () => verifySpawnedE2eListener({
        origin: `http://127.0.0.1:${port}`,
        port,
        workspace: ws,
        spawnedPid,
        kernelPath,
        kernelCreatedAtMs: createdAtMs,
        managedRoots: [root],
        allowExactManagedRoot: false,
        platform: "win32",
        portProbeFn: () => `  TCP    127.0.0.1:${port}    0.0.0.0:0    LISTENING    99444\n`,
        processInspectorFn: () => ({
            pid: spawnedPid,
            name: "SiYuan-Kernel.exe",
            executablePath: kernelPath,
            creationTimeMs: createdAtMs,
            commandLine: `"${kernelPath}" serve -w "${ws}" --port ${port}`,
        }),
        fsOps: validFs,
    });

    await assert.rejects(
        () => warmupAndSeedE2eNotebook(`http://127.0.0.1:${port}`, "tok-e2e", {
            verifyListenerFn: hijackVerify,
            fetchImpl: async () => { httpWriteCalls += 1; return { ok: true, json: async () => ({ code: 0, data: {} }) }; },
        }),
        /SANDBOX-SECURITY/,
    );
    assert.equal(httpWriteCalls, 0, "端口换主后绝不允许任何 HTTP 写入");

    // 5. 全链路 runE2eIsolated 在写入前若端口突然换主 -> 拦截并零写入业务请求（只允许探活）
    let apiPostRoutes = [];
    let portHijacked = false;
    await assert.rejects(
        () => runE2eIsolated({
            argv: ["--port", String(port)],
            env: { SIYUAN_E2E_WS: ws },
            managedRoots: [root],
            allowExactManagedRoot: false,
            fsOps: validFs,
            platform: "win32",
            sleepFn: async () => {},
            resolveKernelFn: () => ({ kernel: kernelPath, appDir: "D:\\RJ\\SiYuan\\resources" }),
            spawnFn: () => ({ pid: spawnedPid }),
            portProbeFn: () => {
                if (apiPostRoutes.length === 0 && !portHijacked) {
                    // 第一次 preListeners 检查空闲；probe 就绪之后切为换主
                    return "TCP 127.0.0.1:1 0.0.0.0:0 LISTENING 1\n";
                }
                return `  TCP    127.0.0.1:${port}    0.0.0.0:0    LISTENING    88777\n`;
            },
            processInspectorFn: () => ({
                pid: spawnedPid,
                name: "SiYuan-Kernel.exe",
                executablePath: kernelPath,
                creationTimeMs: createdAtMs,
                commandLine: `"${kernelPath}" serve -w "${ws}" --port ${port}`,
            }),
            fetchImpl: async (url) => {
                if (String(url).endsWith("/api/system/version")) {
                    portHijacked = true;
                    return { ok: true, json: async () => ({ code: 0, data: "3.8.9" }) };
                }
                apiPostRoutes.push(String(url));
                return { ok: true, json: async () => ({ code: 0, data: {} }) };
            },
        }),
        /SANDBOX-SECURITY/,
    );
    assert.equal(apiPostRoutes.length, 0, "端口换主后绝不发送任何业务写请求或 /api/system/exit");

    // 6. 正例：合法 workspace + marker + 监听归属通过 -> verifySpawnedE2eListener 与 e2eApi 放行
    const okVerify = () => verifySpawnedE2eListener({
        origin: `http://127.0.0.1:${port}`,
        port,
        workspace: ws,
        spawnedPid,
        kernelPath,
        kernelCreatedAtMs: createdAtMs,
        managedRoots: [root],
        allowExactManagedRoot: false,
        platform: "win32",
        portProbeFn: () => `  TCP    127.0.0.1:${port}    0.0.0.0:0    LISTENING    ${spawnedPid}\n`,
        processInspectorFn: () => ({
            pid: spawnedPid,
            name: "SiYuan-Kernel.exe",
            executablePath: kernelPath,
            creationTimeMs: createdAtMs,
            commandLine: `"${kernelPath}" serve -w "${ws}" --port ${port}`,
        }),
        fsOps: validFs,
    });
    const okRes = await e2eApi(`http://127.0.0.1:${port}`, "tok-e2e", "/api/notebook/lsNotebooks", {}, {
        verifyListenerFn: okVerify,
        fetchImpl: async () => { httpWriteCalls += 1; return { ok: true, json: async () => ({ code: 0, data: { notebooks: [] } }) }; },
    });
    assert.equal(okRes.code, 0);
    assert.equal(httpWriteCalls, 1);
    assert.equal(assertSafeManagedTargetPath(path.join(ws, "conf", "conf.json"), ws, { fsOps: validFs }), path.resolve(ws, "conf", "conf.json"));
});

test("e2e-isolated 与 e2e-real-checklist 强制隔离 --home-dir 与 HOME/USERPROFILE/APPDATA，绝不触碰宿主 .config/siyuan", async () => {
    const root = path.join(os.tmpdir(), "xlc-e2e-hermetic-test");
    const ws = path.join(root, "ws");
    const kernelPath = path.join(root, "SiYuan-Kernel.exe");
    const port = 16899;
    const spawnedPid = 66222;
    const createdAtMs = 1764000000000;
    const mockFs = createInMemoryFsMock({
        root,
        ws,
        dirs: new Set([path.join(ws, "conf")]),
        files: {
            [path.join(ws, OWNER_MARKER_FILE)]: JSON.stringify({
                owner: XLC_E2E_OWNER,
                workspace: ws,
                port,
                pid: process.pid,
                kernelPid: spawnedPid,
                kernelCreatedAtMs: createdAtMs,
                kernelPath,
            }),
            [path.join(ws, "conf", "conf.json")]: JSON.stringify({ api: { token: "tok-hermetic" } }),
        },
    });
    let capturedSpawn = null;
    let probeCount = 0;
    const code = await runE2eIsolated({
        argv: ["--port", String(port), "--keep"],
        env: {
            SIYUAN_E2E_WS: ws,
            HOME: "C:\\Users\\Admin",
            USERPROFILE: "C:\\Users\\Admin",
            APPDATA: "C:\\Users\\Admin\\AppData\\Roaming",
        },
        managedRoots: [root],
        allowExactManagedRoot: false,
        fsOps: mockFs,
        platform: "win32",
        sleepFn: async () => {},
        resolveKernelFn: () => ({ kernel: kernelPath, appDir: "D:\\RJ\\SiYuan\\resources" }),
        spawnFn: (exe, args, opts) => {
            capturedSpawn = { exe, args, opts };
            return { pid: spawnedPid };
        },
        portProbeFn: () => {
            probeCount += 1;
            return probeCount === 1
                ? "TCP 127.0.0.1:1 0.0.0.0:0 LISTENING 1\n"
                : `  TCP    127.0.0.1:${port}    0.0.0.0:0    LISTENING    ${spawnedPid}\n`;
        },
        processInspectorFn: () => ({
            pid: spawnedPid,
            name: "SiYuan-Kernel.exe",
            executablePath: kernelPath,
            creationTimeMs: createdAtMs,
            commandLine: `"${kernelPath}" serve -w "${ws}" --home-dir "${path.join(ws, ".xlc-hermetic-home")}" --port ${port} --fixed-port=false`,
        }),
        fetchImpl: async (url) => {
            if (!capturedSpawn && String(url).endsWith("/api/system/version")) {
                return { ok: false, json: async () => null };
            }
            if (String(url).endsWith("/api/notebook/lsNotebooks")) {
                return { ok: true, json: async () => ({ code: 0, data: { notebooks: [{ id: "20261128010000-nb00001", closed: false }] } }) };
            }
            if (String(url).endsWith("/api/filetree/createDocWithMd")) {
                return { ok: true, json: async () => ({ code: 0, data: "20261128010000-doc0001" }) };
            }
            return { ok: true, json: async () => ({ code: 0, data: "3.8.12" }) };
        },
        runChildSuiteFn: async () => 0,
    });
    assert.equal(code, 0);
    assert.ok(capturedSpawn);
    const homeFlagIdx = capturedSpawn.args.indexOf("--home-dir");
    assert.ok(homeFlagIdx >= 0, "must pass --home-dir");
    const expectedHome = path.resolve(ws, ".xlc-hermetic-home");
    assert.equal(path.resolve(capturedSpawn.args[homeFlagIdx + 1]), expectedHome);
    assert.ok(capturedSpawn.args.includes("--fixed-port=false"), "must pass --fixed-port=false");
    assert.equal(path.resolve(capturedSpawn.opts.env.HOME), expectedHome);
    assert.equal(path.resolve(capturedSpawn.opts.env.USERPROFILE), expectedHome);
    assert.equal(path.resolve(capturedSpawn.opts.env.XDG_CONFIG_HOME), path.join(expectedHome, ".config"));
    assert.equal(path.resolve(capturedSpawn.opts.env.APPDATA), path.join(expectedHome, "AppData", "Roaming"));
    assert.equal(path.resolve(capturedSpawn.opts.env.LOCALAPPDATA), path.join(expectedHome, "AppData", "Local"));
    assert.equal(path.resolve(capturedSpawn.opts.env.TEMP), path.resolve(ws, ".xlc-hermetic-tmp"));

    // 静态源码门禁：e2e-real-checklist.cjs 同样必须传递 --home-dir 与 --fixed-port=false 及 HOME/USERPROFILE 隔离
    const checklistSrc = fs.readFileSync(path.join(__dirname, "..", "scripts", "e2e-real-checklist.cjs"), "utf8");
    assert.match(checklistSrc, /"--home-dir"/);
    assert.match(checklistSrc, /"--fixed-port=false"/);
    assert.match(checklistSrc, /USERPROFILE:\s*homeDir/);
    assert.match(checklistSrc, /HOME:\s*homeDir/);
});
