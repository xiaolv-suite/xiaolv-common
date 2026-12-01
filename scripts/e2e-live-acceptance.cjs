// 真实思源浏览器离线隔离 E2E 验收脚本（100% 直接复用 Wave 0-B hermetic-sandbox.mjs 的 withSandbox）
// 1) 原生桌面端真点罗盘唤起常用搜索，离线下动态加载 CaptureDialog/Discovery/VariableForm/Dock 并完成新建保存回读；
// 1.5) 窄模式非模态去虚化遮罩 + 零操作栏重叠 + 同文档跨段 & 跨文档(A→B)自由点选插入 + 非模态 Tab 离开浮窗；
// 2) 390×844 原生 /stage/build/mobile/ 可见与横向零溢出；
// 3) 真实 setAppearance 深浅切双背景变化；
// 4) --verify-occupied-port-negative：占用端口 0 TCP/0 HTTP/0 外部进程清退，宿主哈希零变；
// 5) --verify-alive-pid-free-port-negative：PID 仍活但端口已空闲时，不复用、不删目录、非零退出。
"use strict";

const {execFileSync, spawn} = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const {pathToFileURL} = require("node:url");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const PLUGIN_ID = "xiaolv-common";
const SANDBOX_MOD_URL = pathToFileURL(path.resolve(ROOT, "..", "scripts", "e2e", "shared", "hermetic-sandbox.mjs")).href;

const args = process.argv.slice(2);
const flag = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : "") : null;
};
const VERIFY_OCCUPIED_NEG = args.includes("--verify-occupied-port-negative");
const VERIFY_ALIVE_PID_NEG = args.includes("--verify-alive-pid-free-port-negative");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChromePidsByToken(token) {
    try {
        const out = execFileSync(
            "pwsh",
            [
                "-NoProfile",
                "-Command",
                `Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'chrome.exe' -and $_.CommandLine -like '*${token}*' } | Select-Object -ExpandProperty ProcessId`,
            ],
            {encoding: "utf8", windowsHide: true}
        );
        return out
            .split(/\r?\n/)
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isInteger(n) && n > 0 && n !== process.pid);
    } catch {
        return [];
    }
}

async function waitUntil(predicate, label, timeoutMs = 60000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            if (await predicate()) return;
        } catch {}
        await sleep(150);
    }
    throw new Error(`等待超时 [${timeoutMs}ms]: ${label}`);
}

async function runOccupiedPortNegative(sandbox) {
    console.log("══════════════════════════════════════════════════════════════════");
    console.log(" 🛡️  反例门禁 1：占用端口 0 TCP / 0 HTTP / 0 外部进程清退验证");
    console.log("══════════════════════════════════════════════════════════════════");
    const port = 32799;
    const hostBefore = sandbox.captureHostConfigHashes();
    const dummyScript = `
const http = require("node:http");
let connections = 0;
let requests = 0;
const srv = http.createServer((req, res) => {
    requests++;
    res.writeHead(200);
    res.end("DUMMY_OK");
});
srv.on("connection", () => { connections++; });
srv.listen(${port}, "127.0.0.1", () => {
    console.log(JSON.stringify({event: "DUMMY_LISTENING", pid: process.pid}));
});
process.stdin.on("data", (d) => {
    if (d.toString().includes("REPORT_AND_EXIT")) {
        console.log(JSON.stringify({event: "DUMMY_STATS", pid: process.pid, connections, requests}));
        srv.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 300);
    }
});
`;
    const dummy = spawn(process.execPath, ["-e", dummyScript], {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
    });
    const dummyPid = dummy.pid;
    let dummyOut = "";
    dummy.stdout.on("data", (d) => { dummyOut += d.toString(); });
    await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error("Dummy listener start timeout")), 5000);
        const chk = () => {
            if (dummyOut.includes("DUMMY_LISTENING")) {
                clearTimeout(t);
                resolve();
            } else {
                setTimeout(chk, 50);
            }
        };
        chk();
    });

    let bodyErr = null;
    try {
        const childRes = await new Promise((resolve) => {
            const child = spawn(process.execPath, [__filename, "--port", String(port)], {
                stdio: ["ignore", "pipe", "pipe"],
                windowsHide: true,
            });
            let out = "";
            let err = "";
            child.stdout.on("data", (d) => { out += d.toString(); });
            child.stderr.on("data", (d) => { err += d.toString(); });
            child.once("exit", (code) => resolve({code, out, err}));
        });

        assert.notEqual(childRes.code, 0, "占用端口下验收脚本必须拒启并非零退出");
        assert.ok(
            childRes.err.includes("SANDBOX-PORT-OCCUPIED") || childRes.out.includes("SANDBOX-PORT-OCCUPIED"),
            `错误信息必须明确报 SANDBOX-PORT-OCCUPIED，实际: ${childRes.err}`
        );

        const listeningAfter = [...sandbox.getListeningPids(port)];
        assert.deepEqual(listeningAfter, [dummyPid], "外部占用进程 PID 必须保持存活独占端口，严禁被误杀");

        dummy.stdin.write("REPORT_AND_EXIT\n");
        await new Promise((resolve) => {
            const t = setTimeout(resolve, 3000);
            dummy.once("exit", () => { clearTimeout(t); resolve(); });
        });
        const m = dummyOut.match(/\{"event":"DUMMY_STATS"[^\n]+\}/);
        assert.ok(m, "必须收到 dummy server 统计报告");
        const stats = JSON.parse(m[0]);
        assert.equal(stats.connections, 0, "占用端口下 TCP 连接数必须严格为 0");
        assert.equal(stats.requests, 0, "占用端口下 HTTP 请求数必须严格为 0");

        const hostCheck = sandbox.assertHostUnchanged(hostBefore);
        assert.equal(hostCheck.ok, true, "占用端口反例期间宿主配置哈希必须零变");
        console.log("  ✔ 反例 1 通过：占用端口拒启、0 TCP 连接、0 HTTP 请求、外部进程零清退、宿主哈希零变！");
    } catch (err) {
        bodyErr = err;
        throw err;
    } finally {
        await cleanupDummyChildSafely({sandbox, childProc: dummy, port, bodyErr});
    }

    await runNeg1ExitedChildPidReuseSubtest(sandbox);
    const hostCheckFinal = sandbox.assertHostUnchanged(hostBefore);
    assert.equal(hostCheckFinal.ok, true, "反例 1 全程结束后宿主配置哈希必须零变");
}

