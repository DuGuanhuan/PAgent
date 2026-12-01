# 长任务 Agent 工作流

来源：[Anthropic — Effective harnesses for long-running agents](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents)，2025-11-26。

文章建议把首次环境准备与后续增量开发分开，用持久文件跨会话交接。这里的 initializer 是初始化阶段，不需要新建独立 Agent 服务。

| 方法 | 本仓库落地 |
| --- | --- |
| 首次会话准备环境 | init.sh、本文和 AGENTS.md；后续直接复用 |
| 结构化功能验收 | feature_list.json，从 README 已有用户流程提取，不凭空扩充产品需求 |
| 一次推进一个功能 | AGENTS.md 规定按可独立验收的条目推进 |
| 开工先验证基线 | npm run check、npm run smoke，再对目标流程做浏览器检查 |
| 验证后才能宣布通过 | passes 默认 false；全步骤验收后填写证据 |
| 跨会话交接 | agent-progress.md，配合可用时的 Git diff/历史 |

`passes: false` 表示尚未完成本清单的验收，不等于确认功能有缺陷。现有功能不会因为 README 描述了就自动标为通过。

## 开发循环

阅读交接 → 检查基线 → 选择一个条目 → 实现 → API/浏览器验证 → 更新证据与交接 → 继续下一个条目。

`npm run smoke` 会启动真正的服务和后台进程，检查静态资源、收藏提议确认、重启后的持久化和到期任务执行。使用临时数据库，不加载 .env，不访问远程模型。它不验证 Three.js 渲染、点击交互、远程模型或公开目录。UI 验收使用 `./init.sh` 启动，按 feature_list.json 的步骤操作；需要写入数据时指定临时 HABITAT_DB，避免污染个人收藏。

仓库当前没有 Git 元数据，因此不自动创建初始提交；后续启用版本管理后，用小步提交保留恢复点。这套机制面向开发本仓库的 Agent；worker.mjs 的产品后台调度不因此改造成通用编码 Agent。
