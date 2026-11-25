"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
    assertManagedSandboxWorkspace,
    verifyOwnedKernelProcess,
    writeOwnerMarker,
} = require("../scripts/lib/isolated-sandbox-guard.cjs");
const {
    XLC_SERVE_OWNER,
    stopLiveInstance,
    tryReuseLiveInstance,
    prepareFreshWorkspace,
} = require("../scripts/serve-isolated.cjs");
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
    const kernelPath = "D:\\RJ\\SiYuan\\resources\\kernel\\SiYuan-Kernel.exe";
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
    const kernelPath = "D:\\RJ\\SiYuan\\resources\\kernel\\SiYuan-Kernel.exe";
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