async function cleanupDummyChildSafely({sandbox, childProc, port, bodyErr = null}) {
    const cleanupErrors = [];
    let skippedExitedChild = false;
    let killCalled = false;

    try {
        // 严禁对已退出 ChildProcess 的裸 PID 调 process.kill(pid,0) 或 terminatePidTree(pid)，防 OS PID 复用误杀！
        if (!childProc || childProc.exitCode !== null || childProc.signalCode !== null) {
            skippedExitedChild = true;
        } else {
            killCalled = true;
            const exitWait = new Promise((resolve) => {
                if (childProc.exitCode !== null || childProc.signalCode !== null) return resolve(true);
                const t = setTimeout(() => resolve(false), 3000);
                childProc.once("exit", () => {
                    clearTimeout(t);
                    resolve(true);
                });
            });
            try {
                childProc.kill();
            } catch (err) {
                if (childProc.exitCode === null && childProc.signalCode === null) {
                    cleanupErrors.push(new Error(`[NEG1-CLEANUP-FAILED] childProc.kill() 失败: ${err.message}`));
                }
            }
            const exited = await exitWait;
            if (!exited && childProc.exitCode === null && childProc.signalCode === null) {
                cleanupErrors.push(new Error(`[NEG1-CLEANUP-FAILED] dummy ChildProcess (pid=${childProc.pid}) 在 kill 后 3s 内未退出`));
            }
        }
    } catch (err) {
        cleanupErrors.push(err);
    }

    let portFree = false;
    try {
        portFree = await sandbox.waitForPortFree(port, 5000);
    } catch (err) {
        cleanupErrors.push(err);
    }
    if (!portFree) {
        cleanupErrors.push(new Error(`[NEG1-CLEANUP-FAILED] 清理后端口 ${port} 仍被占用`));
    }
    if (cleanupErrors.length > 0) {
        if (bodyErr) {
            throw new Error(`${bodyErr.message} | ${cleanupErrors[0].message}`);
        }
        throw cleanupErrors[0];
    }
    return {skippedExitedChild, killCalled, portFree};
}

async function runNeg1ExitedChildPidReuseSubtest(sandbox) {
    const port = 32796;
    const terminateCalls = [];
    sandbox.setTerminateObserverForTest((pid) => terminateCalls.push(pid));

    // 1. 构造已退出的原 dummy ChildProcess
    const exitedDummy = spawn(process.execPath, ["-e", "process.exit(0);"], {
        stdio: "ignore",
        windowsHide: true,
    });
    await new Promise((resolve) => exitedDummy.once("exit", resolve));
    assert.equal(exitedDummy.exitCode, 0, "前提：原 dummy 进程已正常退出");

    // 2. 启动一个无关常驻进程（模拟 PID 复用后的外部进程），确认清理绝对不会波及它或调 kill/terminatePidTree
    const unrelatedProc = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000);"], {
        stdio: "ignore",
        windowsHide: true,
    });
    const origKill = exitedDummy.kill.bind(exitedDummy);
    let dummyKillHookCalls = 0;
    exitedDummy.kill = (...a) => {
        dummyKillHookCalls += 1;
        return origKill(...a);
    };

    try {
        const cleanRes = await cleanupDummyChildSafely({sandbox, childProc: exitedDummy, port});
        assert.equal(cleanRes.skippedExitedChild, true, "已退出 ChildProcess 必须跳过终止");
        assert.equal(cleanRes.killCalled, false, "已退出 ChildProcess 绝不得触发 kill");
        assert.equal(dummyKillHookCalls, 0, "已退出 ChildProcess 绝不得调用 child.kill()");
        assert.equal(terminateCalls.length, 0, "已退出 ChildProcess 绝不得触发裸 PID terminatePidTree");
        assert.equal(unrelatedProc.exitCode, null, "外部进程必须保持存活零误杀");
        console.log("  ✔ 反例 1B 通过：已退出 ChildProcess / PID 复用防护 -> 0 kill、0 terminatePidTree、外部进程零误杀！");
    } finally {
        sandbox.setTerminateObserverForTest(null);
        await cleanupDummyChildSafely({sandbox, childProc: unrelatedProc, port});
    }
}

async function verifyAndCleanNeg2RunDir({sandbox, port, runId, negRunsRoot, expectedRunDir, capturedPid, bodyErr = null}) {
    const cleanupErrors = [];
    let dirDeleted = false;
    try {
        const portFree = await sandbox.waitForPortFree(port, 5000);
        if (!portFree) {
            cleanupErrors.push(new Error(`[NEG2-CLEANUP-FAILED] 端口 ${port} 未释放，保留 ${expectedRunDir}`));
        }
        if (!Number.isInteger(capturedPid) || capturedPid < 1) {
            cleanupErrors.push(new Error(`[NEG2-CLEANUP-FAILED] 未知或无效的 capturedPid=${String(capturedPid)}，禁止删目录并保留 ${expectedRunDir}`));
        } else {
            const stillAlive = sandbox.inspectProcessIdentity(capturedPid);
            if (stillAlive !== null) {
                cleanupErrors.push(new Error(`[NEG2-CLEANUP-FAILED] 负例内核 PID=${capturedPid} 仍存活，保留 ${expectedRunDir}`));
            }
        }
        if (cleanupErrors.length === 0 && fs.existsSync(expectedRunDir)) {
            sandbox.safeDeleteSandboxRun({runDir: expectedRunDir, runId});
            if (fs.existsSync(negRunsRoot) && fs.readdirSync(negRunsRoot).length === 0) {
                fs.rmdirSync(negRunsRoot);
            }
            dirDeleted = !fs.existsSync(expectedRunDir);
        }
    } catch (err) {
        const msg = err?.message || String(err);
        cleanupErrors.push(msg.includes("[NEG2-CLEANUP-FAILED]") ? err : new Error(`[NEG2-CLEANUP-FAILED] ${msg}`));
    }
    if (cleanupErrors.length > 0) {
        if (bodyErr) {
            throw new Error(`${bodyErr.message} | ${cleanupErrors[0].message}`);
        }
        throw cleanupErrors[0];
    }
    return {dirDeleted};
}

async function runNeg2MalformedAndProbeFailureSubtests(sandbox) {
    const port = 32797;
    // Subtest B: malformed/no NEG_RESULT (capturedPid = null) -> 必须保留目录并抛 [NEG2-CLEANUP-FAILED]
    {
        const runId = `xlc-neg2-malformed-${Date.now()}-${process.pid}`;
        const negRunsRoot = sandbox.assertSafeSandboxPath(
            path.join(os.tmpdir(), `xlc-neg2-malformed-root-${Date.now()}-${process.pid}`)
        );
        const run = sandbox.createSandboxRun({runsRoot: negRunsRoot, runId, port});
        let errCaught = null;
        try {
            await verifyAndCleanNeg2RunDir({
                sandbox,
                port,
                runId,
                negRunsRoot,
                expectedRunDir: run.runDir,
                capturedPid: null,
                bodyErr: new Error("missing NEG_RESULT"),
            });
        } catch (err) {
            errCaught = err;
        }
        try {
            assert.ok(errCaught && errCaught.message.includes("[NEG2-CLEANUP-FAILED]"), `malformed/no NEG_RESULT 必须抛 [NEG2-CLEANUP-FAILED]，实际: ${errCaught?.message}`);
            assert.equal(fs.existsSync(run.runDir), true, "未知 PID 状态下严禁删除沙箱目录");
            assert.equal(fs.existsSync(path.join(run.runDir, sandbox.SANDBOX_MARKER_FILE)), true, "未知 PID 状态下必须保留 .xiaolv-sandbox.json");
        } finally {
            sandbox.safeDeleteSandboxRun(run);
            if (fs.existsSync(negRunsRoot) && fs.readdirSync(negRunsRoot).length === 0) {
                fs.rmdirSync(negRunsRoot);
            }
        }
        console.log("  ✔ 反例 2B 通过：malformed/no NEG_RESULT (capturedPid=null) -> 保留目录与标记并抛 [NEG2-CLEANUP-FAILED]");
    }

    // Subtest C: PID probe failure (inspectProcessIdentity 抛错) -> 必须保留目录并抛 [NEG2-CLEANUP-FAILED]
    {
        const runId = `xlc-neg2-probe-${Date.now()}-${process.pid}`;
        const negRunsRoot = sandbox.assertSafeSandboxPath(
            path.join(os.tmpdir(), `xlc-neg2-probe-root-${Date.now()}-${process.pid}`)
        );
        const run = sandbox.createSandboxRun({runsRoot: negRunsRoot, runId, port});
        let errCaught = null;
        sandbox.setProcessInspectorForTest(() => {
            throw new Error("simulated inspectProcessIdentity failure");
        });
        try {
            await verifyAndCleanNeg2RunDir({
                sandbox,
                port,
                runId,
                negRunsRoot,
                expectedRunDir: run.runDir,
                capturedPid: 999999,
                bodyErr: null,
            });
        } catch (err) {
            errCaught = err;
        } finally {
            sandbox.setProcessInspectorForTest(null);
        }
        try {
            assert.ok(errCaught && errCaught.message.includes("[NEG2-CLEANUP-FAILED]"), `PID probe failure 必须抛 [NEG2-CLEANUP-FAILED]，实际: ${errCaught?.message}`);
            assert.equal(fs.existsSync(run.runDir), true, "探针异常状态下严禁删除沙箱目录");
            assert.equal(fs.existsSync(path.join(run.runDir, sandbox.SANDBOX_MARKER_FILE)), true, "探针异常状态下必须保留 .xiaolv-sandbox.json");
        } finally {
            sandbox.safeDeleteSandboxRun(run);
            if (fs.existsSync(negRunsRoot) && fs.readdirSync(negRunsRoot).length === 0) {
                fs.rmdirSync(negRunsRoot);
            }
        }
        console.log("  ✔ 反例 2C 通过：PID probe failure -> 保留目录与标记并抛 [NEG2-CLEANUP-FAILED]");
    }
}

