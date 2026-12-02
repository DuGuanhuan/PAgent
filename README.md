# Habitat · Demo 01

Habitat 是一个个人 Agent。工作台用于委托任务、跟进执行、接收结果和继续追问。个人房间用 Three.js 陈列书影音，为 Agent 提供可选的个人背景。Node.js 提供本地 API，SQLite 保存数据。后台进程独立处理任务和主动建议。需要 Node.js 22.19 或更高版本。

```sh
npm install
npm start
```

打开 [Habitat](http://127.0.0.1:4173)，从工作台发出第一条委托。个人房间可从顶部导航进入。数据默认保存到 `data/habitat-demo.sqlite`。

## 体验顺序

1. 在工作台提问、开始调研或安排定时回顾。回到首页可在「正在进行」和「最近交付」查看进展与结果。进入「我的房间」后，可通过「布置房间」拖动家具、换主题、保存布局，并切换昼夜灯光。
2. 点房间里的书架、唱片架或电视柜。书架分层陈列，点击「摆放书籍」可拖动、跨层移动，或选中一本书后点空位。也可以用方向键移动，或把选中的书转成封面朝外。拖到另一本书的左缘可插入，相邻书会让出空间。位置和朝向会自动保存。平时点书可拿起并翻开阅读笔记。唱片可以抽出、翻面并放上虚拟唱机。电视柜用录像带陈列电影，插入后显示封面和观影票根。展开「收藏信息」可以编辑条目。点「请 AI 收藏」并描述作品，Agent 会查询公开目录并准备封面预览，确认后放进对应的收藏空间。
3. 为两项同类型、同分类的收藏评分 4 星以上，镜子里会生成待确认的偏好。修正后，在工作台问「你对我有什么了解？」。回答会链接引用的记录。问完一本书后可以继续问「它的作者是谁？」。追问引用当前仍有效的收藏。
4. 在镜子里添加「每月读完一本书」之类的目标，保留一项待读的收藏，在设置中启用主动建议。后台会用目标和收藏生成一封信，之后按设置的频率检查。
5. 在工作台创建收藏回顾任务，勾选授权并设置执行时间。关闭网页，等到计划时间再打开，查看信箱和执行记录。任务支持单次、重复和按间隔检查新增收藏。运行期间保留本机进程。查询公开目录或调用远程模型时需要网络。停止应用后，重新启动会处理已到期的任务。若要分别启动网页和调度进程，可在两个终端使用 `HABITAT_WEB_ONLY=1 npm start` 和 `npm run worker`。
6. 在设置中导出 JSON。资产、认知和布局分别保存，移除家具仍可用导航访问收藏。

## 导入豆瓣记录

在「工作台 → 个人资料与连接」点「用 AI 导入豆瓣」，或发一句「帮我把我的豆瓣书影音导入资料库」。Habitat 会打开 Google Chrome 的独立会话，读取当前账号的想读、在读、读过，想看、在看、看过，以及想听、在听、听过。首次使用或会话失效时，在打开的豆瓣窗口登录。需要安全验证时在豆瓣页面完成验证，任务会自动继续。默认启动方式需要保留后台 worker。

这句导入指令授权本次读取和写入本地收藏。工作台显示登录提示、列表读取进度和各类数量。Habitat 在读取完成后自动去重、导入，并在工作台和信箱报告结果。中断后可从工作台重试原来的范围。会话由本机独立 Chrome 配置保留，登录和验证码由豆瓣页面处理。导入同步保留个人星级、短评、原标记日期和可识别的豆瓣链接。封面随后由现有公开目录补齐，工作台会显示待查找和已补齐数量。

已有文件也可从「设置 → 个人数据 → 从文件导入豆瓣记录」导入，支持 JSON 或 UTF-8 CSV 明细文件，包括 AaronZ345/douban-cli 和 Douban Archive 的导出。确认前可以预览。如果是豆瓣个人信息 ZIP，请先解压并选择实际包含逐条书影音标记的文件。

## 用 Pi 调研公开资料

在工作台点「开始调研」，或直接输入「帮我调研……」。选择公开来源并确认授权。Pi 读取所选网页，用已配置的 DeepSeek 生成带来源的 Markdown。完成后从「最近交付」或信箱阅读、下载和追问。运行期间可以离开页面，或从工作台取消。

可从列表中选择公开来源，也可单独选一条收藏作为调研背景。授权后，选中收藏的标题、创作者和最多 1200 字的笔记会连同问题、网页内容发送给模型。追问时将相应报告内容作为上下文。报告随个人数据导出保存，调研失败时可在工作台重新发起。

## 配置第三方连接器

打开「工作台 → 个人资料与连接 → 管理连接器」或「设置 → 管理连接」。支持快捷授权的服务会直接打开服务方页面，授权后返回 Habitat 并显示「已连接」。取消授权不创建连接。

- Notion：直接点「连接 Notion」。Habitat 使用 Notion 官方 MCP 的动态客户端注册，自动准备 OAuth，并在授权回调后验证连接。内部集成令牌移至「高级设置」。[Notion 官方说明](https://developers.notion.com/guides/mcp/get-started-with-mcp)
- Gmail：部署方先在 Google Cloud 启用 Gmail API，创建 Web 应用 OAuth 客户端，并登记 Habitat 的精确回调地址，例如 `http://127.0.0.1:4173/api/connectors/google/callback`。把客户端信息填入 `.env` 的 `HABITAT_GMAIL_CLIENT_ID` 和 `HABITAT_GMAIL_CLIENT_SECRET`，重启后用户可直接点「连接 Gmail」。也可在「高级设置」保存本机 OAuth 客户端。若 Gmail 同意屏幕处于测试状态，需要将使用者加入测试用户。当前只请求 Gmail 元数据权限。[Google 官方说明](https://developers.google.com/workspace/gmail/api/auth/web-server)
- 自定义 MCP：填写 Streamable HTTP 地址及可选的 Bearer Token。支持远程 HTTPS 和本机回环 HTTP。验证会握手并列出服务声明的工具。仅支持无认证或预先取得的 Token。[MCP 客户端文档](https://ts.sdk.modelcontextprotocol.io/client)

连接配置和凭据单独保存于本机。个人数据导出不包含连接器凭据。断开会移除 Habitat 保存的凭据。如需撤销第三方授权，也可以在服务侧撤销。连接器当前用于配置和验证，已连接的服务还不会自动交给 Agent 使用。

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

封面查询仅把作品名称发给公开目录。书籍封面和专辑封套来自公开目录，电影海报也可来自维基百科。搜到同名作品时可以选择候选，找不到时可以先收藏。来源包括 [Open Library](https://openlibrary.org/dev/docs/api/search)、[Apple iTunes Search](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI/) 和 [Wikimedia REST API](https://www.mediawiki.org/wiki/Wikimedia_REST_API)。

## Agent 开发与交接

按 [AGENTS.md](AGENTS.md) 开始工作，读取 [验收清单](feature_list.json) 和 [交接记录](agent-progress.md)。运行 `./init.sh` 启动应用；`npm run check` 检查语法和验收契约，`npm run smoke` 用临时数据库验证 API、持久化和后台任务，不会读写默认数据库或调用模型。UI 功能仍需真实浏览器验收，不能仅凭 API 通过就标记完成。

具体方法及来源见 [长任务 Agent 工作流](docs/agent-harness.md)。
