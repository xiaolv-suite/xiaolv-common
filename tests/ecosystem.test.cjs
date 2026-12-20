// 小驴家族生态轻量探测与只读联动契约测试（Ecosystem Adapter）
const test = require("node:test");
const assert = require("node:assert/strict");
const { ecosystem, commands, library } = require("./.build/entry.cjs");

const { detectEcosystem, queryEcosystemItems } = ecosystem;

test("生态探测：无任何兄弟插件时安全降级，installedCount 为 0，零开销", () => {
    const emptyHost = {};
    const status = detectEcosystem(emptyHost);
    assert.strictEqual(status.installedCount, 0);
    assert.strictEqual(status.totalChecked, 8);
    assert.ok(status.plugins.every((p) => p.installed === false));
});

test("生态探测：正确识别挂载的兄弟插件（打卡、人脉、管家、拾遗、雷切、闪卡、考试、任务视界）", () => {
    const mockHost = {
        siyuanCheckin: {
            getItems: () => [],
        },
        LvContacts: {
            searchPeople: async () => [],
        },
        LvHome: {},
        siyuanGlean: {
            listClips: async () => [],
        },
        siyuanSpeedSwitch: {},
        xiaolvCards: {},
        LvExam: {},
        TaskHorizon: {},
    };

    const status = detectEcosystem(mockHost);
    assert.strictEqual(status.installedCount, 8);
    assert.strictEqual(status.totalChecked, 8);
    assert.ok(status.plugins.every((p) => p.installed === true));
});

test("queryEcosystemItems：未安装任何插件时搜索安全返回空数组，零副作用", async () => {
    const emptyHost = {};
    const items = await queryEcosystemItems("打卡", emptyHost);
    assert.deepStrictEqual(items, []);

    const items2 = await queryEcosystemItems("张三", emptyHost);
    assert.deepStrictEqual(items2, []);
});

test("queryEcosystemItems：小驴打卡联动（自动生成今日打卡状态条目）", async () => {
    const mockHost = {
        siyuanCheckin: {
            getItems: () => [
                {id: "habit-1", name: "早起晨跑", archived: false},
                {id: "habit-2", name: "阅读30分钟", archived: false},
                {id: "habit-3", name: "旧习惯", archived: true},
            ],
        },
    };

    const hits = await queryEcosystemItems("打卡", mockHost);
    assert.strictEqual(hits.length, 1);
    assert.ok(hits[0].title.includes("今日打卡清单"));
    assert.ok(hits[0].title.includes("2项"));
    assert.ok(hits[0].payload.includes("早起晨跑"));
    assert.ok(hits[0].payload.includes("阅读30分钟"));
    assert.ok(!hits[0].payload.includes("旧习惯"));
    assert.strictEqual(hits[0].providerName, "小驴打卡");
});

test("queryEcosystemItems：小驴人脉联动（自动生成联系人名片条目）", async () => {
    const mockHost = {
        LvContacts: {
            searchPeople: async (q) => {
                if (q === "张三") {
                    return [
                        {
                            id: "person-1",
                            name: "张三",
                            organization: "驴友科技",
                            role: "技术总监",
                            phone: "13800138000",
                            wechat: "zhangsan_tech",
                            email: "zhangsan@example.com",
                        },
                    ];
                }
                return [];
            },
        },
    };

    const hits = await queryEcosystemItems("张三", mockHost);
    assert.strictEqual(hits.length, 1);
    assert.strictEqual(hits[0].title, "小驴人脉 · 张三 (技术总监)");
    assert.ok(hits[0].payload.includes("联系人**：张三"));
    assert.ok(hits[0].payload.includes("驴友科技"));
    assert.ok(hits[0].payload.includes("13800138000"));
    assert.strictEqual(hits[0].providerName, "小驴人脉");
});

test("queryEcosystemItems：异常隔离防御（外部插件报错不影响主流程）", async () => {
    const brokenHost = {
        siyuanCheckin: {
            getItems: () => {
                throw new Error("Checkin internal crash");
            },
        },
        LvContacts: {
            searchPeople: async () => {
                throw new Error("Contacts network error");
            },
        },
    };

    // 应该吞下错误并返回空，绝不抛出异常
    const hits = await queryEcosystemItems("打卡", brokenHost);
    assert.deepStrictEqual(hits, []);
});

test("生态占位符：{{xlc:checkin:today}} 宏解析与优雅降级", async () => {
    const { ActionExecutor } = commands;
    const { LibraryService } = library;

    const mockLib = new LibraryService({ request: async () => null });
    const mockHost = {
        isMobile: () => false,
        hasActiveEditor: () => true,
    };
    const placeholders = {
        enabled: () => true,
        now: () => Date.now(),
        currentDoc: async () => null,
    };

    const executor = new ActionExecutor(mockLib, mockHost, () => {}, undefined, placeholders);

    // 1. 无打卡插件时：优雅降级为提示文本
    global.window = {};
    const out1 = await executor.renderForInsert("状态：{{xlc:checkin:today}}已就绪");
    assert.strictEqual(out1, "状态：（未检测到小驴打卡）已就绪");

    // 2. 有打卡插件时：解析出今日打卡项
    global.window = {
        siyuanCheckin: {
            getItems: () => [
                {id: "1", name: "读书", archived: false},
                {id: "2", name: "健身", archived: false},
            ],
        },
    };
    const out2 = await executor.renderForInsert("状态：\n{{xlc:checkin:today}}");
    assert.strictEqual(out2, "状态：\n✓ 读书\n✓ 健身");

    // 清理全局
    delete global.window;
});

