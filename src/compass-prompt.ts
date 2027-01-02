// T-P1-12：顶栏 ≥4 图标时一次性提示收拢到小驴罗盘。
import {lvLaunchpad, lvNotify} from "./libs/lv-notice-kit";

const KEY = "lv_topbar_four_icon_compass_prompt_v1";

export function maybePromptCompassConvergence(): void {
    let done = false;
    try { done = Boolean(localStorage.getItem(KEY)); } catch { /* ignore */ }
    if (done) return;
    const check = (): boolean => {
        try {
            if (localStorage.getItem(KEY)) return true;
            const active = (lvLaunchpad.getItems?.() ?? []).filter((it: any) => it && it.state !== "hidden");
            if (active.length < 4) return false;
            localStorage.setItem(KEY, "1");
            const zh = /^zh/i.test(document.documentElement.lang || navigator.language || "");
            lvNotify.card({
                source: zh ? "小驴罗盘" : "Lv Compass",
                title: zh ? `顶栏已有 ${active.length} 个图标` : `${active.length} top-bar icons`,
                message: zh ? "可一键收纳到小驴罗盘，保持顶栏清爽。" : "Collect them into Lv Compass to keep the top bar clean.",
                level: "info",
                duration: 12000,
                actions: [{label: zh ? "打开罗盘收纳" : "Open Compass", primary: true, onClick: () => { try { lvLaunchpad.open("popover"); } catch { /* ignore */ } }}],
            });
            return true;
        } catch { return false; }
    };
    if (check()) return;
    let tries = 0;
    const timer = setInterval(() => {
        tries++;
        if (check() || tries >= 8) clearInterval(timer);
    }, 1500);
}
