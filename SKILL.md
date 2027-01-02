---
name: lv-common
description: 小驴常用（xiaolv-common）只读 MCP 能力 lv_common：查询常用库条目元数据、分类/标签统计与检索；不返回正文/变量值/URL，不写数据。
---

# 小驴常用 · lv_common 只读 MCP Skill

## 何时使用
- 用户询问常用片段/模板条目有哪些、按类型/标签/分类检索、查看条目元信息或统计时。
- 仅返回元数据（标题、别名、简码、标签、分类、变量数量、来源 ID）；不返回 Markdown 正文、摘要、变量值、URL、剪贴板或密钥。
- 本能力没有写 action；创建/修改常用条目请在插件 UI 或生态桥受控流程中完成。

## MCP 能力
- 内核插件入口：`kernel.js`（`src/kernel.ts`、`src/api/kernel-mcp.ts`）
- Capability：`lv_common`
- 工具名：`plugin__xiaolv_common__lv_common__<hash>`
- 统一信封：成功 `{"ok":true,"action":"...","data":{...}}`；失败 `{"ok":false,"action":"...","error":{"code":"...","message":"..."}}`

### Actions（全部 `[read]`）
| action | 用途 | 主要参数 |
|---|---|---|
| `stats` | 常用条目/分类/标签汇总统计（仅元数据与计数） | 无 |
| `list_items` | 分页列出常用条目元数据 | `type`、`tag`、`category`、`limit`、`offset` |
| `search_items` | 按元数据关键字（标题/别名/简码/标签/分类，多词 AND）与过滤条件检索 | `query`/`keyword`、`type`、`tag`、`category`、`limit`、`offset` |
| `get_item` | 按逻辑 ID（`xlc-*`）或块 ID 读取单个条目元数据 | `id`/`itemId`/`blockId` |

分页上限：`limit` 1–50（默认 20）；`offset` 0–100000。

### 示例
```json
{"action":"stats"}
{"action":"list_items","type":"snippet","tag":"财务","limit":20}
{"action":"search_items","query":"报销 模板"}
{"action":"get_item","id":"xlc-..."}
```

## 安全与数据边界
- 全部 action 只读：不写任何数据，不修改 Markdown/块属性。
- 数据仅来自常用库 `config.json` 配置范围内且 `lsNotebooks` 可访问（未关闭/未加密/未解锁）的笔记本内带 `custom-xlc-*` 属性的块；越界或不可访问笔记本 fail-closed 剔除。
- 不返回正文、摘要、变量值、URL、剪贴板内容或密钥；仅返回白名单元数据。

## 参考
- 内核入口：`src/kernel.ts`
- MCP 定义：`src/api/kernel-mcp.ts`
- 共享 MCP 封装：`src/libs/lv-kernel-mcp.ts`
- 对外桥接：`docs/BRIDGE.md`（若存在）
