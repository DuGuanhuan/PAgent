# Habitat 的任务执行器选型

调研日期 2026-12-01。范围是 Habitat 产品里的任务执行，覆盖公开资料调研、指定文件处理和指定代码库修改。现有的 Node.js/SQLite 继续保存任务、审批、结果和信箱；本次没有安装或接入任何候选。依据为上游官方文档、npm 包元数据和本机已安装 Hermes 的路由源码。

## 建议

先选 **Pi + 已有 DeepSeek 模型** 跑一个公开资料调研任务。使用 Pi SDK，把自定义工具限制在任务允许的资源中，在独立 Node 子进程运行。Habitat 保留任务状态和权限。更看重开箱即用的搜索、消息渠道、技能和全天候助理时，改为优先验证最新版 Hermes。如果后续代码任务占多数，单独比较 Codex App Server 的沙箱、审批体验和模型效果。

| 候选 | 后台接入与执行生命周期 | 对 Habitat 的取舍 |
| --- | --- | --- |
| Pi | Node SDK 支持自定义工具、会话事件和 `session.abort()`；也有 JSONL RPC，支持发起、查询和中断。通过最终稳定事件判断完成，避免把重试前的结束当作成功。支持 DeepSeek provider。 | 最贴合当前 Node 服务与已有模型。Habitat 需要提供搜索工具、任务持久化、审批和进程级超时。Pi 的项目可信设置与工具白名单只能管理能力暴露，执行 Shell 时仍需要 OS 或容器隔离。[SDK](https://docs.pi.dev/latest/sdk) · [RPC](https://docs.pi.dev/latest/rpc) · [事件](https://docs.pi.dev/latest/json) · [Provider](https://docs.pi.dev/latest/providers) · [安全说明](https://docs.pi.dev/latest/security) |
| Hermes Agent | 当前官方 API 文档提供 Runs HTTP 接口，包括创建、状态、SSE、停止和待审批操作；内置或可配置终端、文件、搜索、记忆和技能。停止是协作式的，只有实际退出才是最终取消。 | 成品个人助理最强候选；若使用其 API，Habitat 应保留自己的任务和信箱，明确 Hermes 会话及记忆的边界，并给工具配置专用环境。搜索和模型要核对实际后端。已装版本的能力弱于当前上游文档，见下面的本机核对。[API Server](https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server) · [集成指南](https://hermes-agent.nousresearch.com/docs/developer-guide/programmatic-integration) |
| DeepSeek Harness | 有单任务 Headless 和 TypeScript SDK，SDK 使用 stdio JSON-RPC，可建会话、送入提示与订阅事件。当前服务端 README 明确列出没有每会话关闭、每提示取消及每提示最终结果。 | 适合复用现有 DeepSeek 模型做单任务试验。若采用一任务一进程，Habitat 需要自行管理进程、超时、取消与产物回收；目前优先级低于 Pi 和新版 Hermes。[Headless 文档](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/bundle/headless/README.md) · [SDK 服务端及限制](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/sdk/server/README.md#known-limitations-and-deferred-work) |
| Codex App Server | 有公开协议支持 threads、turns、事件、中断和审批，并有沙箱能力。 | 代码任务的强候选，尤其是用户要求审查 diff、运行测试并干预。接入时单独核对具体沙箱、模型和授权方案；本次没有测试用现有 DeepSeek 配置驱动 Codex。[OpenAI 平台说明](https://developers.openai.com/blog/codex-as-a-platform) |
| OpenCode | 当前官方文档同时提供 HTTP 客户端和内嵌 SDK，包括会话、事件订阅、工作树与可编程权限。 | 代码占比较高、希望保留模型选择时，可与 Codex 对照。锁定具体公开版本后验证实际终止执行的接口；取消事件订阅或 HTTP 请求和停止后端任务应分别测试。[SDK](https://opencode.ai/docs/build/sdk/) · [HTTP 客户端](https://opencode.ai/docs/build/client) · [权限](https://opencode.ai/docs/permissions) |

## 本机核对

- Habitat 运行在 Node **22.23.2**。npm 上的 `@earendil-works/pi-coding-agent@1.7.0` 要求 Node **>=22.19.0**，本机满足。如果把它加入仓库，需同步更新仓库当前声明的 Node 最低版本，或让执行器使用自己的运行时。官方 SDK 使用 Earendil 包名，旧的 `@mariozechner/pi-coding-agent` 是不同发行线。[Pi 官方仓库](https://github.com/earendil-works/pi) · [包信息](https://www.npmjs.com/package/@earendil-works/pi-coding-agent/v/1.7.0)
- npm 查询的 `@deepseek-ai/dsh@0.2.2-rc.5` 要求 Node **>=24.9.0**，使用这一 npm 发行版需单独提供运行时。此结论只适用于所查 npm 发行版，不用于推断桌面打包版。[包信息](https://www.npmjs.com/package/@deepseek-ai/dsh)
- 本机 Hermes 源码的 `pyproject.toml` 为 **0.10.0**；该 checkout 的 API 服务注册了 `POST /v1/runs` 和运行事件 SSE，未注册上游文档里的 `POST /v1/runs/{run_id}/stop`。没有启动本机 Gateway 或验证本机模型登录。复用 Hermes 前应先锁定计划使用的版本，再实际验证状态、停止与审批。
- Habitat 的 `npm run check`、`npm run smoke` 通过。此结果证明现有应用基线，不代表任一候选已经在 Habitat 跑通。

## 第一个验证任务

在工作台发起「从三个产品的官网整理可能适用于 Habitat 的书架交互，生成带来源的 Markdown」。Pi 只能使用显式注册的搜索、公开页面读取和产物写入工具，调用次数和超时由 Habitat 控制。产物写入任务输出目录。信箱展示摘要、来源和文件入口。

验收时至少对照一次成功、一次运行中取消、一次子进程异常退出。验证关掉网页后任务仍运行，取消后不会继续产出和发信，进程异常时能说明发生了什么。保留执行事件、产物路径及失败原因；不把会话历史误当作任务断点。Pi 的耐久运行另外有实验性 Pi Durable，首轮无需依赖它。[Pi Durable](https://earendil.com/posts/pi-durable/)

第二轮增加指定文件的只读输入与独立输出；第三轮再跑指定代码库。代码执行阶段用隔离环境限制文件和网络。工作树用于隔离修改，不提供操作系统权限边界。最终交付变更和测试结果，是否合并由 Habitat 的审批流程决定。
