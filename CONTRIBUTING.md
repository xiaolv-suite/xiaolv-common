# 小驴常用 · 贡献与维护指南 (Contributing Guide)

感谢参与小驴常用（`xiaolv-common`）的维护与开发。本插件为思源笔记提供高频常用内容的快速检索、插入、复用与多端生态能力，所有条目均锚定在真实思源原生块上。

提交改动前，请遵循本文档定义的环境契约、验证门禁与数据保护边界。

---

## 一、环境与工具链

- **Node.js**：`>=18`（CI 使用 Node 24）；
- **包管理器**：`pnpm`（使用 `pnpm install --frozen-lockfile` 安装锁定依赖）；
- **语言与构建**：TypeScript（`strict: true`）+ Webpack 5 + esbuild-loader；
- **测试**：Node.js 原生 `node:test` + Playwright（`test:ui` / `test:a11y`）。

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm test
```

---

## 二、代码结构与只读边界

| 路径 | 说明与纪律 |
| :--- | :--- |
| `src/index.ts` | 插件生命周期入口：加载/保存侧车、注册命令与生态协议；卸载只释放运行时，**禁止删除** `config.json` / `state.json` |
| `src/service/` | 业务服务：命令注册、存储调度、检索、捕获、发现、词库、设置桥接 |
| `src/model/` | 纯函数模型与持久化归一化、模板变量、搜索、粘贴队列、热键提示 |
| `src/ui/` | 弹窗、侧栏输出、设置与引导界面；所有外部文本只走 `textContent` |
| `src/i18n/` | `zh-CN.json` / `en.json` 两份权威词典，键集与 `%s` 占位符必须严格一致 |
| `public/lv-kit-*.js` | 共享底座（由 `.lv-kit.lock.json` 锁定），**禁止手工修改** |
| `bundle-budget.json` | 包体预算上限，除非经过评审不得放宽 |
| `tests/` | 单元、契约、UI/a11y 与回归门禁；新增修复请附最小回归用例 |

---

## 三、提交前验证流水线

以下命令与 `.github/workflows/ci.yml` 保持一致，提交 PR 前应在本地通过：

```bash
pnpm check                          # TypeScript 类型检查
pnpm run check:errors               # 错误处理静态检查
pnpm test                           # 全量单元与契约测试
pnpm build                          # 生产构建并生成 package.zip
pnpm run check:budget               # 包体预算与命名分包检查
pnpm run check:changelog            # CHANGELOG 与当前版本一致性
pnpm run check:package              # package.zip 结构与发布资源清单
pnpm run check:i18n-literals        # 裸中文只降不增门禁
pnpm run check:ui                   # i18n 键/占位符与 UI 契约检查
pnpm run test:ui                    # 生产产物渲染冒烟（会改动 docs/design，跑完请恢复）
pnpm run test:a11y                  # axe-core 无障碍门禁（0 critical/serious）
pnpm run test:ecosystem:reliability # 生态可靠性与协议回归
pnpm run scan                       # 密钥扫描
node scripts/check-redlines.mjs     # 生态红线检查（如本地已提供）
```

说明：
- `test:ui` 可能重写受跟踪的 `docs/design/*` 快照，验证后请用 `git checkout -- docs/design` 恢复，不要混入提交。
- 修改 UI 文案时必须同时更新 `src/i18n/zh-CN.json` 与 `src/i18n/en.json`；英文词典不得残留中文（实际标签名通过 `%s` 参数注入）。
- 修改命令默认热键只维护 `src/model/command-hotkeys.ts` 单一真源，界面提示动态读取真实注册绑定，禁止在 i18n 或 UI 中硬编码键帽。

---

## 四、数据安全与兼容性红线

1. 不改动用户 Markdown 正文与已有条目元数据，不静默删除或覆盖未来版本侧车配置/状态；
2. `config.json` / `state.json` 的损坏与未来版本保护只能在确认语义后放宽，不得为了消除提示直接跳过校验；
3. 删除/卸载流程必须保留用户配置与状态；涉及不可逆动作需二次确认；
4. 发布版本号与 `CHANGELOG.md` 顶部记录保持一致，不手工创建/推送 tag，发版由仓库工作流完成；
5. PR 请说明改动范围、用户可见影响、验证命令与结果，并附对应回归测试。