async function runAlivePidFreePortNegative(sandbox) {
    console.log("══════════════════════════════════════════════════════════════════");
    console.log(" 🛡️  反例门禁 2：PID 仍活但端口已空闲 / 未知 PID / 探针异常 Fail-Closed 验证");
    console.log("══════════════════════════════════════════════════════════════════");
    const port = 32798;
    const runId = `xlc-neg-alive-${Date.now()}-${process.pid}`;
    const negRunsRoot = sandbox.assertSafeSandboxPath(
        path.join(os.tmpdir(), `xlc-alive-pid-neg-${Date.now()}-${process.pid}`)
    );
    const expectedRunDir = path.join(negRunsRoot, runId);
    const hostBefore = sandbox.captureHostConfigHashes();

    // 子进程内直接调用与本脚本一致的 sandbox.withSandbox，使用独立 negRunsRoot 并在 stop 后注入“端口已释放但 kernel PID 仍活”
    const probeScript = `
const sandbox = await import(${JSON.stringify(SANDBOX_MOD_URL)});
let capturedPid = null;
let capturedRunDir = null;
let reusedPhaseCalled = false;
try {
    await sandbox.withSandbox({ runsRoot: ${JSON.stringify(negRunsRoot)}, runId: ${JSON.stringify(runId)}, port: ${port}, releaseWaitMs: 300, timeoutMs: 30000 }, async ({ run, kernel }) => {
        capturedPid = kernel.pid;
        capturedRunDir = run.runDir;
        // 注入：假定端口随后释放，但内核 PID 在 stop 后仍被探针报告为存活（不可证明退出）
        sandbox.setProcessInspectorForTest((pid) => {
            if (pid === capturedPid) {
                return {
                    pid: capturedPid,
                    name: "SiYuan-Kernel.exe",
                    executablePath: sandbox.KERNEL_PATH,
                    creationTimeMs: kernel.expectedMarker?.kernelCreatedAtMs ?? Date.now(),
                    commandLine: \`"\${sandbox.KERNEL_PATH}" serve --workspace "\${run.wsDir}" --home-dir "\${run.homeDir}"\`,
                };
            }
            return null;
        });
    });
    // 若清理未 fail-closed 抛错才会走到下一阶段复用分支
    reusedPhaseCalled = true;
} catch (err) {
    console.log(JSON.stringify({
        event: "NEG_RESULT",
        err: err.message,
        capturedPid,
        capturedRunDir,
        reusedPhaseCalled,
    }));
    process.exit(1);
} finally {
    sandbox.setProcessInspectorForTest(null);
}
process.exit(0);
`;
    const childRes = await new Promise((resolve) => {
        const child = spawn(process.execPath, ["--input-type=module", "-e", probeScript], {
            stdio: ["ignore", "pipe", "pipe"],
            windowsHide: true,
        });
        let out = "";
        let err = "";
        child.stdout.on("data", (d) => { out += d.toString(); });
        child.stderr.on("data", (d) => { err += d.toString(); });
        child.once("exit", (code) => resolve({code, out, err}));
    });

    let bodyErr = null;
    let capturedPid = null;
    try {
        assert.notEqual(childRes.code, 0, "PID 仍活但端口已空闲时必须非零退出");
        const m = childRes.out.match(/\{"event":"NEG_RESULT"[^\n]+\}/);
        assert.ok(m, `必须输出结构化 fail-closed 失败诊断，实际 stdout=${childRes.out}, stderr=${childRes.err}`);
        const res = JSON.parse(m[0]);
        capturedPid = res.capturedPid;
        assert.equal(res.reusedPhaseCalled, false, "PID 未确认退出前绝不允许进入后续阶段或复用 workspace");
        assert.ok(
            res.err.includes("SANDBOX-CLEANUP-UNVERIFIED") || res.err.includes("SANDBOX-CLEANUP-PRESERVED"),
            `错误码必须明确表明清理未确认/保留目录，实际: ${res.err}`
        );
        assert.equal(sandbox.getListeningPids(port).size, 0, "前提条件：端口此时必须已空闲");
        assert.equal(fs.existsSync(expectedRunDir), true, "PID 仍活时严禁删除沙箱目录，必须保留供 doctor 核验");
        assert.equal(fs.existsSync(path.join(expectedRunDir, sandbox.SANDBOX_MARKER_FILE)), true, "必须保留 .xiaolv-sandbox.json 标记文件");

        const hostCheck = sandbox.assertHostUnchanged(hostBefore);
        assert.equal(hostCheck.ok, true, "反例 2 期间宿主配置哈希必须零变");
        console.log("  ✔ 反例 2A 通过：PID 仍活但端口已空闲 -> 拒绝复用、保留沙箱目录与标记、非零退出、宿主哈希零变！");
    } catch (err) {
        bodyErr = err;
        throw err;
    } finally {
        await verifyAndCleanNeg2RunDir({
            sandbox,
            port,
            runId,
            negRunsRoot,
            expectedRunDir,
            capturedPid,
            bodyErr,
        });
    }

    await runNeg2MalformedAndProbeFailureSubtests(sandbox);
    const hostCheckFinal = sandbox.assertHostUnchanged(hostBefore);
    assert.equal(hostCheckFinal.ok, true, "反例 2 全程结束后宿主配置哈希必须零变");
}

