// 小驴常用 · 内核插件入口：注册只读 MCP capability lv_common（复用共享 lv-kernel-mcp 运行时）。
// 仅暴露元数据只读 action；不写任何数据、不读取正文/变量值/URL/剪贴板/凭据。
import type * as kernel from "siyuan/kernel";
import {createCommonKernelMcpController, type CommonKernelApi} from "./api/kernel-mcp";

const api = siyuan as unknown as kernel.ISiyuan & CommonKernelApi;
const controller = createCommonKernelMcpController(api as unknown as CommonKernelApi);

api.plugin.lifecycle.onload = async () => {
    await controller.onload();
};

api.plugin.lifecycle.onunload = async () => {
    await controller.onunload();
};
