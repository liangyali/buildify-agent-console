# Agent Console

Local AG-UI → ACP bridge and dashboard for coding agents.

本地 AG-UI → ACP 代理与管理台，用来在本机统一接入编码 Agent。

[English](#english) · [中文](#中文) · [MIT](LICENSE)

---

## English

### What it is

Agent Console runs on your machine and connects three layers:

1. **Callers** — the web dashboard, local apps, or `curl` — speak **AG-UI** over HTTP.
2. **Agent Console** stores agents, providers, skills, MCP servers, API keys, and chat history.
3. **Local engine CLIs** — Codex, Claude Code, Qwen Code, Copilot, and others — run over **ACP** stdio and talk to models.

Use it to manage several coding agents in one place, reuse model providers, and expose a single local API. It is a local control plane. It does not sandbox engines or replace each CLI’s own login and permissions.

Default URL: [http://127.0.0.1:8787/](http://127.0.0.1:8787/)

### Architecture

```text
Browser dashboard / local apps / curl
                │
                ▼
        AG-UI HTTP + SSE
     /ag-ui  /ag-ui/options  /ag-ui/cancel
                │
                ▼
     Agent Console  (cli.js · server.js)
     ├─ Dashboard UI          public/ + ui/
     ├─ Admin auth & API keys src/studio/access.js
     ├─ Agents, providers     registry.json
     ├─ Skills, MCP, files    src/studio/
     └─ SQLite history        history.sqlite
                │
                ▼
        ACP session per thread
           src/bridge/acp.js
                │
                ▼
     Local engine CLI  (ACP stdio)
     Codex · Claude · Qwen · Copilot · Cursor · …
                │
                ▼
     Model provider
     CLI login, or an Agent Console provider (Chat / Responses / Anthropic / Gemini / DeepSeek)
```

| Layer | Role |
| --- | --- |
| Dashboard | Create agents, bind models, debug chats, issue API keys |
| AG-UI API | One HTTP entry for listing agents and running turns |
| ACP bridge | Starts the chosen CLI, streams text, tools, plans, and permission requests |
| Engines | Installed separately; Agent Console only detects and launches them |
| Data directory | Config, encrypted credentials, skills, history, logs, and the instance lock |

A saved Agent is selected with `forwardedProps.agentId`. Direct engine calls use `forwardedProps.agent`, for example `"codex"` or `"qwen"`. The same `threadId` continues a live ACP session. `historyId` writes later replies back to the same stored chat after the process has been released.

### Requirements

- macOS or Windows
- Node.js 22.13+ and npm
- Engine CLIs installed and signed in with the same OS account that runs Agent Console

The npm package includes the dashboard, MCP probe, Skill reader, file extractors, and the Pi ACP adapter. Engines are not bundled.

### Quick start

Install globally with npm:

```sh
npm install -g buildify-agent-console
buildify-agent-console start
```

For offline installation, run these commands from the directory containing the tarball:

```sh
# macOS
npm install -g --offline ./buildify-agent-console-1.0.1.tgz
buildify-agent-console start

# Windows PowerShell
npm.cmd install -g --offline .\buildify-agent-console-1.0.1.tgz
buildify-agent-console.cmd start
```

Open the printed URL, create the local administrator account, then:

1. Open **Engines** and confirm the CLIs Agent Console can find.
2. Optionally add a **Provider** with protocol, base URL, and API key.
3. Create an **Agent**, choose an engine and model, then use **Debug**.
4. Open **API access**, create a key, and call `POST /ag-ui`.

```sh
buildify-agent-console status
buildify-agent-console engines
buildify-agent-console restart
buildify-agent-console stop
```

To run without installing globally, use `npx --yes buildify-agent-console start`. On Windows PowerShell, use the `.cmd` shims if script execution is restricted.

The background process belongs to the current user. It is not a system service and does not start again after reboot. It listens on `127.0.0.1` by default. Set `HOST=0.0.0.0` or pass `--host 0.0.0.0` to accept connections from the LAN or WAN.

| Command | Purpose |
| --- | --- |
| `start` | Start in the background; a second call shows the existing instance |
| `run` | Run in the foreground until Ctrl+C |
| `status --json` | PID, URL, start time, workspace, and data directory |
| `logs` | Last 80 log lines, up to 128 KiB |
| `restart` | Stop sessions and reload configuration |
| `stop` | Stop the service; keep config, skills, and history |
| `engines` | Check local engine commands without sending a model prompt |

```sh
buildify-agent-console start --port 8899 --cwd "/path/to/project"
buildify-agent-console start --host 0.0.0.0
buildify-agent-console --help --lang en
```

CLI help defaults to English. Pass `--lang zh-CN` for Chinese help. Other CLI messages still default to Chinese unless `AGENT_STUDIO_LANG=en` or `--lang en` is set. The dashboard language can be switched on the login page and in the header.

### Dashboard workflow

1. **Skills** — write Markdown, import a file, or upload a ZIP / `.skill` package.
2. **MCP** — add a trusted HTTP server, or pick a stdio command from the local allowlist.
3. **Agents** — choose an engine, read models, set the prompt, skills, MCP servers, and working directory.
4. **Debug** — send a turn, approve tool requests, and continue from history.
5. **API access** — create a key for one agent or for all agents and engines.

Enabled only means the agent ID can be called. Model access still depends on the CLI account or the bound provider. Prompts and skills are sent with each user turn; they are not a separate system channel. Do not put secrets in prompts.

Each agent can use its own working directory. Leave it empty to use `AGENT_CWD`, or the service start directory. External callers cannot override that directory.

### Call the API

Create a key in **API access**. The full value is shown once. Send it as `Authorization: Bearer <key>` or `X-API-Key`. Do not send both.

```sh
export BRIDGE_TOKEN=your-agent-console-key

curl -sS -H "Authorization: Bearer $BRIDGE_TOKEN" \
  http://127.0.0.1:8787/api/agents

curl -N -H "Authorization: Bearer $BRIDGE_TOKEN" \
  -H 'Content-Type: application/json' \
  http://127.0.0.1:8787/ag-ui \
  -d '{"threadId":"demo","runId":"r1","messages":[{"id":"u1","role":"user","content":"Introduce yourself"}],"forwardedProps":{"agentId":"agt_codex"}}'
```

| Path | Purpose |
| --- | --- |
| `GET /api/agents` | Enabled agent names and IDs |
| `POST /ag-ui/options` | Create or inspect a thread and read model options |
| `POST /ag-ui` | Run one turn; read SSE until `RUN_FINISHED` or `RUN_ERROR` |
| `POST /ag-ui/cancel` | Cancel the turn and release the thread |
| `POST /ag-ui/permissions` | Answer a tool confirmation when the key allows it |

`agentId` cannot be mixed with other `forwardedProps` fields. Direct engine calls pass `"agent":"codex"` and may also pass `model`, `reasoning_effort`, or Codex `collaboration_mode`. Legacy paths such as `/ag-ui/codex` still work.

Change `runId` every turn and keep `threadId` to continue. After the ACP process exits, pass the stored `historyId` as well if later replies should stay in the same chat. The response header `X-Session-Id` is that history ID.

External calls deny ACP permission requests by default. `"permissionMode":"ask"` requires the key’s tool-confirmation permission. `"allow"` requires the key’s auto-approve permission and only selects `allow_once`. Do not auto-approve tool requests in your own client.

Logged-in API docs: [http://127.0.0.1:8787/#/docs](http://127.0.0.1:8787/#/docs)

### Engines and providers

Agent Console detects commands; it does not install them. After installing a CLI, click **Check again** and **Test connection**. Connection tests create an empty ACP session and do not prove that the model can generate.

| Engine | `agent` | Launch | Path override | Provider protocols |
| --- | --- | --- | --- | --- |
| Codex | `codex` | `codex-acp` | `CODEX_ACP` | Responses; Chat via a local loopback bridge |
| Claude Code | `claude` | `claude-agent-acp` | `CLAUDE_ACP` | Anthropic |
| OpenCode | `opencode` | `opencode acp` | `OPENCODE_BIN` | Chat, Responses, Anthropic |
| Pi Agent | `piagent` / `pi` | project `pi-acp` or `pi-acp` | `PI_ACP` | Chat, Responses, Anthropic |
| DSH | `dsh` | `dsh acp --patch …` | `DSH_BIN` | DeepSeek, Chat, Responses, Anthropic |
| Qwen Code | `qwen` | `qwen --acp` | `QWEN_BIN` | Chat |
| Kimi Code | `kimi` | `kimi acp` | `KIMI_BIN` | Chat, Responses, Anthropic |
| Qoder | `qoder` / `qcoder` | `qoder --acp` | `QODER_BIN` | Chat, Responses, Anthropic |
| WorkBuddy | `workbuddy` | `codebuddy --acp` | `WORKBUDDY_BIN` | Chat, Responses |
| Grok Build | `grok` | `grok agent stdio` | `GROK_BIN` | Chat, Responses, Anthropic |
| TRAE CLI | `trae` | `traecli acp serve` | `TRAE_BIN` | Chat, Responses, Anthropic |
| Gemini CLI | `gemini` | `gemini --acp` | `GEMINI_BIN` | Gemini |
| GitHub Copilot | `copilot` | `copilot --acp --stdio` | `COPILOT_BIN` | Chat, Anthropic |
| Cursor | `cursor` | `cursor-agent --trust acp` | `CURSOR_BIN` | CLI account models only |

Install examples:

```sh
npm install -g @agentclientprotocol/codex-acp
npm install -g @deepseek-ai/dsh
npm install -g @qwen-code/qwen-code
npm install -g @github/copilot
```

Bind a provider when several agents should share one model endpoint. Keep using the engine’s own CLI login when no provider is selected. Cursor does not accept a custom provider URL or key.

OpenAI-style providers usually need a base URL that includes `/v1`. Anthropic and Gemini use the service root. Keys are encrypted at rest. Child processes receive the key for that session. Only connect trusted CLIs, directories, and providers.

**Model requests bypass proxy** (`modelDirect`) adds the provider host to that engine’s `NO_PROXY`. It does not change system proxy settings.

### Data, configuration, and security

- npm installs use `~/.agent-studio` (`%USERPROFILE%\.agent-studio` on Windows).
- Source `npm start` uses the project `.agent-studio` directory and the repo-root `.env`.
- One writer per data directory. Custom directories need the same `--data-dir` on every command.
- Put `BRIDGE_TOKEN`, `STUDIO_TOKEN`, `PORT`, `HOST`, `AGENT_CWD`, and engine paths in the data-directory `.env`. Restart after changes. Process environment wins over `.env`. `HOST` defaults to `127.0.0.1`; `0.0.0.0` listens on every interface.
- Optional `commands.json` in the data directory registers trusted stdio MCP commands. The browser can only pick registered names.

The default bind is loopback only. Agent Console is not a multi-tenant sandbox. Engines can still read files, run commands, and send prompts, attachments, and tool output to the selected model. Use `HOST=0.0.0.0` only on a trusted network, and do not expose the port to the public internet. Do not commit `.env`, `credentials.key`, `access.json`, or `registry.json`.

Upgrading: `stop`, install the new package, then `start`. Uninstalling the npm package does not delete user data.

To reuse source-mode data after switching to the npm CLI:

```sh
buildify-agent-console start --data-dir ./.agent-studio --cwd . --port 8788
```

### Skills, files, and history

Skill packages need one UTF-8 `SKILL.md`. Upload limit is 8 MiB; extracted size is 16 MiB and 200 files. Agent Console stores packages under the data directory and passes the skill text plus package path to the engine. It does not install package dependencies or run scripts.

Chat accepts images, audio, and files. PDF, DOCX, and XLSX are converted to text; other binary files are stored and described to the model. History is stored in local SQLite as plaintext. Do not paste secrets into messages.

### Develop from source

```sh
npm ci
npm --prefix ui ci
npm run check
npm start
```

`npm run check` only opens empty sessions. After UI changes:

```sh
npm --prefix ui run build
npm test
```

Do not edit `public/studio.js` or `public/studio.css` by hand. New UI copy uses `tr('中文原文')` and a matching key in `ui/src/i18n/en.json`.

| Path | Role |
| --- | --- |
| `cli.js`, `server.js`, `config.js` | CLI, HTTP entry, engine launch table |
| `src/runtime/` | Background service, engine detection, provider injection |
| `src/bridge/` | ACP sessions, SSE events, permissions, usage, diagnostics |
| `src/studio/` | Accounts, registry, credentials, history, skills, MCP, files |
| `ui/src/` | Dashboard |
| `adapters/` | File, MCP, Pi, and Skill helpers |
| `tests/`, `fixtures/` | Automated tests and a fake ACP engine |

Release preflight, which does not publish:

```sh
npm run release:check
```

### Publish from GitHub Actions

Configure npm trusted publishing for `liangyali/buildify-agent-console`, workflow `cli.yml`, with direct publishing enabled. No npm token is stored in GitHub. Once the package exists and trust is configured, push a stable tag matching the version on main (for example, `v1.0.2` for `1.0.2`). All four macOS and Windows checks must pass before Actions publishes the tested archive. Branch pushes, pull requests and manual runs only verify.

### Troubleshooting

- **Engine missing after install** — restart Agent Console so it picks up PATH or `.env` changes.
- **`ENGINE_UNAVAILABLE`** — install the CLI or set the matching `*_BIN` path.
- **`ACP_AUTH_REQUIRED`** — sign in with that engine’s CLI, or check the bound provider key.
- **Model not confirmed** — the CLI did not accept the selected provider model; check protocol, model ID, and CLI version.
- **Copilot exits immediately** — update Agent Console; Copilot BYOK config must use array `providers` and `models`.
- **Cursor workspace trust** — current Agent Console starts Cursor with `--trust` for the agent working directory. Older builds need an interactive trust decision in that directory.
- **OpenCode hangs with a working model list** — check the system proxy; `modelDirect` can help on networks that allow direct access.
- **DSH MCP fails only at session start** — the DSH child process may be using `HTTP_PROXY`; enable direct MCP access for that server if the network allows it.

### License

This project is released under the [MIT License](LICENSE). Third-party engine CLIs, model providers, and bundled icon assets keep their own licenses.

---

## 中文

### 作用

Agent Console 在本机把三层接在一起：

1. **调用方**：管理台、本地应用或 `curl`，通过 HTTP 使用 **AG-UI**。
2. **Agent Console**：保存 Agent、服务商、Skill、MCP、API 密钥和会话历史。
3. **本机引擎 CLI**：Codex、Claude Code、Qwen Code、Copilot 等，通过 **ACP** 标准输入输出运行，并访问模型。

它用来在一个管理台里维护多个编码 Agent、复用模型服务商，并提供统一的本地 API。它是本地控制面，不提供引擎沙箱，也不替代各 CLI 自己的登录和权限。

默认地址：[http://127.0.0.1:8787/](http://127.0.0.1:8787/)

### 架构

```text
浏览器管理台 / 本地应用 / curl
                │
                ▼
        AG-UI HTTP + SSE
     /ag-ui  /ag-ui/options  /ag-ui/cancel
                │
                ▼
     Agent Console  (cli.js · server.js)
     ├─ 管理台界面            public/ + ui/
     ├─ 管理员登录与 API 密钥  src/studio/access.js
     ├─ Agent 与服务商配置     registry.json
     ├─ Skill、MCP、附件       src/studio/
     └─ SQLite 历史            history.sqlite
                │
                ▼
        每个线程一个 ACP 会话
           src/bridge/acp.js
                │
                ▼
     本机引擎 CLI（ACP stdio）
     Codex · Claude · Qwen · Copilot · Cursor · …
                │
                ▼
     模型服务
     CLI 自身登录，或管理台中的服务商
     Chat / Responses / Anthropic / Gemini / DeepSeek
```

| 层次 | 职责 |
| --- | --- |
| 管理台 | 创建 Agent、绑定模型、调试对话、签发 API 密钥 |
| AG-UI API | 统一列出 Agent、发起一轮对话 |
| ACP 桥 | 启动对应 CLI，转发文本、工具、计划和权限请求 |
| 引擎 | 需单独安装；Agent Console 只负责检测和拉起 |
| 数据目录 | 配置、加密凭证、Skill、历史、日志和实例锁 |

已保存的 Agent 用 `forwardedProps.agentId` 调用。直接指定引擎时使用 `forwardedProps.agent`，例如 `"codex"` 或 `"qwen"`。相同 `threadId` 续用仍存活的 ACP 会话。进程释放后，再传 `historyId` 可把后续回复写回同一条历史。

### 环境要求

- macOS 或 Windows
- Node.js 22.13+ 和 npm
- 引擎 CLI 已安装，并用运行 Agent Console 的同一系统账号登录

npm 包包含管理台、MCP 探测、Skill 解析、文件提取和 Pi ACP 适配器。引擎不随包安装。

### 快速开始

使用 npm 全局安装：

```sh
npm install -g buildify-agent-console
buildify-agent-console start
```

离线安装时，在安装包所在目录执行：

```sh
# macOS
npm install -g --offline ./buildify-agent-console-1.0.1.tgz
buildify-agent-console start

# Windows PowerShell
npm.cmd install -g --offline .\buildify-agent-console-1.0.1.tgz
buildify-agent-console.cmd start
```

打开命令输出的地址，创建本机管理员，然后：

1. 打开 **引擎管理**，确认 Agent Console 能找到的 CLI。
2. 如需复用模型，在 **模型服务商** 中填写协议、Base URL 和密钥。
3. 新建 **Agent**，选择引擎和模型，再用 **调试** 验证回复。
4. 打开 **API 接入** 创建密钥，调用 `POST /ag-ui`。

```sh
buildify-agent-console status
buildify-agent-console engines
buildify-agent-console restart
buildify-agent-console stop
```

无需全局安装也可以运行 `npx --yes buildify-agent-console start`。Windows PowerShell 若限制脚本执行，请使用 `.cmd` 命令。

后台进程由当前用户运行，不是系统服务，重启电脑后不会自动启动。默认只监听 `127.0.0.1`。设置 `HOST=0.0.0.0` 或使用 `--host 0.0.0.0` 后，局域网和外网都可以连接。

| 命令 | 功能 |
| --- | --- |
| `start` | 后台启动；重复调用显示已有实例 |
| `run` | 前台运行，Ctrl+C 停止 |
| `status --json` | PID、地址、启动时间、工作目录和数据目录 |
| `logs` | 最近 80 行日志，最多 128 KiB |
| `restart` | 结束当前会话并重新加载配置 |
| `stop` | 停止服务，保留配置、Skill 和历史 |
| `engines` | 检查本机引擎命令，不发送模型消息 |

```sh
buildify-agent-console start --port 8899 --cwd "/path/to/project"
buildify-agent-console start --host 0.0.0.0
buildify-agent-console --help --lang zh-CN
```

命令行帮助默认英文。需要中文帮助时传入 `--lang zh-CN`。其他命令行提示仍默认中文，可设置 `AGENT_STUDIO_LANG=en` 或传入 `--lang en`。管理台可在登录页和顶部切换简体中文或 English。

### 管理台用法

1. **Skill 库**：编写 Markdown、导入文件，或上传 ZIP / `.skill` 包。
2. **MCP 服务**：添加可信 HTTP 服务，或从本机命令白名单选择 stdio 服务。
3. **Agent 管理**：选择引擎、读取模型、填写提示词，并勾选 Skill、MCP 和工作目录。
4. **调试**：发送一轮对话，确认工具请求，并从历史继续提问。
5. **API 接入**：为单个 Agent，或全部 Agent 和引擎创建密钥。

「已启用」只表示允许按 ID 调用。模型能否生成，仍取决于 CLI 账号或绑定的服务商。提示词和 Skill 随每轮用户文本提交，不是独立的系统指令通道。不要把密钥写进提示词。

每个 Agent 可设置自己的工作目录。留空则使用 `AGENT_CWD`，未设置时使用服务启动目录。外部调用不能覆盖该目录。

### 调用 API

在 **API 接入** 创建密钥。完整值只显示一次。请求头使用 `Authorization: Bearer <密钥>` 或 `X-API-Key`，不要同时发送。

```sh
export BRIDGE_TOKEN=你的-agent-console-密钥

curl -sS -H "Authorization: Bearer $BRIDGE_TOKEN" \
  http://127.0.0.1:8787/api/agents

curl -N -H "Authorization: Bearer $BRIDGE_TOKEN" \
  -H 'Content-Type: application/json' \
  http://127.0.0.1:8787/ag-ui \
  -d '{"threadId":"demo","runId":"r1","messages":[{"id":"u1","role":"user","content":"介绍你的职责"}],"forwardedProps":{"agentId":"agt_codex"}}'
```

| 路径 | 用途 |
| --- | --- |
| `GET /api/agents` | 已启用的 Agent 名称和 ID |
| `POST /ag-ui/options` | 创建或查询线程，读取模型选项 |
| `POST /ag-ui` | 发起一轮对话，读取 SSE 直到 `RUN_FINISHED` 或 `RUN_ERROR` |
| `POST /ag-ui/cancel` | 取消当前任务并释放线程 |
| `POST /ag-ui/permissions` | 在密钥允许时回复工具确认 |

`agentId` 不能与其他 `forwardedProps` 字段混用。直接调引擎时传 `"agent":"codex"`，也可传 `model`、`reasoning_effort`，以及 Codex 的 `collaboration_mode`。旧路径如 `/ag-ui/codex` 仍可用。

每轮更换 `runId`，沿用 `threadId` 续聊。ACP 进程结束后，如果后续回复要写回同一条历史，再传入已保存的 `historyId`。响应头 `X-Session-Id` 就是这条历史 ID。

外部调用默认拒绝 ACP 权限请求。`"permissionMode":"ask"` 需要密钥开启工具确认权限。`"allow"` 需要密钥开启自动授权，并且只选择 `allow_once`。请勿在自己的客户端里自动同意工具请求。

登录后的接口文档：[http://127.0.0.1:8787/#/docs](http://127.0.0.1:8787/#/docs)

### 引擎与服务商

Agent Console 只检测命令，不会自动安装。装好 CLI 后，点击 **重新检测** 和 **测试连接**。连接测试只创建空 ACP 会话，不能证明模型可以生成。

| 引擎 | `agent` | 启动命令 | 路径覆盖 | 可绑定协议 |
| --- | --- | --- | --- | --- |
| Codex | `codex` | `codex-acp` | `CODEX_ACP` | Responses；Chat 经本机回环转换 |
| Claude Code | `claude` | `claude-agent-acp` | `CLAUDE_ACP` | Anthropic |
| OpenCode | `opencode` | `opencode acp` | `OPENCODE_BIN` | Chat、Responses、Anthropic |
| Pi Agent | `piagent` / `pi` | 项目内 `pi-acp` 或 `pi-acp` | `PI_ACP` | Chat、Responses、Anthropic |
| DSH | `dsh` | `dsh acp --patch …` | `DSH_BIN` | DeepSeek、Chat、Responses、Anthropic |
| Qwen Code | `qwen` | `qwen --acp` | `QWEN_BIN` | Chat |
| Kimi Code | `kimi` | `kimi acp` | `KIMI_BIN` | Chat、Responses、Anthropic |
| Qoder | `qoder` / `qcoder` | `qoder --acp` | `QODER_BIN` | Chat、Responses、Anthropic |
| WorkBuddy | `workbuddy` | `codebuddy --acp` | `WORKBUDDY_BIN` | Chat、Responses |
| Grok Build | `grok` | `grok agent stdio` | `GROK_BIN` | Chat、Responses、Anthropic |
| TRAE CLI | `trae` | `traecli acp serve` | `TRAE_BIN` | Chat、Responses、Anthropic |
| Gemini CLI | `gemini` | `gemini --acp` | `GEMINI_BIN` | Gemini |
| GitHub Copilot | `copilot` | `copilot --acp --stdio` | `COPILOT_BIN` | Chat、Anthropic |
| Cursor | `cursor` | `cursor-agent --trust acp` | `CURSOR_BIN` | 仅沿用 CLI 账号模型 |

安装示例：

```sh
npm install -g @agentclientprotocol/codex-acp
npm install -g @deepseek-ai/dsh
npm install -g @qwen-code/qwen-code
npm install -g @github/copilot
```

多个 Agent 要共用同一模型地址时，先创建服务商再绑定。未选择服务商时，继续使用引擎自己的 CLI 登录。Cursor 不接受自定义服务商地址和密钥。

OpenAI 风格服务商通常填写包含 `/v1` 的前缀。Anthropic 和 Gemini 填写服务根地址。密钥加密保存，子进程只在对应会话中接收密钥。只连接可信的 CLI、目录和服务商。

**模型请求绕过代理**（`modelDirect`）会把服务商主机追加到该引擎的 `NO_PROXY`，不改系统代理。

### 数据、配置与安全

- npm 安装默认使用 `~/.agent-studio`，Windows 为 `%USERPROFILE%\.agent-studio`。
- 源码 `npm start` 使用项目下的 `.agent-studio` 和仓库根目录 `.env`。
- 每个数据目录只允许一个写入实例。自定义目录时，所有命令都要带相同的 `--data-dir`。
- 在数据目录 `.env` 中设置 `BRIDGE_TOKEN`、`STUDIO_TOKEN`、`PORT`、`HOST`、`AGENT_CWD` 和引擎路径。修改后重启。系统环境变量优先于 `.env`。`HOST` 默认是 `127.0.0.1`；设为 `0.0.0.0` 会监听所有网卡。
- 数据目录中的可选 `commands.json` 登记可信 stdio MCP 命令。浏览器只能选择已登记的名称。

默认只监听回环地址，不提供多租户沙箱。引擎仍可能读文件、执行命令，并把提示词、附件和工具输出发给所选模型。只在可信网络使用 `HOST=0.0.0.0`，不要把端口暴露到公网。不要提交 `.env`、`credentials.key`、`access.json` 或 `registry.json`。

升级时先 `stop`，安装新包后再 `start`。卸载 npm 包不会删除用户数据。

从源码模式切到 npm CLI 并沿用原数据：

```sh
buildify-agent-console start --data-dir ./.agent-studio --cwd . --port 8788
```

### Skill、附件与历史

Skill 包需要一份 UTF-8 `SKILL.md`。上传上限 8 MiB，解压后最多 16 MiB、200 个文件。Agent Console 把包装在数据目录，并把正文和包路径传给引擎。不会安装依赖，也不会执行脚本。

对话支持图片、音频和文件。PDF、DOCX、XLSX 会提取文字；其他二进制文件会保存，并告知模型无法提取文字。历史以明文写入本机 SQLite。不要在消息中粘贴秘密。

### 从源码开发

```sh
npm ci
npm --prefix ui ci
npm run check
npm start
```

`npm run check` 只创建空会话。修改 UI 后执行：

```sh
npm --prefix ui run build
npm test
```

不要直接编辑 `public/studio.js` 或 `public/studio.css`。新增界面文案使用 `tr('中文原文')`，并在 `ui/src/i18n/en.json` 补充译文。

| 路径 | 职责 |
| --- | --- |
| `cli.js`、`server.js`、`config.js` | 命令行、HTTP 入口、引擎启动表 |
| `src/runtime/` | 后台服务、引擎检测、服务商注入 |
| `src/bridge/` | ACP 会话、SSE 事件、权限、用量和诊断 |
| `src/studio/` | 账号、配置、凭证、历史、Skill、MCP、附件 |
| `ui/src/` | 管理台 |
| `adapters/` | 文件、MCP、Pi 和 Skill 辅助模块 |
| `tests/`、`fixtures/` | 自动化测试和模拟 ACP 引擎 |

发布预检不会上传：

```sh
npm run release:check
```

### 用 GitHub Actions 发布

在 npm 为 `liangyali/buildify-agent-console` 的 `cli.yml` 配置可信发布并允许直接发布。GitHub 无需保存 npm 令牌。首次发布和授权完成后，推送与 main 上包版本一致的稳定版标签（如版本 `1.0.2` 对应 `v1.0.2`）。macOS 和 Windows 的四组检查全部通过后，Actions 才会发布已测试的安装包。普通分支推送、PR 和手动运行只做验证。

### 排查

- **安装后仍显示引擎缺失**：重启 Agent Console，让它重新读取 PATH 或 `.env`。
- **`ENGINE_UNAVAILABLE`**：安装对应 CLI，或设置匹配的 `*_BIN` 路径。
- **`ACP_AUTH_REQUIRED`**：用该引擎 CLI 登录，或检查绑定的服务商密钥。
- **引擎未确认所选服务商模型**：检查协议、模型 ID 和 CLI 版本。
- **Copilot 立刻退出**：更新 Agent Console；Copilot BYOK 配置中的 `providers` 和 `models` 必须是数组。
- **Cursor 工作目录信任**：当前 Agent Console 会用 `--trust` 启动 Cursor，并信任该 Agent 的工作目录。旧版本需要在该目录中交互确认。
- **OpenCode 模型列表正常但对不上话**：检查系统代理；网络允许直连时可开启 `modelDirect`。
- **DSH 只在创建会话时 MCP 失败**：DSH 子进程可能走了 `HTTP_PROXY`；网络允许时可对该服务开启直连。

### 开源协议

本项目使用 [MIT License](LICENSE)。第三方引擎 CLI、模型服务商和随包图标资源仍遵循各自的协议。
