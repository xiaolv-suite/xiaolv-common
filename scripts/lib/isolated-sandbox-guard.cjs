"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const OWNER_MARKER_FILE = ".xiaolv-sandbox-owner.json";

const DEFAULT_FORBIDDEN_PORTS = new Set([
    2727,
    3727,
    6806,
    6807,
    6808,
    14680,
    43919,
    43920,
    43921,
    43928,
    43929,
    43930,
    43939,
    46919,
]);

const DEFAULT_FORBIDDEN_ROOTS = Object.freeze([
    "D:\\SIYUAN",
    "C:\\SIYUAN",
    "D:\\思源插件",
    "C:\\Users\\Admin\\.config\\siyuan",
    "C:\\Users\\Admin\\SiYuan",
]);

function normalizePath(p) {
    return path.resolve(String(p || "")).toLowerCase().replace(/\\/g, "/").replace(/\/+$/, "");
}

function isStrictlyInside(parentDir, childDir) {
    const parentNorm = normalizePath(parentDir);
    const childNorm = normalizePath(childDir);
    if (!parentNorm || !childNorm || parentNorm === childNorm) return false;
    const rel = path.relative(parentNorm, childNorm).replace(/\\/g, "/");
    return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function isPathInsideOrEqual(parentDir, childDir, allowEqual = false) {
    const parentNorm = normalizePath(parentDir);
    const childNorm = normalizePath(childDir);
    if (allowEqual && parentNorm === childNorm) return true;
    return isStrictlyInside(parentDir, childDir);
}

function assertNoReparsePointAncestors(targetPath, fsOps = fs) {
    let cur = path.resolve(String(targetPath || ""));
    while (true) {
        if (fsOps.existsSync(cur)) {
            const st = fsOps.lstatSync(cur);
            if (st.isSymbolicLink()) {
                throw new Error(`[SANDBOX-SECURITY] Ancestor is symlink/reparse point: ${cur}`);
            }
            const real = fsOps.realpathSync(cur);
            if (normalizePath(real) !== normalizePath(cur)) {
                throw new Error(`[SANDBOX-SECURITY] Ancestor resolves through reparse/junction path: ${cur} -> ${real}`);
            }
        }
        const parent = path.dirname(cur);
        if (!parent || parent === cur) break;
        cur = parent;
    }
}

function resolveCanonicalPath(targetPath, fsOps = fs) {
    const resolved = path.resolve(String(targetPath || ""));
    let existing = resolved;
    const trailing = [];
    while (!fsOps.existsSync(existing)) {
        const parent = path.dirname(existing);
        if (!parent || parent === existing) break;
        trailing.unshift(path.basename(existing));
        existing = parent;
    }
    const realBase = fsOps.existsSync(existing) ? fsOps.realpathSync(existing) : existing;
    return trailing.length > 0 ? path.join(realBase, ...trailing) : realBase;
}

function pathExistsIncludingBrokenLink(targetPath, fsOps = fs) {
    if (fsOps.existsSync(targetPath)) return true;
    if (typeof fsOps.lstatSync === "function") {
        try {
            fsOps.lstatSync(targetPath);
            return true;
        } catch {
            return false;
        }
    }
    return false;
}

function assertSafeExistingTree(dirPath, realWorkspace, fsOps = fs) {
    if (typeof fsOps.readdirSync !== "function") return;
    let entries;
    try {
        entries = fsOps.readdirSync(dirPath);
    } catch (err) {
        if (err && err.code === "ENOENT") return;
        throw err;
    }
    for (const entry of entries) {
        const name = typeof entry === "string" ? entry : entry?.name;
        if (!name) continue;
        const child = path.join(dirPath, name);
        const st = fsOps.lstatSync(child);
        if (st.isSymbolicLink()) {
            throw new Error(`[SANDBOX-SECURITY] Existing tree contains symlink/reparse point: ${child}`);
        }
        const realChild = fsOps.realpathSync(child);
        if (normalizePath(realChild) !== normalizePath(child) || !isStrictlyInside(realWorkspace, realChild)) {
            throw new Error(`[SANDBOX-SECURITY] Existing tree realpath escapes or redirects (${child} -> ${realChild})`);
        }
        if (st.isDirectory()) {
            assertSafeExistingTree(child, realWorkspace, fsOps);
        }
    }
}

function assertSafeManagedTargetPath(
    targetPath,
    canonicalWorkspace,
    {
        fsOps = fs,
        checkExistingTree = true,
    } = {},
) {
    if (!canonicalWorkspace || typeof canonicalWorkspace !== "string" || !canonicalWorkspace.trim() || canonicalWorkspace.includes("\0")) {
        throw new Error("[SANDBOX-SECURITY] Invalid canonical sandbox workspace path");
    }
    if (!targetPath || typeof targetPath !== "string" || !targetPath.trim() || targetPath.includes("\0")) {
        throw new Error("[SANDBOX-SECURITY] Invalid managed target path");
    }

    const resolvedWs = path.resolve(canonicalWorkspace);
    if (!pathExistsIncludingBrokenLink(resolvedWs, fsOps)) {
        throw new Error(`[SANDBOX-SECURITY] Managed workspace does not exist: ${resolvedWs}`);
    }
    const wsStat = fsOps.lstatSync(resolvedWs);
    if (wsStat.isSymbolicLink() || !wsStat.isDirectory()) {
        throw new Error(`[SANDBOX-SECURITY] Managed workspace is symlink/reparse or not a directory: ${resolvedWs}`);
    }
    const realWs = fsOps.realpathSync(resolvedWs);
    if (normalizePath(realWs) !== normalizePath(resolvedWs)) {
        throw new Error(`[SANDBOX-SECURITY] Managed workspace is not canonical (${realWs} !== ${resolvedWs})`);
    }

    const resolvedTarget = path.resolve(targetPath);
    if (!isStrictlyInside(realWs, resolvedTarget)) {
        throw new Error(`[SANDBOX-SECURITY] Target path escapes or equals managed workspace (${realWs}): ${resolvedTarget}`);
    }

    const rel = path.relative(realWs, resolvedTarget);
    const segments = rel.split(/[\\/]+/).filter(Boolean);
    if (segments.length === 0) {
        throw new Error(`[SANDBOX-SECURITY] Target path cannot be managed workspace root: ${resolvedTarget}`);
    }

    let cur = realWs;
    for (const seg of segments) {
        if (seg === "." || seg === "..") {
            throw new Error(`[SANDBOX-SECURITY] Illegal path segment in managed target: ${targetPath}`);
        }
        cur = path.join(cur, seg);
        if (pathExistsIncludingBrokenLink(cur, fsOps)) {
            const st = fsOps.lstatSync(cur);
            if (st.isSymbolicLink()) {
                throw new Error(`[SANDBOX-SECURITY] Managed target path contains symlink/reparse point: ${cur}`);
            }
            const realCur = fsOps.realpathSync(cur);
            if (normalizePath(realCur) !== normalizePath(cur) || !isStrictlyInside(realWs, realCur)) {
                throw new Error(`[SANDBOX-SECURITY] Managed target segment realpath escapes or redirects (${cur} -> ${realCur})`);
            }
        }
    }

    if (checkExistingTree && pathExistsIncludingBrokenLink(resolvedTarget, fsOps)) {
        const targetStat = fsOps.lstatSync(resolvedTarget);
        if (targetStat.isDirectory()) {
            assertSafeExistingTree(resolvedTarget, realWs, fsOps);
        }
    }

    return resolvedTarget;
}

function assertManagedSandboxWorkspace(
    targetPath,
    {
        managedRoots = [],
        allowExactManagedRoot = false,
        extraForbiddenRoots = [],
        fsOps = fs,
    } = {},
) {
    if (!targetPath || typeof targetPath !== "string" || targetPath.includes("\0") || !targetPath.trim()) {
        throw new Error("[SANDBOX-SECURITY] Empty or invalid sandbox workspace path");
    }
    const resolved = path.resolve(targetPath);
    const norm = normalizePath(resolved);
    const parsedRoot = path.parse(resolved);
    if (norm === normalizePath(parsedRoot.root)) {
        throw new Error(`[SANDBOX-SECURITY] Refusing drive root: ${resolved}`);
    }
    if (norm === normalizePath(os.homedir())) {
        throw new Error(`[SANDBOX-SECURITY] Refusing user homedir: ${resolved}`);
    }
    if (norm === normalizePath(os.tmpdir())) {
        throw new Error(`[SANDBOX-SECURITY] Refusing bare os.tmpdir() root: ${resolved}`);
    }

    const forbidden = [...DEFAULT_FORBIDDEN_ROOTS, ...extraForbiddenRoots];
    for (const forb of forbidden) {
        if (!forb) continue;
        if (isPathInsideOrEqual(forb, resolved, true)) {
            throw new Error(`[SANDBOX-SECURITY] Workspace inside forbidden root (${forb}): ${resolved}`);
        }
    }

    assertNoReparsePointAncestors(resolved, fsOps);
    const canonical = resolveCanonicalPath(resolved, fsOps);
    const canonicalNorm = normalizePath(canonical);

    for (const forb of forbidden) {
        if (!forb) continue;
        const canonForb = fsOps.existsSync(forb) ? resolveCanonicalPath(forb, fsOps) : path.resolve(forb);
        if (isPathInsideOrEqual(canonForb, canonical, true)) {
            throw new Error(`[SANDBOX-SECURITY] Canonical workspace inside forbidden root (${forb}): ${canonical}`);
        }
    }

    if (!Array.isArray(managedRoots) || managedRoots.length === 0) {
        throw new Error("[SANDBOX-SECURITY] No managedRoots configured (fail-closed)");
    }

    let contained = false;
    for (const root of managedRoots) {
        if (!root) continue;
        assertNoReparsePointAncestors(root, fsOps);
        const canonicalRoot = resolveCanonicalPath(root, fsOps);
        if (isPathInsideOrEqual(canonicalRoot, canonical, allowExactManagedRoot)) {
            contained = true;
            break;
        }
        if (allowExactManagedRoot && canonicalNorm === normalizePath(canonicalRoot)) {
            contained = true;
            break;
        }
    }
    if (!contained) {
        throw new Error(`[SANDBOX-SECURITY] Workspace outside managed sandbox roots: ${canonical}`);
    }

    return { resolved, canonical };
}

function assertLoopbackHttpOrigin(origin, forbiddenPorts = DEFAULT_FORBIDDEN_PORTS) {
    let parsed;
    try {
        parsed = new URL(String(origin || ""));
    } catch {
        throw new Error(`[SANDBOX-SECURITY] Invalid origin URL: ${origin}`);
    }
    if (parsed.protocol !== "http:") {
        throw new Error(`[SANDBOX-SECURITY] Origin must use http:// loopback: ${origin}`);
    }
    if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
        throw new Error(`[SANDBOX-SECURITY] Non-loopback origin rejected: ${origin}`);
    }
    const port = Number(parsed.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error(`[SANDBOX-PORT] Origin missing explicit valid port: ${origin}`);
    }
    if (forbiddenPorts && forbiddenPorts.has(port)) {
        throw new Error(`[SANDBOX-PORT] Forbidden port in origin: ${port}`);
    }
    return { origin: `http://${parsed.hostname}:${port}`, port };
}

