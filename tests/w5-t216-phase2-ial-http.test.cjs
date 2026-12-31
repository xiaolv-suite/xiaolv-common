"use strict";

/* T-W2-16 Phase 2 ②（常用）：占位符文档宏改用共享 lv-ial 转义 + 超时改用共享 lv-http。 */
const test = require("node:test");
const assert = require("node:assert/strict");

const { placeholders, lvIal, lvHttp } = require("./.build/entry.cjs");
const { applyPlaceholders, formatLocalDate } = placeholders;

const fixedNow = new Date("2026-11-08T12:00:00");

test("W5-T216-P2 common：7 个文档宏 IAL 经 lv-ial 输出且不存在连续 IAL 行", () => {
    const todayStr = formatLocalDate(fixedNow);
    const cases = [
        ["{{xlc:achievement}}", `> 🌅 **今日自律成就卡 · ${todayStr}**`, "daily-achievement"],
        ["{{xlc:home_board}}", `> 🏠 **今日家庭生活备忘与到期预警 · ${todayStr}**`, "home-alert-board"],
        ["{{xlc:review_card}}", `> 🗂️ **今日闪卡复习战报 · ${todayStr}**`, "flashcard-review-summary"],
        ["{{xlc:exam_scorecard|英语}}", "> 📝 **今日测评战报 · 英语**", "exam-scorecard"],
        ["{{xlc:meeting_brief|王总}}", "> 🤝 **与 王总 的会前 30 秒破冰速览**", "meeting-brief"],
        ["{{xlc:reading_digest}}", `> 📖 **今日阅读拾遗轨迹 · ${todayStr}**`, "glean-reading-digest"],
    ];
    for (const [tpl, prompt, type] of cases) {
        const md = applyPlaceholders(tpl, fixedNow, true);
        assert.ok(md.includes(prompt), `prompt present for ${tpl}`);
        assert.equal(lvIal.hasConsecutiveIalLines(md), false, `no consecutive IAL for ${tpl}`);
        const line = md.split("\n").find((l) => l.trim().startsWith("{:"));
        assert.ok(line, `IAL line present for ${tpl}`);
        const attrs = lvIal.parseIalLine(line);
        assert.equal(attrs["custom-type"], type);
        assert.ok(line.endsWith(" }"), "formatIalLine keeps trailing space before }");
    }
    const checkin = applyPlaceholders("{{xlc:checkin}}", fixedNow, true);
    assert.equal(lvIal.parseIalLine(checkin.split("\n").find((l) => l.trim().startsWith("{:")))["custom-type"], "daily-achievement");
});

test("W5-T216-P2 common：meeting_brief 联系人名中的引号/&/< > 被转义并可往返解析，不注入新 IAL", () => {
    const person = '王"总<&>';
    const md = applyPlaceholders(`{{xlc:meeting_brief|${person}}}`, fixedNow, true);
    assert.equal(lvIal.hasConsecutiveIalLines(md), false);
    const line = md.split("\n").find((l) => l.trim().startsWith("{:"));
    assert.ok(line.includes("custom-person=\""), "custom-person IAL attribute present");
    assert.ok(line.includes("&quot;") && line.includes("&amp;") && line.includes("&lt;") && line.includes("&gt;"));
    assert.equal(lvIal.parseIalLine(line)["custom-person"], person);
    // 标题文本仍按原样展示，不污染 Markdown 正文
    assert.ok(md.includes(`与 ${person} 的会前 30 秒破冰速览`));
});

test("W5-T216-P2 common：fetchWithTimeout 超时抛出 LvFetchTimeoutError 并中止底层 fetch", async () => {
    let aborted = false;
    const hangingFetch = (_url, init) => new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
            aborted = true;
            const err = new Error("aborted");
            err.name = "AbortError";
            reject(err);
        });
    });
    await assert.rejects(
        () => lvHttp.fetchWithTimeout("https://example.invalid/slow", undefined, {
            timeoutMs: 10,
            fetchFn: hangingFetch,
        }),
        (err) => lvHttp.isLvFetchTimeoutError(err) && err.timeoutMs === 10,
    );
    assert.equal(aborted, true);
});
