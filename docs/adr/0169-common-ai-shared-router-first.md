# ADR 0169：常用 AI 改用共享路由优先，共享 Key 网关兜底

- **状态**：已采纳（2026-12-10，topic#98 P0，待宿主真机复验）
- **任务**：topic#98 · 「常用 + 管家 AI P0」
- **来源**：8 插件 AI 功能与设置梳理——常用能力声明 `host-ai-only: 使用思源 设置→人工智能 的模型` 与实际链路不符：`src/service/ai.ts` 只调用 `lvAi.chat`，而该网关仅支持 `user_custom`（共享 Key / 自配 Key），从不调用思源内置 AI。

## 背景

思源内置 AI 的正确调用链在小驴生态里由 `packages/lv-kit/lv-ai-router.ts` 提供（`getSharedAiRouter().chat`，瀑布流：思源内置 AI → 自配/共享 Key → 本地 Ollama，且 `aiSiyuanOnly` 时只保留思源通道）。常用插件此前绕开路由，直接走 `lvAi.chat`：

1. 设置页/能力声明承诺「使用思源 设置→人工智能 的模型」，实际只走共享 Key 网关；
2. `aiSiyuanOnly`（仅允许思源本体 AI）下，常用 AI 一律被策略拦截，与文案「仅思源 AI」语义冲突——用户开了仅思源模式反而用不了任何 AI；
3. 语义找条目/标签体检等任务最该用思源本地模型（零 Key、数据不出本机），却完全不可用。

## 决策

1. **路由优先**：新增唯一出网口 `requestCommonAiCompletion()`（`src/service/ai.ts`），先取 `window.getSharedAiRouter()`（由生态内已安装的考试/闪卡/拾遗等插件挂载）调用 `chat({source:"小驴常用", allowPublicFree:false, ...})`，可到思源内置 AI / 本地 Ollama / 自配 Key。
2. **共享 Key 兜底**：路由缺失或全部通道失败时，回退既有 `lvAi.chat`（`user_custom`），门禁与错误分类（`cancelled/timeout/not-configured/transport`）保持原样。
3. **兜底不等于成功**：路由返回 `ok:false` 或 `isFallback:true`（离线规则草稿）时一律丢弃，继续回退；最终失败抛 `AiUnavailableError`，绝不把本地草稿冒充 AI 结果。
4. **不擅自启用公网免费池**：固定 `allowPublicFree:false`，常用不新增 `public_free` 外发渠道。
5. **aiSiyuanOnly 语义对齐**：有路由时不再按 `user_custom` 预拦截（`assertCommonAiDestinationAllowed` 只校验思源通道）；无路由时维持既有策略拦截，避免凭空放行。
6. **能力文案如实**：`describeCommonAiRoute()` 按 `getSharedAiRouter` 是否存在输出 `ai-shared-router` 或 `shared-key-only: …需要共享 Key，不调用思源内置 AI`，供 `getCapabilities().limitations` 与设置页使用。
7. **预检轻量化**：`preflight()` 只用 `/api/ai/listModels` + 本地 Ollama 端口探测，绝不为预检发付费补全请求；`aiSiyuanOnly` 下只看思源模型清单。

## 备选方案

- **只改文案（不接路由）**：零风险，但「复用思源内置 AI」永久不成立，且仅思源模式仍不可用；不满足 P0 目标。
- **常用静态 import `src/libs/lv-ai-router.ts` 自建路由**：可脱离其他插件独立工作，但会在常用内再实例化一套路由（与生态单例并行、配置事件重复），且把 3000 行内核绑进常用包；生态内已有多个插件挂载全局路由，故采用全局访问器。
- **路由缺失时也放行 `user_custom`**：虽能工作，但会把 `aiSiyuanOnly` 变成空设置，违反隐私预期。

## 影响

- 正向：能力声明与真实链路一致；仅思源模式真正可用；思源本地模型下 Key/正文不出本机（仍受 `shareContent` 控制）。
- 约束：`window.getSharedAiRouter` 未挂载时（例如只装常用/管家）仍是共享 Key-only，能力文案会明确标注；此时 AI 行为与改造前一致。
- 已知风险：路由瀑布在「思源 AI 未配置」时会先尝试思源通道再回落，失败路径增加一次本地请求的耗时；若宿主返回空内容会按 `not-configured` 报错，不伪造成功。
- 尚未验证：真实宿主（思源 3.8.x + 仅配置共享 Key / 仅配置思源 AI 两种组合）下的端到端可用性与耗时，需按「诚实性」要求做真机复验，测试通过不替代宿主验收。
