/**
 * T-P1-09 小驴常用 · 30 秒可逆体验沙盒（纯内存，零持久化）
 * - 5 个常用模板：会议纪要 / 项目周报 / 邮件回复 / 周计划 / 读书笔记
 * - 不写内容库、不写思源块、不写插件 storage/state（清空即归零，无任何残留）
 * - 支持进入（幂等）、选择模板、填写变量、模拟使用、清空（幂等）
 */

export const COMMON_SANDBOX_TEMPLATE_COUNT = 5;
export const COMMON_SANDBOX_TITLE = "30 秒体验沙盒 · 5 模板";

export interface CommonSandboxTemplate {
    id: string;
    name: string;
    category: string;
    summary: string;
    variables: readonly string[];
    body: string;
}

export interface CommonSandboxState {
    active: boolean;
    templates: CommonSandboxTemplate[];
    selectedId: string | null;
    fills: Record<string, Record<string, string>>;
    usedIds: string[];
    lastUsedId: string | null;
    openedAt: number | null;
}

export const COMMON_SANDBOX_TEMPLATES: readonly CommonSandboxTemplate[] = Object.freeze([
    {
        id: "sandbox-meeting",
        name: "会议纪要",
        category: "职场",
        summary: "结论、待办与负责人",
        variables: ["会议主题", "参会人", "日期"],
        body: "# {{会议主题}} 会议纪要\n\n- 日期：{{日期}}\n- 参会人：{{参会人}}\n\n## 结论\n- \n\n## 待办\n- [ ] 事项 / 负责人 / 截止时间",
    },
    {
        id: "sandbox-weekly",
        name: "项目周报",
        category: "汇报",
        summary: "进展、风险与下周计划",
        variables: ["项目名称", "本周周期", "负责人"],
        body: "# {{项目名称}} 周报（{{本周周期}}）\n\n## 本周进展\n- \n\n## 风险与阻塞\n- \n\n## 下周计划\n- （负责人：{{负责人}}）",
    },
    {
        id: "sandbox-email",
        name: "邮件回复",
        category: "沟通",
        summary: "确认来件与下一步",
        variables: ["收件人", "来件事项", "回复人"],
        body: "{{收件人}}，您好：\n\n关于{{来件事项}}，已收到并核对，结论如下：\n1. \n2. \n\n如无异议，我将按上述安排推进，并在完成后同步进展。\n\n{{回复人}}",
    },
    {
        id: "sandbox-plan",
        name: "周计划",
        category: "效率",
        summary: "三件要事与节奏",
        variables: ["本周目标", "本周关键词"],
        body: "# 本周计划（{{本周关键词}}）\n\n## 三件最重要的事\n1. {{本周目标}}\n2. \n3. \n\n## 每日节奏\n- 周一：\n- 周二：\n- 周三：\n- 周四：\n- 周五：\n\n## 周末复盘\n- 做成了什么 / 下周改进",
    },
    {
        id: "sandbox-reading",
        name: "读书笔记",
        category: "学习",
        summary: "观点、金句与行动",
        variables: ["书名", "作者"],
        body: "# 《{{书名}}》读书笔记\n\n- 作者：{{作者}}\n\n## 一句话总结\n\n\n## 核心观点\n1. \n2. \n\n## 金句摘录\n> \n\n## 我的行动\n- ",
    },
]);

function cloneTemplates(): CommonSandboxTemplate[] {
    return COMMON_SANDBOX_TEMPLATES.map((tpl) => ({ ...tpl, variables: [...tpl.variables] }));
}

export function createCleanCommonSandboxState(): CommonSandboxState {
    return {
        active: false,
        templates: [],
        selectedId: null,
        fills: {},
        usedIds: [],
        lastUsedId: null,
        openedAt: null,
    };
}

/** 进入沙盒：幂等——已在沙盒中直接返回原状态。 */
export function enterCommonSandbox(state: CommonSandboxState | null | undefined, now: number = Date.now()): CommonSandboxState {
    if (state && state.active && state.templates.length === COMMON_SANDBOX_TEMPLATE_COUNT) return state;
    return {
        active: true,
        templates: cloneTemplates(),
        selectedId: COMMON_SANDBOX_TEMPLATES[0]!.id,
        fills: {},
        usedIds: [],
        lastUsedId: null,
        openedAt: now,
    };
}

export function selectCommonSandboxTemplate(state: CommonSandboxState, templateId: string): CommonSandboxState {
    if (!state.active || !state.templates.some((tpl) => tpl.id === templateId)) return state;
    if (state.selectedId === templateId) return state;
    return { ...state, selectedId: templateId };
}

export function fillCommonSandboxVariable(
    state: CommonSandboxState,
    templateId: string,
    variable: string,
    value: string,
): CommonSandboxState {
    if (!state.active) return state;
    const tpl = state.templates.find((item) => item.id === templateId);
    if (!tpl || !tpl.variables.includes(variable)) return state;
    const current = state.fills[templateId] ?? {};
    if ((current[variable] ?? "") === value) return state;
    return {
        ...state,
        fills: {
            ...state.fills,
            [templateId]: { ...current, [variable]: value },
        },
    };
}

/** 读取模板当前预览（变量已填则替换，未填保留 {{变量}} 占位以便看出待填项）。 */
export function renderCommonSandboxTemplate(state: CommonSandboxState, templateId: string): string {
    const tpl = state.templates.find((item) => item.id === templateId);
    if (!tpl) return "";
    const fills = state.fills[templateId] ?? {};
    return tpl.body.replace(/\{\{([^}]+)\}\}/g, (all, name: string) => {
        const value = fills[name];
        return value !== undefined && value !== "" ? value : all;
    });
}

/** 模拟使用：只记录沙盒内已使用模板，不写内容库/不触达编辑器。 */
export function useCommonSandboxTemplate(state: CommonSandboxState, templateId: string): CommonSandboxState {
    if (!state.active || !state.templates.some((tpl) => tpl.id === templateId)) return state;
    if (state.lastUsedId === templateId && state.usedIds.includes(templateId)) return state;
    return {
        ...state,
        selectedId: templateId,
        usedIds: state.usedIds.includes(templateId) ? state.usedIds : [...state.usedIds, templateId],
        lastUsedId: templateId,
    };
}

/** 一键彻底清空：返回未激活空状态，重复调用结果一致。 */
export function clearCommonSandbox(): CommonSandboxState {
    return createCleanCommonSandboxState();
}

export function isCommonSandboxClean(state: CommonSandboxState | null | undefined): boolean {
    if (!state) return true;
    return (
        state.active === false &&
        state.templates.length === 0 &&
        state.selectedId === null &&
        Object.keys(state.fills).length === 0 &&
        state.usedIds.length === 0 &&
        state.lastUsedId === null &&
        state.openedAt === null
    );
}