function tokenizeCommandLine(cmdLine) {
    const raw = String(cmdLine || "").trim();
    const tokens = [];
    let current = "";
    let quote = null;
    for (let i = 0; i < raw.length; i += 1) {
        const ch = raw[i];
        if (quote) {
            if (ch === quote) quote = null;
            else current += ch;
            continue;
        }
        if (ch === "\"" || ch === "'") {
            quote = ch;
            continue;
        }
        if (/\s/.test(ch)) {
            if (current.length > 0) {
                tokens.push(current);
                current = "";
            }
            continue;
        }
        current += ch;
    }
    if (current.length > 0) tokens.push(current);
    return tokens;
}

function parseKernelCommandLineArgs(cmdLine) {
    const tokens = tokenizeCommandLine(cmdLine);
    const executable = tokens[0] || "";
    const workspaces = [];
    const ports = [];
    for (let i = 1; i < tokens.length; i += 1) {
        const tok = tokens[i];
        const lower = tok.toLowerCase();
        if (lower === "--workspace" || lower === "-w") {
            if (i + 1 < tokens.length) {
                workspaces.push(tokens[i + 1]);
                i += 1;
            }
        } else if (lower.startsWith("--workspace=")) {
            workspaces.push(tok.slice("--workspace=".length));
        } else if (lower.startsWith("-w=")) {
            workspaces.push(tok.slice("-w=".length));
        } else if (tok.startsWith("-w") && !tok.startsWith("--") && tok.length > 2) {
            workspaces.push(tok.slice(2));
        } else if (lower === "--port") {
            if (i + 1 < tokens.length) {
                ports.push(tokens[i + 1]);
                i += 1;
            }
        } else if (lower.startsWith("--port=")) {
            ports.push(tok.slice("--port=".length));
        }
    }
    return { executable, workspaces, ports, tokens };
}

