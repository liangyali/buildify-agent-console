# Agent Console

Local AG-UI → ACP bridge and dashboard for coding agents.

[MIT](LICENSE)

![Buildify Agent Console connects the dashboard and apps to local coding agents through one API](docs/assets/buildify-agent-console-en.png)

## What it is

Agent Console runs on your machine and connects three layers:

1. **Callers** — the web dashboard, local apps, or `curl` — speak **AG-UI** over HTTP.
2. **Agent Console** stores agents, providers, skills, MCP servers, API keys, and chat history.
3. **Local engine CLIs** — Codex, Claude Code, Qwen Code, Copilot, and others — run over **ACP** stdio and talk to models.

Use it to manage several coding agents in one place, reuse model providers, and expose a single local API. It is a local control plane. It does not sandbox engines or replace each CLI’s own login and permissions.

Default URL: [http://127.0.0.1:8787/](http://127.0.0.1:8787/)

## Architecture

![The dashboard and apps connect to Agent Console over AG-UI. Agent Console uses ACP to run Codex, Claude Code or Qwen Code](docs/assets/integration-en.svg)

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

## Requirements

- macOS or Windows
- Node.js 22.13+ and npm
- Engine CLIs installed and signed in with the same OS account that runs Agent Console

The npm package includes the dashboard, MCP probe, Skill reader, file extractors, and the Pi ACP adapter. Engines are not bundled.

## Quick start

Install globally with npm:

```sh
npm install -g buildify-agent-console
buildify-agent-console start
```

For offline installation, run these commands from the directory containing the tarball:

```sh
# macOS
npm install -g --offline ./buildify-agent-console-1.0.2.tgz
buildify-agent-console start

# Windows PowerShell
npm.cmd install -g --offline .\buildify-agent-console-1.0.2.tgz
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

## Dashboard workflow

![Agents dashboard listing saved agents, models, and Test chat actions](docs/assets/home-en.png)

![New Agent dialog for choosing an engine, provider, model, and working directory](docs/assets/create-en.png)

1. **Skills** — write Markdown, import a file, or upload a ZIP / `.skill` package.
2. **MCP** — add a trusted HTTP server, or pick a stdio command from the local allowlist.
3. **Agents** — choose an engine, read models, set the prompt, skills, MCP servers, and working directory.
4. **Debug** — send a turn, approve tool requests, and continue from history.
5. **API access** — create a key for one agent or for all agents and engines.

Enabled only means the agent ID can be called. Model access still depends on the CLI account or the bound provider. Prompts and skills are sent with each user turn; they are not a separate system channel. Do not put secrets in prompts.

Each agent can use its own working directory. Leave it empty to use `AGENT_CWD`, or the service start directory. External callers cannot override that directory.

## Call the API

![API reference in the dashboard, with agent selection, authentication, and a first curl request](docs/assets/api-en.png)

Create a key in **API access**. The full value is shown once. Send it as `Authorization: Bearer <key>` or `X-API-Key`. Do not send both.

```sh
export BRIDGE_TOKEN=your-agent-console-key

curl -sS -H "Authorization: Bearer $BRIDGE_TOKEN" \
  http://127.0.0.1:8787/api/agents

curl -N -H "Authorization: Bearer $BRIDGE_TOKEN" \
  -H 'Content-Type: application/json' \
  http://127.0.0.1:8787/ag-ui \
  -d '{"threadId":"demo","runId":"r1","messages":[{"id":"u1","role":"user","content":"Introduce yourself"}],"forwardedProps":{"agentId":"agt_your_agent_id"}}'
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

## Engines and providers

![Local engines page showing detected CLIs, supported protocols, and agent counts](docs/assets/engines-en.png)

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

## Data, configuration, and security

- npm installs use `./agent-console` in the current directory.
- Source `npm start` uses the project `agent-console` directory and the repo-root `.env`.
- One writer per data directory. Custom directories need the same `--data-dir` on every command.
- Put `BRIDGE_TOKEN`, `STUDIO_TOKEN`, `PORT`, `HOST`, `AGENT_CWD`, and engine paths in the data-directory `.env`. Restart after changes. Process environment wins over `.env`. `HOST` defaults to `127.0.0.1`; `0.0.0.0` listens on every interface.
- Optional `commands.json` in the data directory registers trusted stdio MCP commands. The browser can only pick registered names.

The default bind is loopback only. Agent Console is not a multi-tenant sandbox. Engines can still read files, run commands, and send prompts, attachments, and tool output to the selected model. Use `HOST=0.0.0.0` only on a trusted network, and do not expose the port to the public internet. Do not commit `.env`, `credentials.key`, `access.json`, or `registry.json`.

Upgrading: `stop`, install the new package, then `start`. Uninstalling the npm package does not delete user data.

To reuse source-mode data after switching to the npm CLI:

```sh
buildify-agent-console start --data-dir ./agent-console --cwd . --port 8788
```

## Skills, files, and history

Skill packages need one UTF-8 `SKILL.md`. Upload limit is 8 MiB; extracted size is 16 MiB and 200 files. Agent Console stores packages under the data directory and passes the skill text plus package path to the engine. It does not install package dependencies or run scripts.

Chat accepts images, audio, and files. PDF, DOCX, and XLSX are converted to text; other binary files are stored and described to the model. History is stored in local SQLite as plaintext. Do not paste secrets into messages.

## Develop from source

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

## Publish from GitHub Actions

Store a granular npm access token as the GitHub Actions secret `NPM_TOKEN` on `liangyali/buildify-agent-console`. The token needs **Read and write (publish and stage)** for `buildify-agent-console`, and **Bypass two-factor authentication** if publishing should run without an interactive login. Then push a stable tag matching the version on main (for example, `v1.0.2` for `1.0.2`). All four macOS and Windows checks must pass before Actions publishes the tested archive with `NPM_TOKEN`. Branch pushes, pull requests and manual runs only verify.

## Troubleshooting

- **Engine missing after install** — restart Agent Console so it picks up PATH or `.env` changes.
- **`ENGINE_UNAVAILABLE`** — install the CLI or set the matching `*_BIN` path.
- **`ACP_AUTH_REQUIRED`** — sign in with that engine’s CLI, or check the bound provider key.
- **Model not confirmed** — the CLI did not accept the selected provider model; check protocol, model ID, and CLI version.
- **Copilot exits immediately** — update Agent Console; Copilot BYOK config must use array `providers` and `models`.
- **Cursor workspace trust** — current Agent Console starts Cursor with `--trust` for the agent working directory. Older builds need an interactive trust decision in that directory.
- **OpenCode hangs with a working model list** — check the system proxy; `modelDirect` can help on networks that allow direct access.
- **DSH MCP fails only at session start** — the DSH child process may be using `HTTP_PROXY`; enable direct MCP access for that server if the network allows it.

## License

This project is released under the [MIT License](LICENSE). Third-party engine CLIs, model providers, and bundled icon assets keep their own licenses.
