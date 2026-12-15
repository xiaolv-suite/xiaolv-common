// topic#116：个人词库大量词条展示 —— 可见计数、分页增量加载、全量搜索、加载/失败态与无重绘选中。
// 直接运行：node --test tests/lexicon-large-list.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const esbuild = require("esbuild");

function buildBrowserBundle() {
    const outfile = path.join(__dirname, ".build", "lexicon-large-list-browser.js");
    fs.mkdirSync(path.dirname(outfile), {recursive: true});
    esbuild.buildSync({
        stdin: {
            contents: 'import {LexiconView} from "../src/ui/lexicon-view"; window.__LexiconView = LexiconView;',
            resolveDir: __dirname,
            sourcefile: "lexicon-large-list-entry.ts",
            loader: "ts",
        },
        outfile,
        bundle: true,
        format: "iife",
        platform: "browser",
        target: "chrome120",
        sourcemap: false,
        logLevel: "warning",
    });
    return fs.readFileSync(outfile, "utf8");
}

test("DOM：123 条词库显示真实总数、分页加载、全量搜索/筛选、加载与失败态（topic#116）", async (t) => {
    let chromium;
    try {
        ({chromium} = require("playwright"));
    } catch {
        t.skip("playwright unavailable");
        return;
    }
    let browser = null;
    try {
        browser = await chromium.launch({channel: "chrome", headless: true});
    } catch (error) {
        t.skip(`chrome unavailable: ${error.message}`);
        return;
    }
    try {
        const page = await browser.newPage();
        await page.setContent("<!doctype html><html><body><div id=lexicon-host></div></body></html>");
        await page.addScriptTag({content: buildBrowserBundle()});
        const result = await page.evaluate(async () => {
            const entries = [];
            for (let i = 1; i <= 120; i += 1) {
                const nn = String(i).padStart(3, "0");
                entries.push({
                    id: `term-${nn}`,
                    kind: "term",
                    title: `词条 ${nn}`,
                    shortcode: `mk${nn}`,
                    alias: `别名 ${nn}`,
                    category: "工作方法",
                    tags: i % 25 === 0 ? ["待审核"] : [],
                    status: i % 25 === 0 ? "pending" : "approved",
                    usageCount: 0,
                });
            }
            for (let i = 1; i <= 3; i += 1) {
                const nn = String(i).padStart(3, "0");
                entries.push({
                    id: `phrase-${nn}`,
                    kind: "phrase",
                    title: `短语 ${nn}`,
                    alias: `话术 ${nn}`,
                    category: "会议",
                    tags: [],
                    status: "approved",
                    usageCount: 0,
                });
            }
            const host = document.getElementById("lexicon-host");
            let refreshCalls = 0;
            let loadError = "";
            const view = new window.__LexiconView(host, {
                getEntries: () => entries,
                isBound: () => true,
                onInsert: () => {},
                onCopy: () => {},
                onRefresh: async () => {
                    refreshCalls += 1;
                    loadError = "";
                    await new Promise((resolve) => setTimeout(resolve, 20));
                },
                getLoadError: () => loadError,
                onNotify: () => {},
                t: (_key, fallback) => fallback,
            });
            const rows = () => host.querySelectorAll(".xlc-lexicon-row").length;
            const countText = () => (host.querySelector(".xlc-lexicon-count-bar")?.textContent || "").trim();
            const moreBtn = () => host.querySelector(".xlc-lexicon-more-btn");
            const moreHint = () => (host.querySelector(".xlc-lexicon-more-hint")?.textContent || "").trim();
            const chips = () => [...host.querySelectorAll(".xlc-lexicon-chip")].map((chip) => (chip.textContent || "").replace(/\s+/g, ""));
            const selectedTitle = () => (host.querySelector(".xlc-lexicon-row.is-selected .xlc-lexicon-row-title")?.textContent || "");
            const detailTitle = () => (host.querySelector(".xlc-lexicon-detail-title")?.textContent || "");

            const initial = {
                rows: rows(),
                count: countText(),
                chips: chips(),
                hint: moreHint(),
                moreLabel: moreBtn()?.textContent || "",
                hasMore: Boolean(moreBtn()),
                detail: detailTitle(),
            };

            moreBtn().click();
            const afterFirstMore = {rows: rows(), count: countText(), hint: moreHint(), hasMore: Boolean(moreBtn())};

            moreBtn().click();
            const afterSecondMore = {
                rows: rows(),
                count: countText(),
                hasMore: Boolean(moreBtn()),
                groups: [...host.querySelectorAll(".xlc-lexicon-group")].map((g) => (g.textContent || "").replace(/\s+/g, "")),
            };

            // 点击第 8 行：只切换选中态，不重绘/不重置分页。
            const row8 = host.querySelectorAll(".xlc-lexicon-row")[7];
            row8.click();
            const afterSelect = {rows: rows(), selected: selectedTitle(), detail: detailTitle(), count: countText()};

            // 键盘 Enter 选择第 9 行。
            const row9 = host.querySelectorAll(".xlc-lexicon-row")[8];
            row9.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
            const afterKeyboardSelect = {selected: selectedTitle(), detail: detailTitle(), rows: rows()};

            // 切换筛选：重置到第一页但计数仍报全量匹配总数。
            const chipByScope = (scope) => host.querySelector(`.xlc-lexicon-chip[data-scope="${scope}"]`);
            chipByScope("term").click();
            const afterTermChip = {rows: rows(), count: countText(), hint: moreHint(), chips: chips()};

            // 搜索全部范围（第 119 条不在第一页）并校验计数文案。
            const input = host.querySelector(".xlc-lexicon-search-input");
            input.value = "词条 119";
            input.dispatchEvent(new Event("input", {bubbles: true}));
            const afterSearch = {rows: rows(), count: countText(), detail: detailTitle(), selected: selectedTitle()};

            input.value = "别名 119";
            input.dispatchEvent(new Event("input", {bubbles: true}));
            const afterAliasSearch = {rows: rows(), count: countText(), selected: selectedTitle()};

            input.value = "";
            input.dispatchEvent(new Event("input", {bubbles: true}));
            chipByScope("phrase").click();
            const afterPhraseChip = {rows: rows(), count: countText()};
            chipByScope("pending").click();
            const afterPendingChip = {rows: rows(), count: countText()};

            chipByScope("all").click();
            const afterAllChip = {rows: rows(), count: countText()};

            // 加载态：立即显示加载提示与骨架屏，不空白。
            view.setLoading(true);
            const loading = {
                rows: rows(),
                busy: host.querySelector(".xlc-lexicon-list")?.getAttribute("aria-busy"),
                loadingText: (host.querySelector(".xlc-lexicon-loading")?.textContent || "").trim(),
                skeletons: host.querySelectorAll(".xlc-lexicon-skeleton").length,
                detailHint: (host.querySelector(".xlc-lexicon-detail-empty")?.textContent || "").trim(),
            };
            view.setLoading(false, "");
            const afterLoading = {rows: rows(), count: countText(), loadingGone: !host.querySelector(".xlc-lexicon-loading")};

            // 失败态：显示错误与重试按钮；重试会走 onRefresh 并恢复列表。
            view.setLoading(false, "lexicon snapshot incomplete: test");
            const failed = {
                rows: rows(),
                errorText: (host.querySelector(".xlc-lexicon-load-error")?.textContent || "").trim(),
                hasRetry: Boolean(host.querySelector(".xlc-lexicon-load-error button")),
            };
            host.querySelector(".xlc-lexicon-load-error button").click();
            await new Promise((resolve) => setTimeout(resolve, 80));
            const afterRetry = {
                rows: rows(),
                count: countText(),
                errorGone: !host.querySelector(".xlc-lexicon-load-error"),
                refreshCalls,
            };

            return {initial, afterFirstMore, afterSecondMore, afterSelect, afterKeyboardSelect, afterTermChip, afterSearch, afterAliasSearch, afterPhraseChip, afterPendingChip, afterAllChip, loading, afterLoading, failed, afterRetry};
        });

        assert.equal(result.initial.rows, 50, "首屏只渲染一页 50 条，避免上千行卡顿");
        assert.equal(result.initial.count, "已显示 50 / 共 123 条");
        assert.deepEqual(result.initial.chips, ["全部123", "词条120", "短语3", "待审核4"]);
        assert.match(result.initial.hint, /还有 73 条未显示/);
        assert.match(result.initial.moreLabel, /加载更多（再显示 50 条）/);
        assert.equal(result.initial.hasMore, true);
        assert.equal(result.initial.detail, "词条 001");

        assert.equal(result.afterFirstMore.rows, 100);
        assert.equal(result.afterFirstMore.count, "已显示 100 / 共 123 条");
        assert.match(result.afterFirstMore.hint, /还有 23 条未显示/);

        assert.equal(result.afterSecondMore.rows, 123);
        assert.equal(result.afterSecondMore.count, "已显示 123 / 共 123 条");
        assert.equal(result.afterSecondMore.hasMore, false);
        assert.deepEqual(result.afterSecondMore.groups, ["词条120", "短语3"]);

        assert.equal(result.afterSelect.rows, 123, "选中行不得重绘/截断列表");
        assert.equal(result.afterSelect.selected, "词条 008");
        assert.equal(result.afterSelect.detail, "词条 008");
        assert.equal(result.afterSelect.count, "已显示 123 / 共 123 条");
        assert.equal(result.afterKeyboardSelect.selected, "词条 009");
        assert.equal(result.afterKeyboardSelect.detail, "词条 009");

        assert.equal(result.afterTermChip.rows, 50);
        assert.equal(result.afterTermChip.count, "已显示 50 / 匹配 120 条（词库共 123 条）");
        assert.match(result.afterTermChip.hint, /还有 70 条未显示/);
        assert.deepEqual(result.afterTermChip.chips, ["全部123", "词条120", "短语3", "待审核4"]);

        assert.equal(result.afterSearch.rows, 1);
        assert.equal(result.afterSearch.count, "已显示 1 / 匹配 1 条（词库共 123 条）");
        assert.equal(result.afterSearch.selected, "词条 119");
        assert.equal(result.afterSearch.detail, "词条 119");
        assert.equal(result.afterAliasSearch.rows, 1);
        assert.equal(result.afterAliasSearch.count, "已显示 1 / 匹配 1 条（词库共 123 条）");
        assert.equal(result.afterAliasSearch.selected, "词条 119");

        assert.equal(result.afterPhraseChip.rows, 3);
        assert.equal(result.afterPhraseChip.count, "已显示 3 / 匹配 3 条（词库共 123 条）");
        assert.equal(result.afterPendingChip.rows, 4);
        assert.equal(result.afterPendingChip.count, "已显示 4 / 匹配 4 条（词库共 123 条）");
        assert.equal(result.afterAllChip.rows, 50);
        assert.equal(result.afterAllChip.count, "已显示 50 / 共 123 条");

        assert.equal(result.loading.rows, 0);
        assert.equal(result.loading.busy, "true");
        assert.match(result.loading.loadingText, /正在读取词库/);
        assert.equal(result.loading.skeletons, 4);
        assert.match(result.loading.detailHint, /正在读取词条/);
        assert.equal(result.afterLoading.loadingGone, true);
        assert.equal(result.afterLoading.rows, 50);
        assert.equal(result.afterLoading.count, "已显示 50 / 共 123 条");

        assert.equal(result.failed.rows, 0);
        assert.match(result.failed.errorText, /词库读取失败/);
        assert.equal(result.failed.hasRetry, true);
        assert.equal(result.afterRetry.errorGone, true);
        assert.equal(result.afterRetry.refreshCalls, 1);
        assert.equal(result.afterRetry.rows, 50);
        assert.equal(result.afterRetry.count, "已显示 50 / 共 123 条");
    } finally {
        await browser.close().catch(() => undefined);
    }
});