function isSiYuanKernelExecutablePath(actualExePath, expectedKernelPath = "", fsOps = fs) {
    if (!actualExePath || typeof actualExePath !== "string") return false;
    const base = path.basename(actualExePath.trim()).toLowerCase();
    if (base !== "siyuan-kernel.exe") return false;
    if (!expectedKernelPath) return true;
    const actualNorm = normalizePath(fsOps.existsSync(actualExePath) ? resolveCanonicalPath(actualExePath, fsOps) : actualExePath);
    const expectedNorm = normalizePath(fsOps.existsSync(expectedKernelPath) ? resolveCanonicalPath(expectedKernelPath, fsOps) : expectedKernelPath);
    return actualNorm === expectedNorm;
}

function resolvePowerShellExe(fsOps = fs) {
    const candidates = [
        "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
        "C:\\Windows\\System32\\powershell.exe",
    ];
    for (const c of candidates) {
        if (fsOps.existsSync(c)) return c;
    }
    return "pwsh";
}

function getListeningPids(
    port,
    {
        platform = process.platform,
        portProbeFn = null,
    } = {},
) {
    const numPort = Number(port);
    if (!Number.isInteger(numPort) || numPort < 1 || numPort > 65535) {
        throw new Error(`[SANDBOX-PORT] Invalid port: ${port}`);
    }
    if (platform !== "win32") {
        throw new Error(`[SANDBOX-UNSUPPORTED-PLATFORM] Port ownership probe unsupported on platform: ${platform}`);
    }
    let output = "";
    try {
        if (typeof portProbeFn === "function") {
            output = portProbeFn(numPort);
        } else {
            output = execFileSync("netstat", ["-ano", "-p", "tcp"], {
                encoding: "utf8",
                windowsHide: true,
                stdio: ["ignore", "pipe", "pipe"],
            });
        }
    } catch (err) {
        throw new Error(`[SANDBOX-PORT-PROBE-FAILED] netstat failed on port ${numPort}: ${err.message}`);
    }
    if (typeof output !== "string" || !output.trim()) {
        throw new Error(`[SANDBOX-PORT-PROBE-FAILED] Empty netstat output for port ${numPort}`);
    }
    const pids = new Set();
    const portPattern = new RegExp(`(?:127\\.0\\.0\\.1|0\\.0\\.0\\.0|\\[::\\]|\\[::1\\]|\\*):${numPort}\\b`);
    for (const line of output.split(/\r?\n/)) {
        if (!portPattern.test(line) || !/\bLISTEN(?:ING)?\b/i.test(line)) continue;
        const m = line.trim().match(/(\d+)\s*$/);
        if (m && m[1]) {
            const pid = Number(m[1]);
            if (pid > 0) pids.add(pid);
        }
    }
    return pids;
}

