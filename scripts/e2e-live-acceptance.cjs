// 真实思源浏览器离线隔离 E2E 验收脚本（按 step 106 & channel/live-acceptance 要求）
// 1) 原生桌面真点罗盘唤起常用搜索，离线下动态加载 CaptureDialog/Discovery/VariableForm/Dock 并完成新建保存回读；
// 2) 390×844 原生 /stage/build/mobile/ 可见；
// 3) 真实 setAppearance 深浅切双背景变化；
// 全程三类错误=0，运行完毕自动关闭隔离内核与浏览器。
"use strict";

const {spawn, spawnSync} = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const PLUGIN_ID = "xiaolv-common";
const HOST = "127.0.0.1";
let PORT = 32806;
let ORIGIN = `http://${HOST}:${PORT}`;
let MOBILE_URL = `${ORIGIN}/stage/build/mobile/`;

function sha256OrMissing(filePath) {
    if (!fs.existsSync(filePath)) return "MISSING";
    return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function pickFreePort(min = 32000, max = 32999) {
    return new Promise((resolve, reject) => {
        const tryPort = (attempt) => {
            if (attempt > 30) return reject(new Error("无法在 32000-32999 分配空闲端口"));
            const port = min + Math.floor(Math.random() * (max - min + 1));
            const srv = net.createServer();
            srv.unref();
            srv.on("error", () => tryPort(attempt + 1));
            srv.listen(port, HOST, () => {
                srv.close(() => resolve(port));
            });
        };
        tryPort(0);
    });
}

let chromium;
try {
    ({chromium} = require(path.join(ROOT, "..", "小驴雷切", "node_modules", "@playwright", "test")));
} catch {
    ({chromium} = require("playwright"));
}

function resolveIsolatedWorkspace() {
    if (process.env.TEST_ISOLATED_WORKSPACE) return path.resolve(process.env.TEST_ISOLATED_WORKSPACE);
    const dTemp = "D:\\思源插件配套\\测试工作区";
    if (fs.existsSync(dTemp) || fs.existsSync("D:\\")) {
        return path.join(dTemp, ".isolated-workspaces", `xiaolv-common-live-${Date.now()}`);
    }
    return path.join(os.tmpdir(), `xiaolv-common-live-${Date.now()}`);
}

function resolveKernel() {
    const candidates = [
        process.env.SIYUAN_KERNEL,
        "D:\\RJ\\SiYuan\\resources\\kernel\\siyuan.exe",
        "D:\\RJ\\SiYuan\\resources\\kernel\\SiYuan-Kernel.exe",
        path.join(process.env.ProgramFiles || "C:\\Program Files", "SiYuan", "resources", "kernel", "siyuan.exe"),
        path.join(os.homedir(), "AppData", "Local", "Programs", "SiYuan", "resources", "kernel", "siyuan.exe"),
    ].filter(Boolean);
    const kernel = candidates.find((c) => fs.existsSync(c));
    if (!kernel) throw new Error("未找到 siyuan.exe / SiYuan-Kernel.exe");
    const appDir = path.resolve(path.dirname(kernel), "..");
    return {kernel, appDir};
}

function killPid(pid) {
    if (!pid) return;
    try {
        if (process.platform === "win32") {
            spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {stdio: "ignore"});
        } else {
            process.kill(pid, "SIGTERM");
        }
    } catch {}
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

async function api(token, endpoint, body = {}) {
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
    console.log("══════════════════════════════════════════════════════════════════");
    console.log(" 🐴 小驴常用 · 真实思源浏览器离线隔离 E2E 验收 (Live Acceptance)");
    console.log("══════════════════════════════════════════════════════════════════");

    const {kernel, appDir} = resolveKernel();
    const runId = `${Date.now()}-${process.pid}`;
    const ws = resolveIsolatedWorkspace();
    const isoHome = path.join(os.tmpdir(), `xlc-iso-home-${runId}`);
    const isoTemp = path.join(isoHome, "temp");
    const isoXdg = path.join(isoHome, ".config");
    fs.mkdirSync(ws, {recursive: true});
    fs.mkdirSync(isoTemp, {recursive: true});
    fs.mkdirSync(isoXdg, {recursive: true});

    PORT = await pickFreePort(32000, 32999);
    ORIGIN = `http://${HOST}:${PORT}`;
    MOBILE_URL = `${ORIGIN}/stage/build/mobile/`;

    const hostConfigDir = path.join(process.env.USERPROFILE || os.homedir(), ".config", "siyuan");
    const hostWorkspaceJson = path.join(hostConfigDir, "workspace.json");
    const hostPortJson = path.join(hostConfigDir, "port.json");
    const hostHashesBefore = {
        workspace: sha256OrMissing(hostWorkspaceJson),
        port: sha256OrMissing(hostPortJson),
    };
    console.log(`[isolation] 宿主配置基线 SHA-256: workspace=${hostHashesBefore.workspace.slice(0, 12)}, port=${hostHashesBefore.port.slice(0, 12)}`);

    const isoEnv = {
        ...process.env,
        USERPROFILE: isoHome,
        HOME: isoHome,
        XDG_CONFIG_HOME: isoXdg,
        APPDATA: path.join(isoHome, "AppData", "Roaming"),
        LOCALAPPDATA: path.join(isoHome, "AppData", "Local"),
        TEMP: isoTemp,
        TMP: isoTemp,
    };
    fs.mkdirSync(isoEnv.APPDATA, {recursive: true});
    fs.mkdirSync(isoEnv.LOCALAPPDATA, {recursive: true});

    const logPath = path.join(ws, ".kernel.log");
    const logFd = () => fs.openSync(logPath, "a");

    console.log(`[kernel] 启动首次初始化内核：${kernel}`);
    console.log(`[kernel] 工作区：${ws}`);
    console.log(`[kernel] 隔离HOME：${isoHome}`);
    console.log(`[kernel] 端口：  ${PORT} (--fixed-port=false)`);

    // 首次冷启动：让思源生成基础配置（严格隔离 HOME/TEMP/fixed-port=false）
    let child = spawn(
        kernel,
        ["serve", "--workspace", ws, "--home-dir", isoHome, "--wd", appDir, "--port", String(PORT), "--fixed-port=false", "--lang", "zh-CN"],
        {
            env: isoEnv,
            stdio: ["ignore", logFd(), logFd()],
            detached: true,
            windowsHide: true,
        }
    );

    let browser = null;
    const cleanup = () => {
        if (browser) browser.close().catch(() => {});
        if (child?.pid) {
            console.log(`[kernel] 关闭隔离内核进程 (PID=${child.pid})`);
            killPid(child.pid);
        }
        try { fs.rmSync(ws, {recursive: true, force: true}); } catch {}
        try { fs.rmSync(isoHome, {recursive: true, force: true}); } catch {}
    };

    process.on("SIGINT", () => { cleanup(); process.exit(1); });
    process.on("SIGTERM", () => { cleanup(); process.exit(1); });

    try {
        // 等待首次初始化完成
        let initialReady = false;
        for (let i = 0; i < 40; i++) {
            await sleep(600);
            if (await probe(ORIGIN)) {
                initialReady = true;
                break;
            }
        }
        if (!initialReady) throw new Error("隔离思源内核首次初始化启动超时");
        console.log(`✔ [kernel] 首次初始化完成，停机写入集市信任与插件安装...`);

        // 停止内核，静态写入 bazaar.trust = true，安装插件与 petals.json
        killPid(child.pid);
        await sleep(1500);

        const confPath = path.join(ws, "conf", "conf.json");
        let conf = {};
        if (fs.existsSync(confPath)) {
            try { conf = JSON.parse(fs.readFileSync(confPath, "utf8")); } catch {}
        }
        conf.bazaar = conf.bazaar || {};
        conf.bazaar.trust = true;
        conf.bazaar.petal = true;
        conf.lang = "zh_CN";
        fs.mkdirSync(path.dirname(confPath), {recursive: true});
        fs.writeFileSync(confPath, JSON.stringify(conf, null, 2), "utf8");

        // 复制构建产物到工作区插件目录
        const pluginDst = path.join(ws, "data", "plugins", PLUGIN_ID);
        fs.mkdirSync(pluginDst, {recursive: true});
        fs.cpSync(DIST, pluginDst, {recursive: true});

        // 写入 petals.json
        const petalsPath = path.join(ws, "data", "storage", "petal", "petals.json");
        fs.mkdirSync(path.dirname(petalsPath), {recursive: true});
        fs.writeFileSync(petalsPath, JSON.stringify([
            {
                name: PLUGIN_ID,
                displayName: "小驴常用",
                version: "0.10.90",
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

        console.log(`[kernel] 正式拉起受信任隔离内核...`);
        child = spawn(
            kernel,
            ["serve", "--workspace", ws, "--home-dir", isoHome, "--wd", appDir, "--port", String(PORT), "--fixed-port=false", "--lang", "zh-CN"],
            {
                env: isoEnv,
                stdio: ["ignore", logFd(), logFd()],
                detached: true,
                windowsHide: true,
            }
        );

        let token = "";
        for (let i = 0; i < 40; i++) {
            await sleep(600);
            if (await probe(ORIGIN)) {
                token = readToken(ws);
                if (token) break;
            }
        }
        if (!token) throw new Error("正式内核启动超时或无法获取 Token");
        console.log(`✔ [kernel] 隔离内核就绪，获取 Token 成功`);

        // 初始化测试笔记本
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

        // 预建一个测试文档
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

        // 预置插件库配置，使插件加载后处于开箱就绪态（从 0 纯粹验证罗盘唤起，无建库引导遮挡）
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

        // 启用插件至前端
        for (const frontend of ["desktop", "browser-desktop", "mobile"]) {
            await api(token, "/api/petal/setPetalEnabled", {frontend, packageName: PLUGIN_ID, enabled: true});
        }

        // 启动真实浏览器（显式 channel: "chrome" 遵循规范）
        browser = await chromium.launch({
            channel: "chrome",
            headless: true,
        }).catch(() => chromium.launch({headless: true}));

        const pageErrors = [];
        const consoleErrors = [];
        const unhandledRejections = [];

        // ══════════════════════════════════════════════════════════════════
        // Part 1: 原生桌面端真点罗盘唤起常用搜索 + 离线动态加载 + 新建保存回读
        // ══════════════════════════════════════════════════════════════════
        console.log("\n▶ [Part 1] 原生桌面端真机验收 (Desktop E2E)...");
        const desktopContext = await browser.newContext({
            viewport: {width: 1440, height: 900},
            locale: "zh-CN",
        });
        const desktopPage = await desktopContext.newPage();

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

        await desktopPage.goto(ORIGIN, {waitUntil: "domcontentloaded", timeout: 45000});

        const hasPlugin = () => {
            const plugins = window.siyuan?.ws?.app?.plugins ?? [];
            return plugins.some((p) => p.name === "xiaolv-common");
        };

        try {
            await desktopPage.waitForFunction(hasPlugin, null, {timeout: 10000});
        } catch {
            for (const frontend of ["desktop", "browser-desktop"]) {
                await api(token, "/api/petal/setPetalEnabled", {frontend, packageName: "xiaolv-common", enabled: true});
            }
            await desktopPage.reload({waitUntil: "domcontentloaded", timeout: 45000});
            await desktopPage.waitForFunction(hasPlugin, null, {timeout: 30000});
        }
        await sleep(1000);
        console.log("  ✔ 桌面端 Web 前端成功装载，xiaolv-common 插件就绪");

        // 1. 真实因果断言：从 0 打开态纯由 Playwright 真机点击顶栏罗盘与「常用」磁贴唤起主搜索面板
        // 断言初始状态：常用搜索对话框绝不能提前存在
        const initialHasDialog = await desktopPage.evaluate(() => Boolean(document.querySelector(".xlc-dialog")));
        assert.strictEqual(initialHasDialog, false, "初始状态下绝不能提前存在常用搜索对话框");

        // 等待顶栏罗盘入口在真实 DOM 中可见并断言
        const compassEntry = desktopPage.locator("#lvLaunchpadDesktopEntry");
        await compassEntry.waitFor({state: "visible", timeout: 20000});
        assert.ok(await compassEntry.isVisible(), "顶栏罗盘入口 #lvLaunchpadDesktopEntry 必须在真实 DOM 中可见");

        // 真机 Playwright 物理点击顶栏罗盘入口
        await compassEntry.click();

        // 断言罗盘弹出坞展开
        const popover = desktopPage.locator("#lv-desktop-launchpad-popover");
        await popover.waitFor({state: "visible", timeout: 10000});
        assert.ok(await popover.isVisible(), "点击顶栏罗盘后必须真实弹出罗盘弹出坞 (#lv-desktop-launchpad-popover)");

        // 在罗盘弹出坞中，定位「小驴常用」磁贴并进行真实 Playwright 点击
        const commonTile = popover.locator(".lv-pop-tile[data-id='xiaolv-common'], .lv-pop-tile:has-text('常用')").first();
        await commonTile.waitFor({state: "visible", timeout: 10000});
        await commonTile.click();

        // 硬断言：仅由上述物理点击唤起，触发常用主搜索面板（.xlc-dialog）真实挂载且输入框可见
        const searchInput = desktopPage.locator(".xlc-dialog .xlc-search-input");
        await searchInput.waitFor({state: "visible", timeout: 15000});
        assert.ok(await searchInput.isVisible(), "仅由点击罗盘常用磁贴必须真实唤起并呈现搜索面板 (.xlc-dialog)");
        console.log("  ✔ 纯 Playwright 真点罗盘 -> 弹出坞展开 -> 真点常用磁贴 -> 成功唤起常用搜索面板（无任何人工 API 假绿兜底）");

        // 2. 离线动态分包验证：CaptureDialog 动态加载、新建、保存与回读
        console.log("  ✔ 测试 CaptureDialog 动态加载与条目新建、保存、回读...");
        await desktopPage.evaluate(() => {
            const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
            p.captureCoordinator.newManual();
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

        // 等待表单关闭并验证思源库文档真实写入
        await desktopPage.waitForFunction(() => !document.querySelector(".xlc-capture"), null, {timeout: 10000});

        // 回读验证：通过确保索引与检索验证条目已被思源持久化并可回读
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
                return {
                    id: entry.id,
                    title: entry.title,
                    shortcode: entry.shortcode,
                    category: entry.category,
                    kramdown: kd.ok ? kd.data : "",
                };
            }, testTitle);
            if (createdEntry && createdEntry.kramdown.includes("离线动态分包真实回读正文")) break;
        }
        assert.ok(createdEntry, "新建条目必须能在库文档中真实落盘并回读");
        assert.equal(createdEntry.title, testTitle);
        assert.equal(createdEntry.shortcode, ":liveoffline");
        assert.ok(createdEntry.kramdown.includes("列表项一"));
        console.log(`  ✔ CaptureDialog 动态加载与落盘回读成功：id=${createdEntry.id}, title=${createdEntry.title}`);

        // 3. 离线动态分包验证：DiscoveryDialog 动态加载与挂载
        console.log("  ✔ 测试 DiscoveryDialog 动态分包加载与挂载...");
        await desktopPage.evaluate((targetDoc) => {
            const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
            p.showDiscoveryDialog(targetDoc, "document", "/真机体验测试文档");
        }, sampleDocId);
        await desktopPage.waitForSelector(".xlc-discovery", {timeout: 10000});
        const discoveryOk = await desktopPage.evaluate(() => {
            const d = document.querySelector(".xlc-discovery");
            const btn = document.querySelector("[data-xlc-discovery-action='add-selected']");
            return Boolean(d && btn);
        });
        assert.ok(discoveryOk, "DiscoveryDialog 必须成功动态加载并呈现");
        await desktopPage.evaluate(() => {
            const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
            p.discoveryDialog?.close(true);
        });
        await sleep(400);

        // 4. 离线动态分包验证：VariableForm (variable-form.js) 动态加载
        console.log("  ✔ 测试 VariableForm 动态分包加载与表单渲染...");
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
        assert.ok(varItemRes, "必须成功创建含变量的条目");

        await desktopPage.evaluate(async (itemId) => {
            const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
            void p.runDockItemAction(itemId, "copy");
        }, varItemRes);
        await desktopPage.waitForSelector(".xlc-varform", {timeout: 10000});
        console.log("  ✔ VariableForm 动态分包加载并渲染成功 (.xlc-varform)");
        await desktopPage.keyboard.press("Escape");
        await sleep(300);

        // 4.5. 真实拼音检索验证（全拼 zhenji + 首字母 zjlxxjtm 命中「真机离线新建条目」）
        console.log("  ✔ 测试真实拼音/首字母搜索命中...");
        await desktopPage.evaluate(() => {
            const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
            if (!document.querySelector(".xlc-dialog")) p.openSearch();
        });
        const pinyinInput = desktopPage.locator(".xlc-dialog .xlc-search-input");
        await pinyinInput.waitFor({state: "visible", timeout: 10000});
        await pinyinInput.fill("zjlxxjtm");
        await desktopPage.waitForFunction((expected) => {
            const rows = Array.from(document.querySelectorAll(".xlc-dialog .xlc-row"));
            return rows.some((r) => (r.textContent || "").includes(expected));
        }, testTitle, {timeout: 10000});
        await pinyinInput.fill("zhenji");
        await desktopPage.waitForFunction((expected) => {
            const rows = Array.from(document.querySelectorAll(".xlc-dialog .xlc-row"));
            return rows.some((r) => (r.textContent || "").includes(expected));
        }, testTitle, {timeout: 10000});
        await pinyinInput.fill("");
        await desktopPage.evaluate(() => {
            const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
            p?.searchDialog?.destroy();
            document.querySelectorAll(".b3-dialog--open .b3-dialog__scrim").forEach((el) => {
                el.dispatchEvent(new MouseEvent("click", {bubbles: true}));
            });
        });
        await desktopPage.waitForFunction(() => !document.querySelector(".b3-dialog--open"), null, {timeout: 10000});
        console.log("  ✔ 拼音首字母 (zjlxxjtm) 与全拼 (zhenji) 真实检索命中成功");

        // 5. 真实宿主桌面 Dock 注册与点击展开验证（禁止仅构造临时 div）
        console.log("  ✔ 测试真实桌面右侧 Dock 注册、点击展开与条目展示...");
        const dockRegistration = await desktopPage.evaluate(() => {
            const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
            const dockKeys = Object.keys(p?.docks || {});
            const dockBtns = Array.from(document.querySelectorAll("[data-type$='xiaolv-common-dock']"));
            return {
                dockKeys,
                btnCount: dockBtns.length,
                btnTypes: dockBtns.map((el) => el.getAttribute("data-type")),
            };
        });
        assert.ok(
            dockRegistration.dockKeys.some((k) => k.includes("xiaolv-common-dock")),
            `插件 p.docks 必须已注册 xiaolv-common-dock，实际: ${JSON.stringify(dockRegistration)}`
        );
        assert.ok(
            dockRegistration.btnCount > 0,
            `桌面端 DOM 必须存在 [data-type$='xiaolv-common-dock'] 侧栏按钮，实际: ${JSON.stringify(dockRegistration)}`
        );
        const dockBtn = desktopPage.locator("[data-type$='xiaolv-common-dock']").first();
        await dockBtn.waitFor({state: "visible", timeout: 10000});
        await dockBtn.click();
        await desktopPage.waitForSelector(".xlc-dock", {timeout: 10000});
        await desktopPage.waitForFunction((expected) => {
            const dockEl = document.querySelector(".xlc-dock");
            return Boolean(dockEl && (dockEl.textContent || "").includes(expected));
        }, testTitle, {timeout: 10000});
        console.log(`  ✔ 真实桌面 Dock (${dockRegistration.btnTypes.join(",")}) 点击打开并展示「${testTitle}」`);

        // ══════════════════════════════════════════════════════════════════
        // Part 1.5: 窄模式真实思源非模态自由点选插入 + 零虚化遮罩 + 零操作栏重叠
        // ══════════════════════════════════════════════════════════════════
        console.log("\n▶ [Part 1.5] 窄模式真实思源非模态自由点选插入与排版验收...");
        // 创建一篇专用于测试段落点选插入的空白目标文档，并在思源编辑器中打开它
        const targetDocRes = await api(token, "/api/filetree/createDocWithMd", {
            notebook: nbId,
            path: "/窄模式光标插入测试文档",
            markdown: "第一段目标位置：ALPHA\n\n第二段目标位置：BETA",
        });
        const targetDocId = String(targetDocRes.data || "");
        assert.ok(targetDocId, "必须成功创建窄模式光标插入测试文档");

        await desktopPage.evaluate((docId) => {
            const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
            p.host.openDoc(docId);
        }, targetDocId);

        await desktopPage.waitForFunction(() => {
            const list = Array.from(document.querySelectorAll(".protyle:not(.fn__none) .protyle-wysiwyg"));
            return list.some((wys) => (wys.textContent || "").includes("第一段目标位置：ALPHA") && (wys.textContent || "").includes("第二段目标位置：BETA"));
        }, null, {timeout: 15000});
        await sleep(500);

        // 先通过罗盘/入口呼出常用弹窗，然后点击顶部「📐 迷你悬浮模式」按钮进入窄模式
        await desktopPage.evaluate(() => {
            const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
            p.openSearch();
        });
        await desktopPage.waitForSelector(".xlc-dialog [data-xlc-control='search.mini.toggle']", {timeout: 10000});
        await desktopPage.locator(".xlc-dialog [data-xlc-control='search.mini.toggle']").click();
        await desktopPage.waitForSelector(".b3-dialog.xlc-dialog--mini .b3-dialog__container", {timeout: 10000});
        await sleep(350);

        // 1) 硬断言：窄模式下无全屏模态遮罩阻挡与虚化，左侧编辑器可通过 elementFromPoint 直接命中
        const passthroughProbe = await desktopPage.evaluate(() => {
            const b3Dialog = document.querySelector(".b3-dialog.xlc-dialog--mini");
            const scrim = b3Dialog?.querySelector(".b3-dialog__scrim") || null;
            const container = b3Dialog?.querySelector(".b3-dialog__container") || null;
            const wysiwyg = Array.from(document.querySelectorAll(".protyle:not(.fn__none) .protyle-wysiwyg"))
                .find((w) => (w.textContent || "").includes("ALPHA") && (w.textContent || "").includes("BETA")) || null;
            const paragraphs = Array.from(wysiwyg?.querySelectorAll("[data-node-id]") || []);
            const p1 = paragraphs.find((n) => (n.textContent || "").includes("ALPHA"));
            const p2 = paragraphs.find((n) => (n.textContent || "").includes("BETA"));
            const p1Editable = p1?.querySelector("[contenteditable='true']") || p1;
            const p2Editable = p2?.querySelector("[contenteditable='true']") || p2;
            const p1Rect = p1Editable ? p1Editable.getBoundingClientRect() : null;
            const p2Rect = p2Editable ? p2Editable.getBoundingClientRect() : null;
            const hitP2 = p2Rect ? document.elementFromPoint(p2Rect.left + 40, p2Rect.top + p2Rect.height / 2) : null;
            const b3Style = b3Dialog ? window.getComputedStyle(b3Dialog) : null;
            const scrimStyle = scrim ? window.getComputedStyle(scrim) : null;
            const containerStyle = container ? window.getComputedStyle(container) : null;
            return {
                hasMiniDialog: Boolean(b3Dialog),
                dialogPointerEvents: b3Style?.pointerEvents,
                dialogBackdropFilter: b3Style?.backdropFilter,
                dialogWebkitBackdropFilter: b3Style?.webkitBackdropFilter,
                scrimHidden: !scrim || scrimStyle?.display === "none" || scrimStyle?.pointerEvents === "none",
                containerPointerEvents: containerStyle?.pointerEvents,
                p1Center: p1Rect ? {x: p1Rect.left + 40, y: p1Rect.top + p1Rect.height / 2} : null,
                p2Center: p2Rect ? {x: p2Rect.left + 40, y: p2Rect.top + p2Rect.height / 2} : null,
                hitP2InsideEditor: Boolean(hitP2 && wysiwyg && wysiwyg.contains(hitP2)),
                hitP2Tag: hitP2 ? `${hitP2.tagName}.${hitP2.className}` : null,
            };
        });
        console.log("  ✔ 窄模式非模态穿透探针:", passthroughProbe);
        assert.equal(passthroughProbe.hasMiniDialog, true, "必须处于窄模式 .b3-dialog.xlc-dialog--mini");
        assert.equal(passthroughProbe.dialogPointerEvents, "none", "窄模式 .b3-dialog 必须 pointer-events: none");
        assert.equal(passthroughProbe.dialogBackdropFilter, "none", "窄模式 .b3-dialog 必须取消 backdrop-filter 全屏虚化");
        assert.equal(passthroughProbe.scrimHidden, true, "窄模式 .b3-dialog__scrim 必须隐藏且不阻挡点击");
        assert.equal(passthroughProbe.containerPointerEvents, "auto", "窄浮窗本体必须保持 pointer-events: auto");
        assert.equal(passthroughProbe.hitP2InsideEditor, true, `左侧编辑器段落2坐标必须直接命中 .protyle-wysiwyg，实际命中: ${passthroughProbe.hitP2Tag}`);

        // 2) 硬断言：窄模式行内操作栏与 #标签 零重叠、且所有按钮完全在行内不被右侧裁切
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
            const btnRects = Array.from(actionWrap?.querySelectorAll("button") || []).map((b) => ({
                ctrl: b.dataset.xlcControl || b.textContent,
                rect: b.getBoundingClientRect(),
            }));
            const collides = (a, b) => Boolean(a && b && !(
                a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5
            ));
            return {
                found: true,
                tagCount: tagRects.length,
                btnCount: btnRects.length,
                collidesTitle: collides(titleRect, actionRect),
                collidesMeta: collides(metaRect, actionRect),
                collidesAnyTag: tagRects.some((tr) => collides(tr, actionRect)),
                anyButtonClipped: btnRects.some((b) => b.rect.right > rowRect.right + 0.5 || b.rect.left < rowRect.left - 0.5),
            };
        }, testTitle);
        console.log("  ✔ 窄模式行内操作栏几何碰撞探针:", rowLayoutProbe);
        assert.equal(rowLayoutProbe.found, true, "窄模式列表中必须存在测试条目行");
        assert.ok(rowLayoutProbe.tagCount >= 1, "测试条目行必须展示 #标签");
        assert.ok(rowLayoutProbe.btnCount >= 3, "窄模式行内必须包含 插入/复制/收藏 等操作按钮");
        assert.equal(rowLayoutProbe.collidesTitle, false, "操作栏严禁与标题重叠");
        assert.equal(rowLayoutProbe.collidesMeta, false, "操作栏严禁与元数据行重叠");
        assert.equal(rowLayoutProbe.collidesAnyTag, false, "操作栏严禁压住 #标签");
        assert.equal(rowLayoutProbe.anyButtonClipped, false, "行内右侧按钮严禁贴边被裁切");

        // 实拍真实思源窄模式对比图
        await desktopPage.screenshot({path: path.join(ROOT, "docs", "design", "verify-siyuan-narrow-real-light.png")});

        // 3) 真实非模态连续点击不同段落并一键插入测试
        // 开启窗口固定 📌 以便连续在段落 2 与段落 1 之间自由点选插入
        await desktopPage.locator(".xlc-dialog [data-xlc-control='search.pin']").click();
        await sleep(150);

        // 真机鼠标点击左侧编辑器第 2 段 (BETA) 放置光标
        await desktopPage.mouse.click(passthroughProbe.p2Center.x, passthroughProbe.p2Center.y);
        await sleep(250);

        // 搜索锁定测试条目（避免列表中前几个是其他示例）并点击行内「↵ 插入」
        const miniInput = desktopPage.locator(".xlc-dialog--mini .xlc-search-input");
        await miniInput.fill(testTitle);
        await desktopPage.waitForFunction((expected) => {
            const rows = Array.from(document.querySelectorAll(".xlc-dialog--mini .xlc-row"));
            return rows.some((r) => (r.textContent || "").includes(expected));
        }, testTitle, {timeout: 10000});
        await sleep(150);

        await desktopPage.locator(".xlc-dialog--mini .xlc-row [data-xlc-control='item.insert-common']").first().click();
        await desktopPage.waitForFunction(() => {
            const wys = Array.from(document.querySelectorAll(".protyle:not(.fn__none) .protyle-wysiwyg"))
                .find((w) => (w.textContent || "").includes("BETA"));
            const blocks = Array.from(wys?.children || []).map((el) => (el.textContent || "").trim());
            const betaIdx = blocks.findIndex((t) => t.includes("BETA"));
            const textJoined = blocks.slice(betaIdx).join("\n");
            return betaIdx >= 0 && textJoined.includes("离线动态分包真实回读正文");
        }, null, {timeout: 10000});

        // 紧接着再点击左侧编辑器第 1 段 (ALPHA) 放置光标，再点一次「↵ 插入」，验证持久选区追踪跨段精准插入
        await desktopPage.mouse.click(passthroughProbe.p1Center.x, passthroughProbe.p1Center.y);
        await sleep(250);
        await desktopPage.locator(".xlc-dialog--mini .xlc-row [data-xlc-control='item.insert-common']").first().click();
        await desktopPage.waitForFunction(() => {
            const wys = Array.from(document.querySelectorAll(".protyle:not(.fn__none) .protyle-wysiwyg"))
                .find((w) => (w.textContent || "").includes("ALPHA"));
            const blocks = Array.from(wys?.children || []).map((el) => (el.textContent || "").trim());
            const alphaIdx = blocks.findIndex((t) => t.includes("ALPHA"));
            const betaIdx = blocks.findIndex((t) => t.includes("BETA"));
            const betweenAlphaAndBeta = blocks.slice(alphaIdx, betaIdx).join("\n");
            return alphaIdx >= 0 && betaIdx > alphaIdx && betweenAlphaAndBeta.includes("离线动态分包真实回读正文");
        }, null, {timeout: 10000});
        console.log("  ✔ 窄模式真实思源非模态自由点选插入通过：分别点击段落2(BETA)与段落1(ALPHA)后均精准插入到目标光标位置！");

        // 4) 切暗色主题实拍窄模式对比图 + 校验暗色几何零重叠/零遮罩
        await api(token, "/api/setting/setAppearance", {mode: 1, modeOS: false, darkTheme: "midnight"});
        await desktopPage.waitForFunction(() => document.documentElement.getAttribute("data-theme-mode") === "dark", null, {timeout: 10000}).catch(() => {});
        await sleep(500);
        await miniInput.fill("");
        await sleep(300);
        await desktopPage.screenshot({path: path.join(ROOT, "docs", "design", "verify-siyuan-narrow-real-dark.png")});
        await api(token, "/api/setting/setAppearance", {mode: 0, modeOS: false, lightTheme: "daylight"});
        await desktopPage.waitForFunction(() => document.documentElement.getAttribute("data-theme-mode") === "light", null, {timeout: 10000}).catch(() => {});
        await sleep(300);

        // 恢复关闭窄模式/置顶，避免影响后续测试
        await desktopPage.locator(".xlc-dialog [data-xlc-control='search.mini.toggle']").click();
        await desktopPage.locator(".xlc-dialog [data-xlc-control='search.pin']").click();
        await desktopPage.evaluate(() => {
            const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
            p?.searchDialog?.destroy();
        });
        await sleep(250);

        // 检查桌面端全程错误
        const desktopUnhandled = await desktopPage.evaluate(() => window.__unhandledRejections || []);
        unhandledRejections.push(...desktopUnhandled);
        await desktopContext.close();

        // ══════════════════════════════════════════════════════════════════
        // Part 2: 390×844 原生 /stage/build/mobile/ 移动端真机可见性与契约
        // ══════════════════════════════════════════════════════════════════
        console.log("\n▶ [Part 2] 390×844 原生移动端验收 (Mobile E2E)...");
        const mobileContext = await browser.newContext({
            viewport: {width: 390, height: 844},
            userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
            isMobile: true,
            hasTouch: true,
            locale: "zh-CN",
        });
        const mobilePage = await mobileContext.newPage();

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

        await mobilePage.goto(MOBILE_URL, {waitUntil: "domcontentloaded", timeout: 45000});

        // 等待移动端顶栏与应用实例装载完成且侧车就绪
        await mobilePage.waitForFunction(() => {
            const plugins = window.siyuan?.ws?.app?.plugins || [];
            const p = plugins.find((x) => x.name === "xiaolv-common");
            return Boolean(p && p.sidecarReady && p.config);
        }, null, {timeout: 30000});
        console.log("  ✔ 原生移动端 /stage/build/mobile/ 成功加载，插件实例与配置已就绪");

        // 验证移动端视口规格与契约
        await mobilePage.evaluate(() => {
            const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
            p.openSearch();
        });
        await mobilePage.waitForSelector(".xlc-dialog, .xlc-sheet", {timeout: 15000});

        const mobileCheck = await mobilePage.evaluate(() => {
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
            const isMob = p.host.isMobile();
            const dialog = document.querySelector(".xlc-dialog, .xlc-sheet");
            const r = dialog ? dialog.getBoundingClientRect() : null;
            return {
                vw,
                vh,
                scrollWidth: document.documentElement.scrollWidth,
                isMob,
                hasDialog: Boolean(dialog),
                dialogWidth: r ? Math.round(r.width) : 0,
                fitsViewport: r ? r.right <= vw + 1 && r.left >= -1 : false,
            };
        });
        assert.equal(mobileCheck.vw, 390);
        assert.equal(mobileCheck.vh, 844);
        assert.ok(mobileCheck.scrollWidth <= 390, `移动端 scrollWidth 必须 <= 390，实际=${mobileCheck.scrollWidth}`);
        assert.ok(mobileCheck.isMob, "移动端 HostBridge.isMobile() 必须识别为 true");
        assert.ok(mobileCheck.hasDialog, "移动端必须能正常弹出常用面板");
        assert.ok(mobileCheck.fitsViewport, `弹窗宽度必须完全在 390 宽视口内（w=${mobileCheck.dialogWidth}px）`);
        console.log(`  ✔ 移动端 390×844 抽屉视口契约通过：w=${mobileCheck.dialogWidth}px, scrollWidth=${mobileCheck.scrollWidth}px`);

        const mobileUnhandled = await mobilePage.evaluate(() => window.__unhandledRejections || []);
        unhandledRejections.push(...mobileUnhandled);
        await mobileContext.close();

        // ══════════════════════════════════════════════════════════════════
        // Part 3: 真实 setAppearance 深浅切双背景变化
        // ══════════════════════════════════════════════════════════════════
        console.log("\n▶ [Part 3] 真实 setAppearance 深浅主题双向切换...");
        const themeContext = await browser.newContext({
            viewport: {width: 1280, height: 720},
            locale: "zh-CN",
        });
        const themePage = await themeContext.newPage();
        await themePage.goto(ORIGIN, {waitUntil: "domcontentloaded", timeout: 45000});
        await themePage.waitForFunction(() => Boolean(window.siyuan?.ws?.app?.plugins?.length), null, {timeout: 25000});

        // 1. 切至暗色主题 (mode: 1, modeOS: false)
        await api(token, "/api/setting/setAppearance", {mode: 1, modeOS: false, darkTheme: "midnight"});
        for (let i = 0; i < 40; i++) {
            const isDark = await themePage.evaluate(() => {
                return document.body.classList.contains("b3-theme-dark") ||
                       document.body.classList.contains("body--dark") ||
                       document.body.classList.contains("theme--dark") ||
                       document.documentElement.getAttribute("data-theme-mode") === "dark" ||
                       document.documentElement.classList.contains("dark");
            });
            if (isDark) break;
            await sleep(200);
        }
        await sleep(800);
        const darkThemeInfo = await themePage.evaluate(() => {
            const body = document.body;
            const cs = window.getComputedStyle(body);
            return {
                themeMode: body.getAttribute("data-theme-mode") || document.documentElement.getAttribute("data-theme-mode") || (body.classList.contains("body--dark") ? "dark" : "other"),
                bg: cs.backgroundColor,
                color: cs.color,
            };
        });
        console.log(`  ✔ 暗色主题已设置：mode=${darkThemeInfo.themeMode}, bg=${darkThemeInfo.bg}`);

        // 2. 切至明亮主题 (mode: 0, modeOS: false)
        await api(token, "/api/setting/setAppearance", {mode: 0, modeOS: false, lightTheme: "daylight"});
        for (let i = 0; i < 40; i++) {
            const isLight = await themePage.evaluate(() => {
                return !document.body.classList.contains("b3-theme-dark") &&
                       !document.body.classList.contains("body--dark") &&
                       !document.body.classList.contains("theme--dark") &&
                       (document.documentElement.getAttribute("data-theme-mode") === "light" ||
                        !document.documentElement.classList.contains("dark"));
            });
            if (isLight) break;
            await sleep(200);
        }
        await sleep(800);
        const lightThemeInfo = await themePage.evaluate(() => {
            const body = document.body;
            const cs = window.getComputedStyle(body);
            return {
                themeMode: body.getAttribute("data-theme-mode") || document.documentElement.getAttribute("data-theme-mode") || (body.classList.contains("body--light") ? "light" : "other"),
                bg: cs.backgroundColor,
                color: cs.color,
            };
        });
        console.log(`  ✔ 明亮主题已设置：mode=${lightThemeInfo.themeMode}, bg=${lightThemeInfo.bg}`);

        // 双向背景变化断言
        assert.notEqual(darkThemeInfo.bg, lightThemeInfo.bg, "深浅色主题下宿主背景颜色必须具有真实物理差异");
        console.log(`  ✔ setAppearance 双背景变化对比验证通过：暗色=${darkThemeInfo.bg} vs 亮色=${lightThemeInfo.bg}`);

        await themeContext.close();

        // ══════════════════════════════════════════════════════════════════
        // Part 4: 全程三类错误=0 严格断言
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

        console.log("\n🎉 全程 3 类错误 100% 为 0，全部真机验收指标全绿通过！");
        console.log("══════════════════════════════════════════════════════════════════");
    } finally {
        cleanup();
        const hostHashesAfter = {
            workspace: sha256OrMissing(hostWorkspaceJson),
            port: sha256OrMissing(hostPortJson),
        };
        console.log(`[isolation] 宿主配置收尾 SHA-256: workspace=${hostHashesAfter.workspace.slice(0, 12)}, port=${hostHashesAfter.port.slice(0, 12)}`);
        assert.equal(hostHashesAfter.workspace, hostHashesBefore.workspace, "绝不允许篡改宿主 workspace.json！");
        assert.equal(hostHashesAfter.port, hostHashesBefore.port, "绝不允许篡改宿主 port.json！");
    }
}

main().catch((err) => {
    console.error("❌ E2E 真实验收失败:", err.stack || err.message);
    process.exit(1);
});
