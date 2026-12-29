## 变更说明

<!-- 用一两句话说明用户为什么需要这项变更，以及行为发生了什么变化。 -->

## 影响范围

- [ ] 功能逻辑
- [ ] UI / 交互（桌面 + 390×844 移动 + 深浅主题）
- [ ] 数据格式 / 迁移（内容库文档 / sidecar / 词库）
- [ ] 生态 API / 外部联动
- [ ] 文档 / CI / 发布流程

请说明是否需要迁移、是否影响现有配置或第三方调用。

## 验证

<!-- 写明实际运行过的命令与结果；未运行的不要勾选。 -->

- [ ] `pnpm run check`
- [ ] `pnpm run check:errors`
- [ ] `pnpm run scan`
- [ ] `pnpm test`
- [ ] `pnpm run test:a11y`
- [ ] `pnpm run test:ui`（如运行，已还原 `docs/design` 受跟踪截图）
- [ ] `pnpm run build`
- [ ] `pnpm run check:budget`
- [ ] `pnpm run check:package`
- [ ] 其他：

真实思源客户端、Android、外部账号或多窗口场景请分别写明证据；浏览器结果不能代替宿主现场验收。

## 发布与隐私

- [ ] 未修改版本号、Release 或用户数据
- [ ] 未触碰 `lv-kit` 托管文件（如涉及需说明同步安排）
- [ ] 没有提交 Key、Token、个人路径、真实笔记内容或完整诊断导出
- [ ] 如果有发布影响，已更新对应文档