function inspectProcessIdentity(
    pid,
    {
        platform = process.platform,
        processInspectorFn = null,
        fsOps = fs,
    } = {},
) {
    const numPid = Number(pid);
    if (!Number.isSafeInteger(numPid) || numPid <= 4) return null;
    if (platform !== "win32") {
        throw new Error(`[SANDBOX-UNSUPPORTED-PLATFORM] Process identity probe unsupported on platform: ${platform}`);
    }
    if (typeof processInspectorFn === "function") {
        return processInspectorFn(numPid);
    }
    const ps = resolvePowerShellExe(fsOps);
    const cmd = `$p = Get-CimInstance Win32_Process -Filter "ProcessId = ${numPid}" -ErrorAction Stop; if ($null -eq $p) { "NULL" } else { [pscustomobject]@{ pid = [int]$p.ProcessId; name = [string]$p.Name; executablePath = [string]$p.ExecutablePath; creationTimeMs = ([datetimeoffset]$p.CreationDate).ToUnixTimeMilliseconds(); processCreationDate = ([datetimeoffset]$p.CreationDate).ToString("o"); commandLine = [string]$p.CommandLine } | ConvertTo-Json -Compress }`;
    let out = "";
    try {
        out = execFileSync(ps, ["-NoProfile", "-Command", cmd], {
            encoding: "utf8",
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"],
        }).trim();
    } catch (err) {
        throw new Error(`[SANDBOX-PROC-INSPECT-FAILED] Cannot verify PID ${numPid} identity: ${err.message}`);
    }
    if (!out || out === "NULL") return null;
    return JSON.parse(out);
}