async function main() {
    const sandbox = await import(SANDBOX_MOD_URL);

    if (VERIFY_OCCUPIED_NEG) {
        await runOccupiedPortNegative(sandbox);
        return;
    }
    if (VERIFY_ALIVE_PID_NEG) {
        await runAlivePidFreePortNegative(sandbox);
        return;
    }

    console.log("══════════════════════════════════════════════════════════════════");
    console.log(" 🐴 小驴常用 · 真实思源浏览器离线隔离 E2E 验收 (withSandbox 共享守卫)");
    console.log("══════════════════════════════════════════════════════════════════");

    const explicitPortRaw = flag("--port") || process.env.SIYUAN_E2E_PORT || "";
    let port;
    if (explicitPortRaw) {
        port = sandbox.assertValidPort(explicitPortRaw);
    } else {
        for (let attempt = 0; attempt < 30; attempt++) {
            const candidate = 32000 + Math.floor(Math.random() * 1000);
            sandbox.assertValidPort(candidate);
            if (sandbox.getListeningPids(candidate).size === 0) {
                port = candidate;
                break;
            }
        }
        if (!port) throw new Error("无法在 32000-32999 分配空闲端口");
    }

    const hostBefore = sandbox.captureHostConfigHashes();
    console.log(`[isolation] 宿主配置基线 SHA-256: workspace=${hostBefore.workspaceJson.slice(0, 12)}, port=${hostBefore.portJson.slice(0, 12)}`);

    const runId = `xlc-live-${Date.now()}-${process.pid}`;
    await sandbox.withSandbox(
        {
            runsRoot: sandbox.DEFAULT_SANDBOX_RUNS_ROOT,
            runId,
            port,
            timeoutMs: 60000,
        },
        async ({run, kernel, registerBrowserPid}) => {
            const ORIGIN = run.baseURL;
            const MOBILE_URL = `${ORIGIN}/stage/build/mobile/`;
            const ws = run.wsDir;

            const assertExclusiveKernel = () => {
                const pids = sandbox.getListeningPids(run.port);
                if (pids.size !== 1 || !pids.has(kernel.pid)) {
                    throw new Error(`[SANDBOX-ASSERT] 端口 ${run.port} 监听 PID 集合 ${JSON.stringify([...pids])} !== {${kernel.pid}}`);
                }
            };

            const api = async (token, endpoint, body = {}) => {
                assertExclusiveKernel();
                const res = await fetch(`${ORIGIN}${endpoint}`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        ...(token ? {Authorization: `Token ${token}`} : {}),
                    },
                    body: JSON.stringify(body),
                    signal: AbortSignal.timeout(20000),
                });
                return res.json();
            };

            const registerVerifiedBrowsers = () => {
                for (const bpid of findChromePidsByToken(runId)) {
                    registerBrowserPid(bpid);
                }
            };

            console.log(`✔ [kernel] withSandbox 隔离内核就绪 v${kernel.version}，port=${run.port}，独占 PID=${kernel.pid}`);

            await waitUntil(async () => {
                assertExclusiveKernel();
                const boot = await fetch(`${ORIGIN}/api/system/bootProgress`, {method: "POST"})
                    .then((r) => r.json())
                    .catch(() => null);
                return Boolean(boot?.code === 0 && boot.data?.progress >= 100);
            }, "等待思源内核启动进度到达 100%", 60000);

            const confPath = path.join(ws, "conf", "conf.json");
            await waitUntil(() => fs.existsSync(confPath), "等待 conf.json 生成", 10000);
            const conf = JSON.parse(fs.readFileSync(confPath, "utf8"));
            const token = conf.api?.token || conf.accessAuthCode || "";
            if (!token) throw new Error("隔离内核启动后未能读取 api.token");

            // 部署构建产物并写 petals.json，随后经内核 API 启用信任与插件
            const pluginDst = path.join(ws, "data", "plugins", PLUGIN_ID);
            fs.mkdirSync(pluginDst, {recursive: true});
            fs.cpSync(DIST, pluginDst, {recursive: true});

            const petalsPath = path.join(ws, "data", "storage", "petal", "petals.json");
            fs.mkdirSync(path.dirname(petalsPath), {recursive: true});
            fs.writeFileSync(petalsPath, JSON.stringify([
                {
                    name: PLUGIN_ID,
                    displayName: "小驴常用",
                    version: "2026.12.1",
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
            ], null, 2), "utf8");

            // 初始化测试笔记本与预置库文档
            let nbId = "";
            for (let i = 0; i < 20 && !nbId; i++) {
                const nbs = ((await api(token, "/api/notebook/lsNotebooks")).data?.notebooks ?? []).filter((n) => !n.closed);
                if (nbs.length > 0) {
                    nbId = nbs[0].id;
                    break;
                }
                const created = await api(token, "/api/notebook/createNotebook", {name: "常用真机验收空间"});
                nbId = created.data?.notebook?.id ?? "";
                if (!nbId) await sleep(600);
            }
            assert.ok(nbId, "必须成功创建或获取测试笔记本");

            let sampleDocId = "";
            for (let i = 0; i < 20; i++) {
                const w = await api(token, "/api/filetree/createDocWithMd", {
                    notebook: nbId,
                    path: "/真机体验测试文档",
                    markdown: "第一行测试内容\n\n第二行待捕获测试块内容",
                });
                if (w.code === 0 && w.data) {
                    sampleDocId = String(w.data);
                    break;
                }
                await sleep(600);
            }
            assert.ok(sampleDocId, "必须成功创建预置测试文档");

            const petalStorageDir = path.join(ws, "data", "storage", "petal", PLUGIN_ID);
            fs.mkdirSync(petalStorageDir, {recursive: true});
            fs.writeFileSync(
                path.join(petalStorageDir, "config.json"),
                JSON.stringify({
                    configVersion: 1,
                    mode: "doc",
                    notebookIds: [nbId],
                    containerDocIds: [sampleDocId],
                    createdDocIds: [sampleDocId],
                    createdNotebookIds: [],
                    configuredAt: Date.now(),
                }, null, 2),
                "utf8"
            );

            await api(token, "/api/setting/setBazaar", {trust: true});
            for (const frontend of ["desktop", "browser-desktop", "mobile"]) {
                await api(token, "/api/petal/setPetalEnabled", {frontend, packageName: PLUGIN_ID, enabled: true});
            }

            const {chromium} = sandbox.loadPlaywright();
            const pageErrors = [];
            const consoleErrors = [];
            const unhandledRejections = [];

            // ══════════════════════════════════════════════════════════════════
            // Part 1 + 1.5: 原生桌面端真机验收 + 窄模式跨段/跨文档/Tab 离开浮窗
            // ══════════════════════════════════════════════════════════════════
            console.log("\n▶ [Part 1] 原生桌面端真机验收 (Desktop E2E)...");
            const desktopContext = await chromium.launchPersistentContext(run.browserProfileDir, {
                executablePath: sandbox.CHROME_PATH,
                headless: true,
                viewport: {width: 1440, height: 900},
                locale: "zh-CN",
                args: ["--no-first-run", "--no-default-browser-check", "--disable-popup-blocking"],
            });
            registerVerifiedBrowsers();
            const desktopPage = desktopContext.pages()[0] || (await desktopContext.newPage());

            desktopPage.on("pageerror", (err) => {
                pageErrors.push(`[Desktop PageError] ${err.message}\n${err.stack}`);
            });
            desktopPage.on("console", (msg) => {
                if (msg.type() === "error") {
                    const text = msg.text();
                    if (!text.includes("favicon") && !text.includes("bazaar") && !text.includes("net::ERR_CONNECTION_REFUSED")) {
                        consoleErrors.push(`[Desktop ConsoleError] ${text}`);
                    }
                }
            });
            await desktopPage.addInitScript(() => {
                window.__unhandledRejections = [];
                window.addEventListener("unhandledrejection", (ev) => {
                    window.__unhandledRejections.push(String(ev.reason?.stack || ev.reason?.message || ev.reason));
                });
            });

            assertExclusiveKernel();
            await desktopPage.goto(ORIGIN, {waitUntil: "domcontentloaded", timeout: 45000});

            const hasPlugin = () => (window.siyuan?.ws?.app?.plugins ?? []).some((p) => p.name === "xiaolv-common");
            try {
                await desktopPage.waitForFunction(hasPlugin, null, {timeout: 10000});
            } catch {
                await api(token, "/api/setting/setBazaar", {trust: true});
                for (const frontend of ["desktop", "browser-desktop"]) {
                    await api(token, "/api/petal/setPetalEnabled", {frontend, packageName: PLUGIN_ID, enabled: true});
                }
                await desktopPage.reload({waitUntil: "domcontentloaded", timeout: 45000});
                await desktopPage.waitForFunction(hasPlugin, null, {timeout: 30000});
            }
            await sleep(1000);
            console.log("  ✔ 桌面端 Web 前端成功装载，xiaolv-common 插件就绪");

            // 1. 纯 Playwright 真点罗盘 -> 弹出坞 -> 常用磁贴
            assert.strictEqual(await desktopPage.evaluate(() => Boolean(document.querySelector(".xlc-dialog"))), false);
            const compassEntry = desktopPage.locator("#lvLaunchpadDesktopEntry");
            await compassEntry.waitFor({state: "visible", timeout: 20000});
            await compassEntry.click();
            const popover = desktopPage.locator("#lv-desktop-launchpad-popover");
            await popover.waitFor({state: "visible", timeout: 10000});
            const commonTile = popover.locator(".lv-pop-tile[data-id='xiaolv-common'], .lv-pop-tile:has-text('常用')").first();
            await commonTile.waitFor({state: "visible", timeout: 10000});
            await commonTile.click();
            await desktopPage.locator(".xlc-dialog .xlc-search-input").waitFor({state: "visible", timeout: 15000});
            console.log("  ✔ 纯 Playwright 真点罗盘 -> 弹出坞展开 -> 真点常用磁贴 -> 成功唤起常用搜索面板");

            // 2. CaptureDialog 动态加载、新建、保存、回读
            await desktopPage.evaluate(() => {
                window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common").captureCoordinator.newManual();
            });
            await desktopPage.waitForSelector("[data-xlc-control='capture.content']", {timeout: 10000});
            const testTitle = "真机离线新建条目";
            const testContent = "离线动态分包真实回读正文\n\n- 列表项一\n- 列表项二";
            await desktopPage.locator("[data-xlc-control='capture.title']").fill(testTitle);
            await desktopPage.locator("[data-xlc-control='capture.content']").fill(testContent);
            await desktopPage.locator("[data-xlc-control='capture.shortcode']").fill(":liveoffline");
            await desktopPage.locator("[data-xlc-control='capture.tags']").fill("离线,E2E");
            await desktopPage.locator("[data-xlc-control='capture.category']").fill("真机测试");
            await sleep(300);
            await desktopPage.locator("[data-xlc-control='capture.save']").click();
            await desktopPage.waitForFunction(() => !document.querySelector(".xlc-capture"), null, {timeout: 10000});

            let createdEntry = null;
            for (let i = 0; i < 20; i++) {
                await sleep(500);
                createdEntry = await desktopPage.evaluate(async (title) => {
                    const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
                    p.library.invalidateIndex();
                    const idx = await p.library.ensureIndex(0);
                    const entry = idx.entries.find((e) => e.title === title);
                    if (!entry) return null;
                    const item = idx.items.get(entry.id);
                    const kd = await p.library.getItemKramdown(item);
                    return {id: entry.id, title: entry.title, shortcode: entry.shortcode, kramdown: kd.ok ? kd.data : ""};
                }, testTitle);
                if (createdEntry && createdEntry.kramdown.includes("离线动态分包真实回读正文")) break;
            }
            assert.ok(createdEntry, "新建条目必须能在库文档中真实落盘并回读");
            assert.equal(createdEntry.shortcode, ":liveoffline");
            console.log(`  ✔ CaptureDialog 动态加载与落盘回读成功：id=${createdEntry.id}`);

            // 3. DiscoveryDialog & VariableForm 动态加载
            await desktopPage.evaluate((targetDoc) => {
                window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common").showDiscoveryDialog(targetDoc, "document", "/真机体验测试文档");
            }, sampleDocId);
            await desktopPage.waitForSelector(".xlc-discovery", {timeout: 10000});
            await desktopPage.evaluate(() => {
                window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common").discoveryDialog?.close(true);
            });
            await sleep(300);

            const varItemRes = await desktopPage.evaluate(async () => {
                const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
                const res = await p.library.createItem({
                    itemType: "markdown",
                    title: "测试变量条目",
                    markdown: "你好 {{xlc:ask:客户名称}}，欢迎使用小驴常用！",
                    source: {sourceType: "manual"},
                });
                return res.ok ? res.data.item.id : null;
            });
            assert.ok(varItemRes);
            await desktopPage.evaluate(async (itemId) => {
                void window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common").runDockItemAction(itemId, "copy");
            }, varItemRes);
            await desktopPage.waitForSelector(".xlc-varform", {timeout: 10000});
            await desktopPage.keyboard.press("Escape");
            await sleep(300);
            console.log("  ✔ DiscoveryDialog 与 VariableForm 动态加载验证通过");

            // 4. 拼音检索 + 桌面右侧 Dock
            await desktopPage.evaluate(() => {
                const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
                if (!document.querySelector(".xlc-dialog")) p.openSearch();
            });
            const pinyinInput = desktopPage.locator(".xlc-dialog .xlc-search-input");
            await pinyinInput.waitFor({state: "visible", timeout: 10000});
            await pinyinInput.fill("zjlxxjtm");
            await desktopPage.waitForFunction((expected) => Array.from(document.querySelectorAll(".xlc-dialog .xlc-row")).some((r) => (r.textContent || "").includes(expected)), testTitle, {timeout: 10000});
            await pinyinInput.fill("zhenji");
            await desktopPage.waitForFunction((expected) => Array.from(document.querySelectorAll(".xlc-dialog .xlc-row")).some((r) => (r.textContent || "").includes(expected)), testTitle, {timeout: 10000});
            await pinyinInput.fill("");
            await desktopPage.evaluate(() => {
                window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common")?.searchDialog?.destroy();
                document.querySelectorAll(".b3-dialog--open .b3-dialog__scrim").forEach((el) => {
                    el.dispatchEvent(new MouseEvent("click", {bubbles: true}));
                });
            });
            await desktopPage.waitForFunction(() => !document.querySelector(".b3-dialog--open"), null, {timeout: 10000});
            console.log("  ✔ 拼音首字母与全拼检索命中通过");

            const dockBtn = desktopPage.locator("[data-type$='xiaolv-common-dock']").first();
            await dockBtn.waitFor({state: "visible", timeout: 10000});
            await dockBtn.click();
            await desktopPage.waitForSelector(".xlc-dock", {timeout: 10000});
            await desktopPage.waitForFunction((expected) => (document.querySelector(".xlc-dock")?.textContent || "").includes(expected), testTitle, {timeout: 10000});
            console.log("  ✔ 真实桌面 Dock 打开与条目展示通过");

            // ══════════════════════════════════════════════════════════════════
            // Part 1.5: 窄模式非模态穿透 + 零重叠 + 跨段 & 跨文档点选插入 + Tab 离开浮窗
            // ══════════════════════════════════════════════════════════════════
            console.log("\n▶ [Part 1.5] 窄模式真实思源非模态自由点选（跨段 + 跨文档 + Tab 离开浮窗）...");
            const docARes = await api(token, "/api/filetree/createDocWithMd", {
                notebook: nbId,
                path: "/窄模式光标插入测试文档A",
                markdown: "第一段目标位置：ALPHA\n\n第二段目标位置：BETA",
            });
            const docBRes = await api(token, "/api/filetree/createDocWithMd", {
                notebook: nbId,
                path: "/窄模式跨文档目标文档B",
                markdown: "跨文档目标段落：GAMMA",
            });
            const docAId = String(docARes.data || "");
            const docBId = String(docBRes.data || "");
            assert.ok(docAId && docBId, "必须成功创建文档 A 与文档 B");

            await desktopPage.evaluate((id) => {
                window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common").host.openDoc(id);
            }, docAId);
            await desktopPage.waitForFunction(() => Array.from(document.querySelectorAll(".protyle:not(.fn__none) .protyle-wysiwyg")).some((w) => (w.textContent || "").includes("ALPHA") && (w.textContent || "").includes("BETA")), null, {timeout: 15000});
            await sleep(400);

            await desktopPage.evaluate(() => {
                window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common").openSearch();
            });
            await desktopPage.waitForSelector(".xlc-dialog [data-xlc-control='search.mini.toggle']", {timeout: 10000});
            await desktopPage.locator(".xlc-dialog [data-xlc-control='search.mini.toggle']").click();
            await desktopPage.waitForSelector(".b3-dialog.xlc-dialog--mini .b3-dialog__container", {timeout: 10000});
            await sleep(350);

            // 1) 非模态穿透探针
            const passthroughProbe = await desktopPage.evaluate(() => {
                const b3Dialog = document.querySelector(".b3-dialog.xlc-dialog--mini");
                const scrim = b3Dialog?.querySelector(".b3-dialog__scrim") || null;
                const container = b3Dialog?.querySelector(".b3-dialog__container") || null;
                const wysiwyg = Array.from(document.querySelectorAll(".protyle:not(.fn__none) .protyle-wysiwyg"))
                    .find((w) => (w.textContent || "").includes("ALPHA") && (w.textContent || "").includes("BETA")) || null;
                const paragraphs = Array.from(wysiwyg?.querySelectorAll("[data-node-id]") || []);
                const p1 = paragraphs.find((n) => (n.textContent || "").includes("ALPHA"));
                const p2 = paragraphs.find((n) => (n.textContent || "").includes("BETA"));
                const p1Rect = (p1?.querySelector("[contenteditable='true']") || p1)?.getBoundingClientRect() || null;
                const p2Rect = (p2?.querySelector("[contenteditable='true']") || p2)?.getBoundingClientRect() || null;
                const hitP2 = p2Rect ? document.elementFromPoint(p2Rect.left + 40, p2Rect.top + p2Rect.height / 2) : null;
                const b3Style = b3Dialog ? window.getComputedStyle(b3Dialog) : null;
                const scrimStyle = scrim ? window.getComputedStyle(scrim) : null;
                const containerStyle = container ? window.getComputedStyle(container) : null;
                return {
                    hasMiniDialog: Boolean(b3Dialog),
                    dialogPointerEvents: b3Style?.pointerEvents,
                    dialogBackdropFilter: b3Style?.backdropFilter,
                    scrimHidden: !scrim || scrimStyle?.display === "none" || scrimStyle?.pointerEvents === "none",
                    containerPointerEvents: containerStyle?.pointerEvents,
                    p1Center: p1Rect ? {x: p1Rect.left + 40, y: p1Rect.top + p1Rect.height / 2} : null,
                    p2Center: p2Rect ? {x: p2Rect.left + 40, y: p2Rect.top + p2Rect.height / 2} : null,
                    hitP2InsideEditor: Boolean(hitP2 && wysiwyg && wysiwyg.contains(hitP2)),
                };
            });
            assert.equal(passthroughProbe.hasMiniDialog, true);
            assert.equal(passthroughProbe.dialogPointerEvents, "none");
            assert.equal(passthroughProbe.dialogBackdropFilter, "none");
            assert.equal(passthroughProbe.scrimHidden, true);
            assert.equal(passthroughProbe.containerPointerEvents, "auto");
            assert.equal(passthroughProbe.hitP2InsideEditor, true, "左侧编辑器段落 2 必须直接可点命中");

            // 2) 行内操作栏与 #标签 零重叠/零裁切
            const rowLayoutProbe = await desktopPage.evaluate((expectedTitle) => {
                const rows = Array.from(document.querySelectorAll(".xlc-dialog--mini .xlc-row"));
                const targetRow = rows.find((r) => (r.textContent || "").includes(expectedTitle)) || rows[0];
                if (!targetRow) return {found: false};
                const rowRect = targetRow.getBoundingClientRect();
                const titleRect = targetRow.querySelector(".xlc-row-titletext")?.getBoundingClientRect();
                const metaRect = targetRow.querySelector(".xlc-row-meta")?.getBoundingClientRect();
                const actionWrap = targetRow.querySelector(".xlc-row-action-wrap");
                const actionRect = actionWrap?.getBoundingClientRect();
                const tagRects = Array.from(targetRow.querySelectorAll(".xlc-tag-pill")).map((t) => t.getBoundingClientRect());
                const btnRects = Array.from(actionWrap?.querySelectorAll("button") || []).map((b) => b.getBoundingClientRect());
                const collides = (a, b) => Boolean(a && b && !(a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5));
                return {
                    found: true,
                    tagCount: tagRects.length,
                    btnCount: btnRects.length,
                    collidesTitle: collides(titleRect, actionRect),
                    collidesMeta: collides(metaRect, actionRect),
                    collidesAnyTag: tagRects.some((tr) => collides(tr, actionRect)),
                    anyButtonClipped: btnRects.some((br) => br.right > rowRect.right + 0.5 || br.left < rowRect.left - 0.5),
                };
            }, testTitle);
            assert.equal(rowLayoutProbe.found, true);
            assert.ok(rowLayoutProbe.tagCount >= 1);
            assert.ok(rowLayoutProbe.btnCount >= 3);
            assert.equal(rowLayoutProbe.collidesTitle, false);
            assert.equal(rowLayoutProbe.collidesMeta, false);
            assert.equal(rowLayoutProbe.collidesAnyTag, false);
            assert.equal(rowLayoutProbe.anyButtonClipped, false);

            await desktopPage.screenshot({path: path.join(ROOT, "docs", "design", "verify-siyuan-narrow-real-light.png")});

            // 3) 非模态 Tab 键盘可离开浮窗验证
            await desktopPage.evaluate(() => {
                const container = document.querySelector(".b3-dialog.xlc-dialog--mini .b3-dialog__container");
                const focusables = Array.from(container.querySelectorAll('input:not([disabled]):not([type="hidden"]), select:not([disabled]), button:not([disabled]), [tabindex="0"]:not([disabled])'))
                    .filter((el) => el.offsetParent !== null);
                focusables[focusables.length - 1]?.focus();
            });
            await desktopPage.keyboard.press("Tab");
            await sleep(100);
            const tabExitCheck = await desktopPage.evaluate(() => {
                const container = document.querySelector(".b3-dialog.xlc-dialog--mini .b3-dialog__container");
                return {
                    leftFloatingWindow: Boolean(container && !container.contains(document.activeElement)),
                    activeTag: document.activeElement?.tagName,
                };
            });
            assert.equal(tabExitCheck.leftFloatingWindow, true, `非模态尾元素按 Tab 必须离开浮窗: ${JSON.stringify(tabExitCheck)}`);
            console.log("  ✔ 非模态 Tab 键盘焦点离开浮窗验证通过");

            // 4) 开启「应用内固定」并在文档 A 跨段落 (BETA -> ALPHA) 点选插入
            await desktopPage.locator(".xlc-dialog [data-xlc-control='search.pin']").click();
            await sleep(150);

            await desktopPage.mouse.click(passthroughProbe.p2Center.x, passthroughProbe.p2Center.y);
            await sleep(250);
            const miniInput = desktopPage.locator(".xlc-dialog--mini .xlc-search-input");
            await miniInput.fill(testTitle);
            await desktopPage.waitForFunction((expected) => Array.from(document.querySelectorAll(".xlc-dialog--mini .xlc-row")).some((r) => (r.textContent || "").includes(expected)), testTitle, {timeout: 10000});
            await sleep(150);

            await desktopPage.locator(".xlc-dialog--mini .xlc-row [data-xlc-control='item.insert-common']").first().click();
            await desktopPage.waitForFunction(() => {
                const wys = Array.from(document.querySelectorAll(".protyle:not(.fn__none) .protyle-wysiwyg")).find((w) => (w.textContent || "").includes("BETA"));
                const blocks = Array.from(wys?.children || []).map((el) => (el.textContent || "").trim());
                const betaIdx = blocks.findIndex((t) => t.includes("BETA"));
                return betaIdx >= 0 && blocks.slice(betaIdx).join("\n").includes("离线动态分包真实回读正文");
            }, null, {timeout: 10000});

            await desktopPage.mouse.click(passthroughProbe.p1Center.x, passthroughProbe.p1Center.y);
            await sleep(250);
            await desktopPage.locator(".xlc-dialog--mini .xlc-row [data-xlc-control='item.insert-common']").first().click();
            await desktopPage.waitForFunction(() => {
                const wys = Array.from(document.querySelectorAll(".protyle:not(.fn__none) .protyle-wysiwyg")).find((w) => (w.textContent || "").includes("ALPHA"));
                const blocks = Array.from(wys?.children || []).map((el) => (el.textContent || "").trim());
                const alphaIdx = blocks.findIndex((t) => t.includes("ALPHA"));
                const betaIdx = blocks.findIndex((t) => t.includes("BETA"));
                return alphaIdx >= 0 && betaIdx > alphaIdx && blocks.slice(alphaIdx, betaIdx).join("\n").includes("离线动态分包真实回读正文");
            }, null, {timeout: 10000});
            console.log("  ✔ 同文档跨段落 (BETA -> ALPHA) 自由点选插入通过");

            // 5) 跨文档切换：打开文档 B (GAMMA) 并真机点击 GAMMA 后插入（含简码 Tab 直达验证）
            await desktopPage.evaluate((id) => {
                window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common").host.openDoc(id);
            }, docBId);
            await desktopPage.waitForFunction(() => Array.from(document.querySelectorAll(".protyle:not(.fn__none) .protyle-wysiwyg")).some((w) => (w.textContent || "").includes("GAMMA")), null, {timeout: 15000});
            await sleep(400);

            const docBGammaCenter = await desktopPage.evaluate(() => {
                const wys = Array.from(document.querySelectorAll(".protyle:not(.fn__none) .protyle-wysiwyg")).find((w) => (w.textContent || "").includes("GAMMA"));
                const p = Array.from(wys?.querySelectorAll("[data-node-id]") || []).find((n) => (n.textContent || "").includes("GAMMA"));
                const r = (p?.querySelector("[contenteditable='true']") || p)?.getBoundingClientRect();
                return r ? {x: r.left + 40, y: r.top + r.height / 2} : null;
            });
            assert.ok(docBGammaCenter, "必须定位到文档 B 段落 GAMMA 坐标");
            await desktopPage.mouse.click(docBGammaCenter.x, docBGammaCenter.y);
            await sleep(250);

            await desktopPage.locator(".xlc-dialog--mini .xlc-row [data-xlc-control='item.insert-common']").first().click();
            await desktopPage.waitForFunction(() => {
                const wys = Array.from(document.querySelectorAll(".protyle:not(.fn__none) .protyle-wysiwyg")).find((w) => (w.textContent || "").includes("GAMMA"));
                return Boolean(wys && (wys.textContent || "").includes("离线动态分包真实回读正文"));
            }, null, {timeout: 10000});
            console.log("  ✔ 跨文档自由点选插入通过：切换至文档 B 并点击 GAMMA 后精准插入到文档 B！");

            await miniInput.fill(":liveoffline");
            await sleep(300);
            await miniInput.focus();
            await desktopPage.keyboard.press("Tab");
            await desktopPage.waitForFunction(() => {
                const wys = Array.from(document.querySelectorAll(".protyle:not(.fn__none) .protyle-wysiwyg")).find((w) => (w.textContent || "").includes("GAMMA"));
                const matches = ((wys?.textContent || "").match(/离线动态分包真实回读正文/g) || []).length;
                return matches >= 2;
            }, null, {timeout: 10000});
            console.log("  ✔ 非模态下搜索框特有 Tab 简码直达快捷插入保留完好");

            // 暗色主题窄模式真机实拍
            await api(token, "/api/setting/setAppearance", {mode: 1, modeOS: false, darkTheme: "midnight"});
            await desktopPage.waitForFunction(() => document.documentElement.getAttribute("data-theme-mode") === "dark", null, {timeout: 10000}).catch(() => {});
            await sleep(400);
            await miniInput.fill("");
            await sleep(300);
            await desktopPage.screenshot({path: path.join(ROOT, "docs", "design", "verify-siyuan-narrow-real-dark.png")});
            await api(token, "/api/setting/setAppearance", {mode: 0, modeOS: false, lightTheme: "daylight"});
            await desktopPage.waitForFunction(() => document.documentElement.getAttribute("data-theme-mode") === "light", null, {timeout: 10000}).catch(() => {});
            await sleep(300);

            await desktopPage.locator(".xlc-dialog [data-xlc-control='search.mini.toggle']").click();
            await desktopPage.locator(".xlc-dialog [data-xlc-control='search.pin']").click();
            await desktopPage.evaluate(() => {
                window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common")?.searchDialog?.destroy();
            });
            await sleep(250);

            const desktopUnhandled = await desktopPage.evaluate(() => window.__unhandledRejections || []);
            unhandledRejections.push(...desktopUnhandled);
            await desktopContext.close();

            // ══════════════════════════════════════════════════════════════════
            // Part 2: 390×844 原生 /stage/build/mobile/ 移动端真机验收
            // ══════════════════════════════════════════════════════════════════
            console.log("\n▶ [Part 2] 390×844 原生移动端验收 (Mobile E2E)...");
            const mobileContext = await chromium.launchPersistentContext(run.browserProfileDir, {
                executablePath: sandbox.CHROME_PATH,
                headless: true,
                viewport: {width: 390, height: 844},
                userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
                isMobile: true,
                hasTouch: true,
                locale: "zh-CN",
                args: ["--no-first-run", "--no-default-browser-check", "--disable-popup-blocking"],
            });
            registerVerifiedBrowsers();
            const mobilePage = mobileContext.pages()[0] || (await mobileContext.newPage());

            mobilePage.on("pageerror", (err) => {
                pageErrors.push(`[Mobile PageError] ${err.message}\n${err.stack}`);
            });
            mobilePage.on("console", (msg) => {
                if (msg.type() === "error") {
                    const text = msg.text();
                    if (
                        !text.includes("favicon")
                        && !text.includes("bazaar")
                        && !text.includes("net::ERR_CONNECTION_REFUSED")
                        && !text.includes("Need remove unused code")
                    ) {
                        consoleErrors.push(`[Mobile ConsoleError] ${text}`);
                    }
                }
            });
            await mobilePage.addInitScript(() => {
                window.__unhandledRejections = [];
                window.addEventListener("unhandledrejection", (ev) => {
                    window.__unhandledRejections.push(String(ev.reason?.stack || ev.reason?.message || ev.reason));
                });
            });

            assertExclusiveKernel();
            await mobilePage.goto(MOBILE_URL, {waitUntil: "domcontentloaded", timeout: 45000});
            await mobilePage.waitForFunction(() => {
                const p = (window.siyuan?.ws?.app?.plugins || []).find((x) => x.name === "xiaolv-common");
                return Boolean(p && p.sidecarReady && p.config);
            }, null, {timeout: 30000});

            await mobilePage.evaluate(() => {
                window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common").openSearch();
            });
            await mobilePage.waitForSelector(".xlc-dialog, .xlc-sheet", {timeout: 15000});
            const mobileCheck = await mobilePage.evaluate(() => {
                const vw = window.innerWidth;
                const vh = window.innerHeight;
                const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
                const dialog = document.querySelector(".xlc-dialog, .xlc-sheet");
                const r = dialog ? dialog.getBoundingClientRect() : null;
                return {
                    vw,
                    vh,
                    scrollWidth: document.documentElement.scrollWidth,
                    isMob: p.host.isMobile(),
                    hasDialog: Boolean(dialog),
                    dialogWidth: r ? Math.round(r.width) : 0,
                    fitsViewport: r ? r.right <= vw + 1 && r.left >= -1 : false,
                };
            });
            assert.equal(mobileCheck.vw, 390);
            assert.equal(mobileCheck.vh, 844);
            assert.ok(mobileCheck.scrollWidth <= 390);
            assert.ok(mobileCheck.isMob);
            assert.ok(mobileCheck.hasDialog);
            assert.ok(mobileCheck.fitsViewport);
            console.log(`  ✔ 移动端 390×844 抽屉视口契约通过：w=${mobileCheck.dialogWidth}px, scrollWidth=${mobileCheck.scrollWidth}px`);

            const mobileUnhandled = await mobilePage.evaluate(() => window.__unhandledRejections || []);
            unhandledRejections.push(...mobileUnhandled);
            await mobileContext.close();

            // ══════════════════════════════════════════════════════════════════
            // Part 3: 真实 setAppearance 深浅主题双向切换
            // ══════════════════════════════════════════════════════════════════
            console.log("\n▶ [Part 3] 真实 setAppearance 深浅主题双向切换...");
            const themeContext = await chromium.launchPersistentContext(run.browserProfileDir, {
                executablePath: sandbox.CHROME_PATH,
                headless: true,
                viewport: {width: 1280, height: 720},
                locale: "zh-CN",
                args: ["--no-first-run", "--no-default-browser-check", "--disable-popup-blocking"],
            });
            registerVerifiedBrowsers();
            const themePage = themeContext.pages()[0] || (await themeContext.newPage());
            assertExclusiveKernel();
            await themePage.goto(ORIGIN, {waitUntil: "domcontentloaded", timeout: 45000});
            await themePage.waitForFunction(() => Boolean(window.siyuan?.ws?.app?.plugins?.length), null, {timeout: 25000});

            await api(token, "/api/setting/setAppearance", {mode: 1, modeOS: false, darkTheme: "midnight"});
            for (let i = 0; i < 40; i++) {
                const isDark = await themePage.evaluate(() => document.body.classList.contains("body--dark") || document.documentElement.getAttribute("data-theme-mode") === "dark");
                if (isDark) break;
                await sleep(200);
            }
            await sleep(600);
            const darkBg = await themePage.evaluate(() => window.getComputedStyle(document.body).backgroundColor);

            await api(token, "/api/setting/setAppearance", {mode: 0, modeOS: false, lightTheme: "daylight"});
            for (let i = 0; i < 40; i++) {
                const isLight = await themePage.evaluate(() => !document.body.classList.contains("body--dark") && document.documentElement.getAttribute("data-theme-mode") === "light");
                if (isLight) break;
                await sleep(200);
            }
            await sleep(600);
            const lightBg = await themePage.evaluate(() => window.getComputedStyle(document.body).backgroundColor);
            assert.notEqual(darkBg, lightBg, "深浅色主题下宿主背景颜色必须具有真实物理差异");
            console.log(`  ✔ setAppearance 双背景变化对比验证通过：暗色=${darkBg} vs 亮色=${lightBg}`);

            await themeContext.close();

            // ══════════════════════════════════════════════════════════════════
            // Part 4: 三类错误全局审计
            // ══════════════════════════════════════════════════════════════════
            console.log("\n▶ [Part 4] 三类错误全局审计...");
            console.log(`  - 页面未捕获异常 (PageError): ${pageErrors.length}`);
            console.log(`  - 控制台错误日志 (ConsoleError): ${consoleErrors.length}`);
            console.log(`  - 未处理 Promise 拒绝 (UnhandledRejection): ${unhandledRejections.length}`);
            if (pageErrors.length > 0) console.error("PageErrors:", pageErrors);
            if (consoleErrors.length > 0) console.error("ConsoleErrors:", consoleErrors);
            if (unhandledRejections.length > 0) console.error("UnhandledRejections:", unhandledRejections);

            assert.equal(pageErrors.length, 0, "全程页面未捕获异常必须为 0");
            assert.equal(consoleErrors.length, 0, "全程控制台错误必须为 0");
            assert.equal(unhandledRejections.length, 0, "全程未处理 Promise 拒绝必须为 0");
        }
    );

    const hostCheck = sandbox.assertHostUnchanged(hostBefore);
    console.log(`[isolation] 宿主配置收尾 SHA-256: workspace=${hostCheck.after.workspaceJson.slice(0, 12)}, port=${hostCheck.after.portJson.slice(0, 12)}`);
    assert.equal(hostCheck.ok, true, "宿主配置 SHA-256 必须 100% 零变");
    console.log("\n🎉 全程 3 类错误 100% 为 0，全部真机验收指标全绿通过！");
    console.log("══════════════════════════════════════════════════════════════════");
}

main().catch((err) => {
    console.error("❌ E2E 真实验收失败:", err.stack || err.message);
    process.exit(1);
});
