# Habitat · Demo 01

Habitat 是一个以房间为入口的个人收藏和 Agent 工作台。房间使用 Three.js 实时渲染，收藏界面使用原生 Web。Node.js 提供本地 API，SQLite 保存数据。后台进程独立处理任务和主动建议。需要 Node.js 22.13 或更高版本。

```sh
npm install
npm start
```

打开 [Habitat](http://127.0.0.1:4173)。首次打开是空房间，添加的收藏和认知才会参与回答。数据默认保存到 `data/habitat-demo.sqlite`。

## 体验顺序

1. 点击「布置房间」，拖动家具热点、换主题或隐藏家具，并保存布局。家具也可以用方向键移动。可在白天和夜间灯光间切换。
2. 在书架或唱片架录入自己的收藏，或在工作台说「收藏一本书《三体》，作者：刘慈欣，分类：科幻，评分：5」，再去信箱确认。确认前可以编辑或拒绝。填写名称后，可以按需查询公开资料，查询只提交名称。书架按收藏生成书脊，有页数时用页数决定厚度。唱片可抽取、翻面，也可放上虚拟唱机查看；当前唱机只用于展示。
3. 为两项同类型、同分类的收藏评分 4 星以上，镜子里会生成待确认的偏好。修正后，在工作台问「你对我有什么了解？」。回答会链接引用的记录。问完一本书后可以继续问「它的作者是谁？」。追问引用当前仍有效的收藏。
4. 在镜子里添加「每月读完一本书」之类的目标，保留一项待读的收藏，在设置中启用主动建议。后台会用目标和收藏生成一封信，之后按设置的频率检查。
5. 在工作台创建收藏回顾任务，勾选授权并设置执行时间。关闭网页，等到计划时间再打开，查看信箱和执行记录。任务支持单次、重复和按间隔检查新增收藏。运行期间保留本机进程。查询公开目录或调用远程模型时需要网络。停止应用后，重新启动会处理已到期的任务。若要分别启动网页和调度进程，可在两个终端使用 `HABITAT_WEB_ONLY=1 npm start` 和 `npm run worker`。
6. 在设置中导出 JSON。资产、认知和布局分别保存，移除家具仍可用导航访问收藏。

## 接入已有的模型 API

工作台支持 OpenAI 兼容的 Chat Completions API。使用服务商给出的 Base URL，通常以 `/v1` 结尾。本地创建 `.env` 并填写配置。

```dotenv
HABITAT_MODEL_BASE_URL=https://your-provider.example/v1
HABITAT_MODEL=your-model-name
HABITAT_MODEL_API_KEY=your-local-key
```

```sh
npm start
```

重启 Habitat 后打开「设置 → 模型 API → 测试连接」。测试只发送一条固定消息。正常对话由模型回答，空房间里也能正常问候和提问。工作台会把当前问题和与之相关的收藏、认知片段发给模型。模型也能把「把迈尔斯戴维斯的 Kind of Blue 加到唱片架」之类的请求整理成待确认草稿，这一步只发送当条消息。资产写入仍需通过信箱确认，后台任务按授权使用本地数据。未配置模型时，工作台使用基于个人记录的规则回答。模型请求失败时，界面会注明并提供本地回答。数据导出不包含密钥。

公开目录使用 [Open Library](https://openlibrary.org/dev/docs/api/search) 和 [Apple iTunes Search](https://performance-partners.apple.com/search-api)。目录结果因地区和版本而异，封面也支持手动填入 HTTPS 图片地址。

## Agent 开发与交接

按 [AGENTS.md](AGENTS.md) 开始工作，读取 [验收清单](feature_list.json) 和 [交接记录](agent-progress.md)。运行 `./init.sh` 启动应用；`npm run check` 检查语法和验收契约，`npm run smoke` 用临时数据库验证 API、持久化和后台任务，不会读写默认数据库或调用模型。UI 功能仍需真实浏览器验收，不能仅凭 API 通过就标记完成。

具体方法及来源见 [长任务 Agent 工作流](docs/agent-harness.md)。