function writeOwnerMarker(
    workspace,
    payload,
    {
        managedRoots = [],
        allowExactManagedRoot = false,
        extraForbiddenRoots = [],
        fsOps = fs,
    } = {},
) {
    const { canonical } = assertManagedSandboxWorkspace(workspace, {
        managedRoots,
        allowExactManagedRoot,
        extraForbiddenRoots,
        fsOps,
    });
    const markerPath = assertSafeManagedTargetPath(
        path.join(canonical, OWNER_MARKER_FILE),
        canonical,
        { fsOps, checkExistingTree: false },
    );
    const record = {
        ...payload,
        workspace: canonical,
    };
    fsOps.writeFileSync(markerPath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
    return { markerPath, record };
}

function verifyOwnerMarker(
    workspace,
    {
        expectedOwner,
        managedRoots = [],
        allowExactManagedRoot = false,
        extraForbiddenRoots = [],
        fsOps = fs,
    } = {},
) {
    const { canonical } = assertManagedSandboxWorkspace(workspace, {
        managedRoots,
        allowExactManagedRoot,
        extraForbiddenRoots,
        fsOps,
    });
    const rawMarkerPath = path.join(canonical, OWNER_MARKER_FILE);
    if (!pathExistsIncludingBrokenLink(rawMarkerPath, fsOps)) {
        throw new Error(`[SANDBOX-MARKER] Missing owner marker file: ${rawMarkerPath}`);
    }
    const markerPath = assertSafeManagedTargetPath(rawMarkerPath, canonical, {
        fsOps,
        checkExistingTree: false,
    });
    if (fsOps.lstatSync(markerPath).isSymbolicLink()) {
        throw new Error(`[SANDBOX-MARKER] Owner marker is a symlink: ${markerPath}`);
    }
    const marker = JSON.parse(fsOps.readFileSync(markerPath, "utf8"));
    if (!marker || marker.owner !== expectedOwner) {
        throw new Error(`[SANDBOX-MARKER] Owner mismatch: expected=${expectedOwner}, actual=${marker?.owner}`);
    }
    if (normalizePath(marker.workspace) !== normalizePath(canonical)) {
        throw new Error(`[SANDBOX-MARKER] Workspace mismatch in marker: expected=${canonical}, actual=${marker.workspace}`);
    }
    return { canonical, marker };
}

function safeRemoveManagedWorkspace(
    workspace,
    {
        expectedOwner,
        managedRoots = [],
        allowExactManagedRoot = false,
        extraForbiddenRoots = [],
        fsOps = fs,
    } = {},
) {
    if (!workspace || !fsOps.existsSync(workspace)) return false;
    const { canonical } = verifyOwnerMarker(workspace, {
        expectedOwner,
        managedRoots,
        allowExactManagedRoot,
        extraForbiddenRoots,
        fsOps,
    });
    const st = fsOps.lstatSync(canonical);
    if (st.isSymbolicLink()) {
        throw new Error(`[SANDBOX-SECURITY] Refusing to remove symlink workspace: ${canonical}`);
    }
    assertSafeExistingTree(canonical, canonical, fsOps);
    fsOps.rmSync(canonical, { recursive: true, force: true });
    return true;
}

function parseCreationMs(value, isoFallback) {
    if (Number.isFinite(Number(value)) && Number(value) > 0) return Number(value);
    if (typeof isoFallback === "string" && isoFallback.trim()) {
        const parsed = Date.parse(isoFallback);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return NaN;
}

function verifyOwnedKernelProcess({
    pid,
    expectedPort,
    expectedWorkspace,
    expectedKernelPath = "",
    expectedCreatedAtMs = null,
    expectedProcessCreationDate = "",
    managedRoots = [],
    allowExactManagedRoot = false,
    extraForbiddenRoots = [],
    platform = process.platform,
    portProbeFn = null,
    processInspectorFn = null,
    fsOps = fs,
} = {}) {
    if (platform !== "win32") {
        return { owned: false, reason: `unsupported_platform:${platform}` };
    }
    const numPid = Number(pid);
    if (!Number.isSafeInteger(numPid) || numPid <= 4 || numPid === process.pid || numPid === process.ppid) {
        return { owned: false, reason: `invalid_pid:${pid}` };
    }
    const portNum = Number(expectedPort);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        return { owned: false, reason: `invalid_port:${expectedPort}` };
    }

    let canonicalWorkspace;
    try {
        ({ canonical: canonicalWorkspace } = assertManagedSandboxWorkspace(expectedWorkspace, {
            managedRoots,
            allowExactManagedRoot,
            extraForbiddenRoots,
            fsOps,
        }));
    } catch (err) {
        return { owned: false, reason: `workspace_fence_failed:${err.message}` };
    }

    let listeningPids;
    try {
        listeningPids = getListeningPids(portNum, { platform, portProbeFn });
    } catch (err) {
        return { owned: false, reason: `port_probe_failed:${err.message}` };
    }
    if (listeningPids.size === 0) {
        return { owned: false, reason: "port_not_listening" };
    }
    if (listeningPids.size !== 1 || !listeningPids.has(numPid)) {
        return {
            owned: false,
            reason: `port_listener_mismatch:expected=${numPid},actual=[${[...listeningPids].join(",")}]`,
        };
    }

    let proc;
    try {
        proc = inspectProcessIdentity(numPid, { platform, processInspectorFn, fsOps });
    } catch (err) {
        return { owned: false, reason: `process_inspect_failed:${err.message}` };
    }
    if (!proc) {
        return { owned: false, reason: "process_not_running" };
    }

    const procName = String(proc.name || "").toLowerCase();
    if (procName !== "siyuan-kernel.exe" || !isSiYuanKernelExecutablePath(proc.executablePath, expectedKernelPath, fsOps)) {
        return { owned: false, reason: `executable_mismatch:${proc.executablePath || proc.name || "missing"}` };
    }

    const expectedCreationMs = parseCreationMs(expectedCreatedAtMs, expectedProcessCreationDate);
    const actualCreationMs = parseCreationMs(proc.creationTimeMs, proc.processCreationDate);
    if (!Number.isFinite(expectedCreationMs) || !Number.isFinite(actualCreationMs)) {
        return { owned: false, reason: "missing_creation_timestamp" };
    }
    if (Math.abs(actualCreationMs - expectedCreationMs) > 2000) {
        return {
            owned: false,
            reason: `creation_time_mismatch_pid_reused:expected=${expectedCreationMs},actual=${actualCreationMs}`,
        };
    }

    const parsed = parseKernelCommandLineArgs(proc.commandLine);
    if (parsed.ports.length !== 1 || parsed.ports[0] !== String(portNum)) {
        return { owned: false, reason: `cmdline_port_mismatch:${JSON.stringify(parsed.ports)}` };
    }
    if (parsed.workspaces.length !== 1) {
        return { owned: false, reason: `cmdline_workspace_missing_or_duplicated:${JSON.stringify(parsed.workspaces)}` };
    }
    const actualWsNorm = normalizePath(resolveCanonicalPath(parsed.workspaces[0], fsOps));
    if (actualWsNorm !== normalizePath(canonicalWorkspace)) {
        return { owned: false, reason: `cmdline_workspace_mismatch:expected=${canonicalWorkspace},actual=${parsed.workspaces[0]}` };
    }

    return {
        owned: true,
        reason: "verified_kernel_ownership",
        proc,
        canonicalWorkspace,
    };
}

async function stopVerifiedKernel({
    pid,
    port,
    workspace,
    expectedOwner,
    kernelPath = "",
    createdAtMs = null,
    processCreationDate = "",
    token = "",
    managedRoots = [],
    allowExactManagedRoot = false,
    sendHttpExit = true,
    platform = process.platform,
    portProbeFn = null,
    processInspectorFn = null,
    fetchImpl = globalThis.fetch,
    killFn = null,
    fsOps = fs,
} = {}) {
    if (expectedOwner) {
        try {
            verifyOwnerMarker(workspace, {
                expectedOwner,
                managedRoots,
                allowExactManagedRoot,
                fsOps,
            });
        } catch (err) {
            return { stopped: false, refused: true, httpExitSent: false, killCalled: false, reason: err.message };
        }
    }

    const check = verifyOwnedKernelProcess({
        pid,
        expectedPort: port,
        expectedWorkspace: workspace,
        expectedKernelPath: kernelPath,
        expectedCreatedAtMs: createdAtMs,
        expectedProcessCreationDate: processCreationDate,
        managedRoots,
        allowExactManagedRoot,
        platform,
        portProbeFn,
        processInspectorFn,
        fsOps,
    });
    if (!check.owned) {
        return { stopped: false, refused: true, httpExitSent: false, killCalled: false, reason: check.reason };
    }

    let httpExitSent = false;
    if (sendHttpExit && typeof fetchImpl === "function") {
        try {
            await fetchImpl(`http://127.0.0.1:${Number(port)}/api/system/exit`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    ...(token ? { Authorization: `Token ${token}` } : {}),
                },
                body: JSON.stringify({ force: true }),
                signal: AbortSignal.timeout(2000),
            });
            httpExitSent = true;
        } catch {}
    }

    // Re-verify full ownership immediately before kill (prevents TOCTOU PID reuse)
    let killCalled = false;
    const recheck = verifyOwnedKernelProcess({
        pid,
        expectedPort: port,
        expectedWorkspace: workspace,
        expectedKernelPath: kernelPath,
        expectedCreatedAtMs: createdAtMs,
        expectedProcessCreationDate: processCreationDate,
        managedRoots,
        allowExactManagedRoot,
        platform,
        portProbeFn,
        processInspectorFn,
        fsOps,
    });
    if (recheck.owned) {
        if (typeof killFn === "function") {
            killFn(Number(pid));
            killCalled = true;
        } else {
            spawnSync("taskkill", ["/PID", String(Number(pid)), "/T", "/F"], { stdio: "ignore", windowsHide: true });
            killCalled = true;
        }
    }

    return {
        stopped: httpExitSent || killCalled,
        refused: false,
        httpExitSent,
        killCalled,
        reason: "verified_stop",
    };
}