test("queryEcosystemItems：小驴考试 statsRead() 兼容 attempts/activeWrong、ExamStats 与旧字段及负向隔离", async () => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

    // 正向 1: PublicStats (attempts + activeWrong + daily)
    const hitsPublic = await queryEcosystemItems("考试", {
        LvExam: {
            statsRead: async () => ({
                version: 1,
                attempts: 42,
                accuracy: 88,
                eliminated: 5,
                activeWrong: 4,
                streak: 7,
                daily: [{date: todayStr, attempts: 12, correct: 10}],
            }),
        },
    });
    assert.strictEqual(hitsPublic.length, 1);
    assert.ok(hitsPublic[0].payload.includes("今日练习进度：12 题"), hitsPublic[0].payload);
    assert.ok(hitsPublic[0].payload.includes("累计作答 42 题"), hitsPublic[0].payload);
    assert.ok(hitsPublic[0].payload.includes("在册错题 4 题"), hitsPublic[0].payload);

    // 正向 2: 无今日 daily 时回退 attempts，不再恒为 0
    const hitsAttemptsOnly = await queryEcosystemItems("刷题", {
        siyuanExam: {
            statsRead: async () => ({attempts: 19, activeWrong: 2}),
        },
    });
    assert.strictEqual(hitsAttemptsOnly.length, 1);
    assert.ok(hitsAttemptsOnly[0].payload.includes("19 题"));
    assert.ok(hitsAttemptsOnly[0].payload.includes("在册错题 2 题"));

    // 正向 3: ecosystem-bridge-kit ExamStats 字段 (todayAnswered / wrongbookCount)
    const hitsKit = await queryEcosystemItems("错题", {
        xiaolvExam: {
            statsRead: async () => ({todayAnswered: 9, wrongbookCount: 3, accuracyPercent: 90, streakDays: 5}),
        },
    });
    assert.strictEqual(hitsKit.length, 1);
    assert.ok(hitsKit[0].payload.includes("9 题"));
    assert.ok(hitsKit[0].payload.includes("在册错题 3 题"));

    // 正向 4: 旧字段 (todayCount / totalQuestions)
    const hitsLegacy = await queryEcosystemItems("exam", {
        lvExam: {
            statsRead: async () => ({todayCount: 6, totalQuestions: 100}),
        },
    });
    assert.strictEqual(hitsLegacy.length, 1);
    assert.ok(hitsLegacy[0].payload.includes("6 题"));
    assert.ok(hitsLegacy[0].payload.includes("累计作答 100 题"));

    // 负向 1: 未安装小驴考试
    const hitsMissing = await queryEcosystemItems("考试", {});
    assert.deepStrictEqual(hitsMissing, []);

    // 负向 2: statsRead 返回 null 或抛错时静默隔离
    const hitsNull = await queryEcosystemItems("考试", {LvExam: {statsRead: async () => null}});
    assert.deepStrictEqual(hitsNull, []);
    const hitsThrows = await queryEcosystemItems("考试", {LvExam: {statsRead: async () => { throw new Error("exam broken"); }}});
    assert.deepStrictEqual(hitsThrows, []);
});

test("CM-03 queryEcosystemItems：永 pending 的兄弟桥超时后按空结果处理，不拖死其它来源", async () => {
    const never = () => new Promise(() => {});
    const mockHost = {
        LvContacts: { searchPeople: never },
        siyuanGlean: {
            listClips: async () => [{ id: "clip-fast", title: "剪藏快速命中", url: "https://example.com/a", summary: "同批其它来源必须返回"}],
        },
        LvHome: {
            getReminders: () => [{ id: "rem-fast", title: "提醒快速命中", dueDate: "2026-12-20", daysLeft: 1 }],
        },
        TaskHorizon: { getTodayTasks: never },
        xiaolvCards: { generateDailyTaskMarkdown: never },
        LvExam: { statsRead: never },
    };
    const startedAt = Date.now();
    const hits = await queryEcosystemItems("测试 闪卡 考试", mockHost, {timeoutMs: 20});
    const elapsed = Date.now() - startedAt;

    assert.ok(hits.some((h) => h.providerName === "小驴拾遗" && h.title.includes("剪藏快速命中")), "同批正常兄弟来源必须返回结果");
    assert.ok(!hits.some((h) => h.providerName === "小驴人脉" || h.providerName === "任务视界" || h.providerName === "小驴闪卡" || h.providerName === "小驴考试"), "永 pending 的来源应超时按空结果处理");
    assert.ok(elapsed < 1000, `应在注入的短超时窗口内返回，不应被永 pending 挂起（实际 ${elapsed}ms）`);
});

test("CM-03 queryEcosystemItems：全部异步兄弟桥永 pending 也在超时后返回空数组", async () => {
    const never = () => new Promise(() => {});
    const mockHost = {
        LvContacts: { searchPeople: never },
        siyuanGlean: { listClips: never },
        TaskHorizon: { getTodayTasks: never },
        xiaolvCards: { generateDailyTaskMarkdown: never },
        LvExam: { statsRead: never },
    };
    const startedAt = Date.now();
    const hits = await queryEcosystemItems("测试 闪卡 考试", mockHost, {timeoutMs: 12});
    const elapsed = Date.now() - startedAt;
    assert.deepStrictEqual(hits, []);
    assert.ok(elapsed < 1000, `全 pending 也必须有界返回（实际 ${elapsed}ms）`);
});