function resolveVerifiedSiYuanKernel(extraCandidates = []) {
    const candidates = [
        process.env.SIYUAN_KERNEL || "",
        ...extraCandidates,
        "D:\\RJ\\SiYuan\\resources\\kernel\\SiYuan-Kernel.exe",
        "D:\\biji\\SiYuan\\resources\\kernel\\SiYuan-Kernel.exe",
        path.join(process.env.ProgramFiles || "C:\\Program Files", "SiYuan", "resources", "kernel", "SiYuan-Kernel.exe"),
        path.join(os.homedir(), "AppData", "Local", "Programs", "SiYuan", "resources", "kernel", "SiYuan-Kernel.exe"),
    ].filter(Boolean);
    const kernel = candidates.find((c) => fs.existsSync(c) && isSiYuanKernelExecutablePath(c));
    if (!kernel) {
        throw new Error("未找到真实的 SiYuan-Kernel.exe，请设置 SIYUAN_KERNEL");
    }
    const canonicalKernel = resolveCanonicalPath(kernel);
    const appDir = path.resolve(path.dirname(canonicalKernel), "..");
    return { kernel: canonicalKernel, appDir };
}

module.exports = {
    OWNER_MARKER_FILE,
    DEFAULT_FORBIDDEN_PORTS,
    DEFAULT_FORBIDDEN_ROOTS,
    normalizePath,
    isStrictlyInside,
    isPathInsideOrEqual,
    assertNoReparsePointAncestors,
    resolveCanonicalPath,
    assertSafeExistingTree,
    assertSafeManagedTargetPath,
    assertManagedSandboxWorkspace,
    assertLoopbackHttpOrigin,
    tokenizeCommandLine,
    parseKernelCommandLineArgs,
    isSiYuanKernelExecutablePath,
    getListeningPids,
    inspectProcessIdentity,
    writeOwnerMarker,
    verifyOwnerMarker,
    safeRemoveManagedWorkspace,
    verifyOwnedKernelProcess,
    stopVerifiedKernel,
    resolveVerifiedSiYuanKernel,
};
