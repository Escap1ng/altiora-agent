<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/hero-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/hero-light.svg">
    <img src="docs/brand/hero-light.svg" width="100%" alt="Altiora - ad altiora, toward higher things">
  </picture>
</div>

<h1 align="center">Altiora</h1>

<p align="center"><em>ad altiora</em> — toward higher things.</p>

<p align="center">A full agent at work on your machine — code, commands, research and 3D modeling — with a CLI and a Windows desktop app.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/altiora-agent"><img src="https://img.shields.io/npm/v/altiora-agent?style=flat-square&labelColor=111216&color=16a36a" alt="npm version"></a>
  <a href="https://github.com/Escap1ng/altiora-agent/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Escap1ng/altiora-agent/ci.yml?style=flat-square&label=CI&labelColor=111216" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-16a36a?style=flat-square&labelColor=111216" alt="license"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D22.18-16a36a?style=flat-square&labelColor=111216" alt="node version"></a>
  <a href="desktop/"><img src="https://img.shields.io/badge/platform-Windows%20%2B%20CLI-16a36a?style=flat-square&labelColor=111216" alt="platform"></a>
</p>

<p align="center">
  English | <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="#design">Design</a> ·
  <a href="#status">Status</a> ·
  <a href="#usage">Usage</a> ·
  <a href="#desktop-app">Desktop app</a> ·
  <a href="#development">Development</a> ·
  <a href="#roadmap">Roadmap</a>
</p>

---

Altiora puts a full agent to work on a real working directory: it writes code, runs commands, researches primary sources and builds 3D models, with every tool call under enforced permissions and recorded in an append-only session log that can be resumed, forked, rewound or replayed.

## Design

### Architecture

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/architecture-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/architecture-light.svg">
    <img src="docs/brand/architecture-light.svg" width="100%" alt="Altiora architecture: CLI and desktop drive the runAgent loop, which uses providers, tools and permissions and writes an append-only JSONL session log">
  </picture>
</div>

`runAgent` takes a provider, a tool registry, the permission engine and a log sink. It appends each turn, attempt, tool call, permission decision and result as it goes, and emits `RunEvent` objects. The CLI renderers and the desktop window consume those events; nothing in the core writes to stdout. Model context is projected from the log, so resume, fork and replay all read the same file.

Imports enforce the boundaries: `src/core` never imports `src/providers` or `src/cli`, wire formats stay in the provider adapter, and the desktop shell imports the built core and runs the same loop inside the Electron main process. There is no HTTP listener between the window and the loop.

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/log-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/log-light.svg">
    <img src="docs/brand/log-light.svg" width="100%" alt="The append-only JSONL session log is the only source of truth; model context is projected from it, and resume, fork and replay read the same file">
  </picture>
</div>

The log is the only source of truth. Model context is rebuilt from it every turn, and resume, fork and replay are three views over the same file.

### Principles

- **The session log is the source of truth.** Model context is projected from it, so resume, fork, replay, and crash recovery all come from the same data. Interrupted tool calls are settled on resume instead of being silently dropped.
- **Permissions are enforced by the harness, not requested in the prompt.** Rules use `deny -> ask -> allow` with first-match semantics. Headless runs have an explicit `unattended` policy where `ask` becomes `deny`.
- **Provider differences stay at the edge.** The core speaks semantic messages; OpenAI-compatible wire formats, `reasoning_content` round-tripping, and tool-call chunk assembly live in one adapter.
- **Small dependency surface.** Runtime dependencies are added only when they pay for themselves; tests use `node:test`; the CLI parses arguments with `node:util`.
- **Windows is a first-class platform.** Commands are spawned with argument arrays and never `shell: true`; path containment compares resolved paths with `path.relative`.

## Status

Current release: **0.4.2** on GitHub (npm serves 0.4.0). 0.4.2 is a bug-fix release: desktop icon geometry is re-centered so glyphs are no longer clipped, text-symbol icons (row menu, pin marks, disclosure chevrons, plus and close controls) are replaced with shared SVG marks, and the standalone pin dot on session rows is removed (pin/unpin stays in the row menu). M13 is still in progress (remaining: usage view, density setting, keyboard map documentation, desktop tests for rename/pin/delete and workspace switch).

Shipped:

- CLI through M7: streaming chat with tool activity, permission rules, JSONL sessions with resume and fork, AGENTS.md context, compaction, subagents, web fetch, `apply_patch`, `/stats` `/compress` `/model`, and context-window discovery.
- Desktop through M8: Electron shell with a session sidebar, workspace picker, file tree and read-only preview, streaming reasoning, and approval dialogs; both the executable and the installer carry the app icon.
- Schedules: a zero-dependency cron parser, a JSON store and a headless runner, exposed as `altiora schedule` and as a Schedules manager in the desktop sidebar.
- MCP (M9): a zero-dependency stdio client that discovers external tools, exposes them as `mcp_<server>_<tool>` under the same permission rules, and isolates server failures.
- Doctor and skills (M10a): `altiora doctor` checks node, config, api key, provider reachability and storage with text or JSON output; Markdown skills load from the user config and `.altiora/skills`, list their name and description in the system prompt, and load bodies on demand through a read-only `skill` tool.
- Harness spec, hooks and fingerprints (M10b): sessions record the tool set and a canonical config fingerprint, turns carry an input fingerprint, and hooks declared in trusted config run around allowed tool calls with a timeout and write their outcomes to the session log.
- Checkpointing (M11, 0.4.0): before a mutating tool runs, the files it declares are copied into the session directory; `sessions rewind` and `/rewind` restore them and truncate the log to that call. Shell side effects are not captured.
- Providers and model selection (M12, 0.4.0): native Anthropic Messages and Gemini GenerateContent adapters sit beside the OpenAI-compatible one, mainstream OpenAI-compatible vendors ship as presets (`deepseek`, `qwen`, `kimi`, `zhipu`, `minimax`, `mimo`, `xai`, `opencode`, `opencode-go`, `openrouter`), `altiora models [--live] [--presets]` lists profiles and queries endpoints, `/model` switches between configured profiles or raw model IDs between turns, and the desktop composer chip switches profiles without restarting.
- Desktop parity (M13, in progress): session rename, pin, delete with confirmation and title search; workspace switching; read-only skills and MCP connection panels fed from the running runtime through `altiora:catalog` (server command, tool count and startup errors).
- Desktop UI refresh: Simplified Chinese by default with English in Settings, a bilingual home screen whose composer sinks on the first send, a docked progress panel (plan, working files, skills), a workspace list with folder open/close animation, session titles derived from the log, and runtime permission-mode switching.
- The npm package is `altiora-agent` and the command is `altiora`.

Verification: `npm test` runs the unit tests plus end-to-end tests against a mock OpenAI-compatible server, and `npm run lint`, `npm run typecheck` and `npm run build` gate the tree. The desktop package has its own tests for the agent service, and the NSIS installer has been installed and uninstalled silently on Windows. CI runs both packages on ubuntu, macOS and Windows across Node 22 and 24, including the desktop build, typecheck and tests.

Known limits:

- The installer is unsigned, so SmartScreen warns on first run.
- Checkpointing only restores files that mutating tools declare inside the workspace; shell side effects of `bash` and changes made by hooks are not undone. Checkpoints are capped at 50 per session, oldest first, and live under the session directory.
- `altiora-agent@0.4.2` is tagged on GitHub but not yet published to npm; 0.4.0 remains the latest npm package.
- The MCP client is tools-only: resources, prompts, sampling and HTTP/SSE transports are out of scope.
- Native adapters cover OpenAI-compatible, Anthropic Messages and Gemini GenerateContent; Vertex AI, Bedrock and other cloud-specific auth schemes are not implemented. The Gemini adapter is text-and-tools only and does not expose thinking budgets or media generation.
- The desktop app targets Windows today, and there is no browser UI.
- The desktop UI is localized (Chinese and English); CLI output stays English by convention.
- Scheduled tasks run unattended, so a write without a matching `--allow` rule is denied rather than queued for approval.

## Requirements

Node.js 22.18 or newer. Development runs TypeScript directly through Node's type stripping, so no build step is needed to try the CLI.

## Usage

```sh
export ALTIORA_API_KEY=...
altiora run "summarize this repository" --model deepseek-flash --base-url https://api.deepseek.com/v1
```

Writing files and running commands requires an explicit rule:

```sh
altiora run "fix the failing test" --model deepseek-flash \
  --allow read --allow glob --allow grep \
  --allow "edit(src/**)" --allow "bash(node --test *)"
```

Rules use `tool(pattern)` syntax and are evaluated deny first, then ask, then allow. Read-only tools are allowed by default; `--permission-mode unattended` turns every unmatched `ask` into `deny`, `--permission-mode auto` approves safe asks while keeping risky commands, MCP calls and out-of-workspace paths as asks, `--permission-mode full` approves every `ask` that deny rules do not block, and `--permission-mode plan` blocks all writes. Paths are resolved and rejected when they leave the workspace.

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/permissions-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/permissions-light.svg">
    <img src="docs/brand/permissions-light.svg" width="100%" alt="Permission pipeline: a tool call is checked against deny, ask and allow rules in order with first match winning; unattended mode turns ask into deny">
  </picture>
</div>

`task` runs a subagent with a fresh context and a tool set without `task` itself, so subagents cannot nest. `webfetch` only accepts public http(s) URLs: loopback, private, link-local and metadata addresses are rejected, redirects are re-checked, and responses are capped at 5 MB.

`altiora init` writes `.altiora/config.json` and an `AGENTS.md` stub for a new project.

`altiora doctor` is the first stop when a run fails to start. It checks the node version, config validity and project-config trust, api key presence, provider `/models` reachability, workspace writability and the session directory, and exits non-zero when a check errors. Add `--output-format json` for scripts.

For an interactive session, run `altiora chat --model deepseek-flash`. It keeps one session across turns, streams the answer, prints tool activity, and asks y/N whenever a rule resolves to `ask`; `/new` starts a fresh session, `/stats` prints token and tool counts, `/compress` summarizes the session on demand, `/model` switches models and re-discovers limits, and `/exit` quits. Ctrl+C during a turn aborts it without ending the session.

By default `contextWindow` is `"auto"`: the harness asks the provider's `/models` listing for the model's window and output cap once at startup, falls back to 128k when the listing has no answer, and skips the request entirely when config or `--context-window` sets a number. Compaction triggers at 85% of the resolved window.

`apply_patch` applies Codex-style `*** Begin Patch` updates across several files as one edit: every add, update, move and delete is validated in memory first, and a failed hunk leaves all files untouched. `edit` stays the tool for a single unique replacement.

Configuration resolves from CLI flags over `ALTIORA_*` environment variables over the project config in `.altiora/config.json` (only when trusted) over the user config printed by `altiora config path`.

### Providers and model selection

`provider` defaults to `openai`, which speaks the OpenAI-compatible `chat/completions` wire format. Set `provider: "anthropic"` for the native Messages API (`https://api.anthropic.com`) or `provider: "gemini"` for the native GenerateContent API (`https://generativelanguage.googleapis.com/v1beta`, `x-goog-api-key`, `thoughtSignature` round-trip for tool calls). Vendor presets fill the endpoint and key variable for OpenAI-compatible endpoints: `deepseek`, `qwen`, `kimi`, `zhipu`, `minimax`, `mimo`, `xai`, `opencode`, `opencode-go` and `openrouter`. A profile that sets one of these providers inherits that preset unless `baseUrl` or `apiKeyEnv` is set explicitly; the top-level `provider` behaves the same way. `altiora models --presets` prints the full table.

Current vendor model IDs (December 2026): OpenAI `gpt-6.2-astra`, `gpt-6.2-sol` and `gpt-6-astra`; Anthropic `claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5` and `claude-haiku-5-5` (1M context, 128K output); Gemini 4 `gemini-4-neon`, `gemini-4-argon`, `gemini-4-carbon` and `gemini-4-hydrogen`; DeepSeek `deepseek-flash` and `deepseek-v4-pro` (1M context, up to 384K output); Qwen `qwen4-max` and `qwen4-35b-a3b`; Kimi `kimi-k3.1-pro`; Zhipu `glm-5.4`; MiniMax `MiniMax-M4`. Model IDs rotate quickly; each preset suggests a few in the desktop model card, and `--live` reads the live listing from each endpoint.

```json
{
  "provider": "gemini",
  "model": "gemini-4-neon",
  "models": {
    "ds": { "provider": "deepseek", "model": "deepseek-v4-pro" },
    "zen": { "provider": "opencode", "model": "gpt-6.2-astra" }
  },
  "routing": { "compaction": "ds" }
}
```

A `models.<name>` profile carries its own `provider`, `model`, `baseUrl`, `apiKeyEnv`, `contextWindow`, `temperature` and `maxOutputTokens`; `routing` points compaction, the default subagent, explore, planner and executor at a profile. `altiora models [--live] [--json]` lists the active model and every profile, optionally querying each endpoint. `/model <profile|model>` switches between turns: a configured profile name moves the provider, endpoint and key with it, while an unknown name is treated as a raw model on the current endpoint. The desktop model chip offers the same profiles and refuses to switch mid-turn.

The desktop adds a model setup card: when no model is configured it opens on launch, and the chip menu always ends with 模型管理 / Model management. Pick a vendor preset and either click one of its suggested model IDs or enter one yourself, then add the API key and save; the app writes `provider`, `model` and `apiKeyEnv` to the config file (with a timestamped backup), stores the key encrypted through the OS credential store (`credentials.json`, encrypted with Electron `safeStorage`), and reloads the runtime without a restart. Environment variables still win over stored keys.

Sessions are append-only JSONL files in the user data directory. Every turn, attempt, tool call, permission decision and tool result is recorded; model context is projected from that log, so interrupted tool calls are settled on resume.

```sh
altiora sessions list
altiora sessions show <id>
altiora run "keep going" --resume <id>
altiora run "try another approach" --fork <id>
```

Before every mutating tool call the harness copies the files that tool declares into the session directory, at most 50 checkpoints per session with the oldest pruned. Rewinding restores those files, removes files the call created, and truncates the log to before that call so resume sees the restored state:

```sh
altiora sessions rewind <id>
altiora sessions rewind <id> --to 3
```

Only declared files inside the workspace are covered; shell side effects of `bash` and changes made by hooks are not undone. `/rewind [seq]` in chat runs the same restore and refreshes the in-memory history.

For scripts, `--output-format json` prints one result object and `--output-format stream-json` prints NDJSON events (`system`, `assistant`, `user`, `result`) with a stable `session_id`.

Scheduled tasks live in `schedules.json` in the user data directory and run headless under the unattended policy (only allow-listed writes execute):

```sh
altiora schedule add nightly "0 3 * * *" "summarize the repo" --allow "write(docs/**)"
altiora schedule list
altiora schedule run-now <id>
altiora schedule watch
```

The desktop app runs the same scheduler in the background and exposes a Schedules manager in the sidebar.

### MCP servers

External tools come from MCP servers over stdio, spoken by a zero-dependency JSON-RPC client. Configure them in the user config or in `.altiora/config.json`:

```json
{
  "mcpServers": {
    "everything": {
      "command": "node",
      "args": ["D:/mcp/everything-server.js"]
    }
  }
}
```

Optional per-server fields: `env` (extra environment variables), `cwd` (working directory, resolved against the workspace when relative), `timeoutMs` (per-request hard timeout, default 30000) and `enabled` (set `false` to skip a server). Each server runs as one child process spawned with an argument array, never through a shell.

Tools are exposed as `mcp_<server>_<tool>` and follow the same permission rules as built-ins: an unmatched call asks in `default` and `auto`, is denied in `plan` and `unattended`, and is approved in `full`, and a server's `readOnlyHint` marks a tool read-only. Project-level servers load only when the project config is trusted (`--trust-project` or `permissions.trustProjectConfig`), because starting a server executes code.

A server that fails to start, crashes or times out is isolated: it is reported unavailable on stderr and the run continues without its tools. All servers are terminated when the run ends or is aborted, leaving no orphan processes.

### Skills

Skills are Markdown files in the user config `skills` directory and in `.altiora/skills/` under the workspace. A project skill with the same name replaces the user one. The optional frontmatter names the skill and describes it; without it the filename is the name and the first non-heading line is the description:

```markdown
---
name: review
description: Review a diff and list concrete risks
---
Read the diff, then report findings in severity order.
```

Only the name and description enter the system prompt. The full body loads on demand through the read-only `skill` tool, so long instructions do not consume context until they are needed. `@path` lines import another file under the same containment and depth rules as `AGENTS.md`, and each skill body is capped at 20k characters.

### Hooks

Hooks run before or after an allowed tool call. Declare them in the user config or in a trusted `.altiora/config.json`; projects are not trusted by default because hooks execute commands:

```json
{
  "hooks": [
    {
      "event": "pre_tool_use",
      "matcher": "write",
      "command": ["node", "scripts/check-write.mjs"],
      "timeoutMs": 5000
    }
  ]
}
```

`event` is `pre_tool_use` or `post_tool_use`; `matcher` limits a hook to one tool (`*` or omitted means all). The command runs as an argument array, never through a shell, with the workspace as its cwd and `ALTIORA_HOOK_EVENT`, `ALTIORA_TOOL`, `ALTIORA_CALL_ID` and `ALTIORA_WORKSPACE` in the environment. Every outcome (ok, non-zero exit, timeout, abort) is recorded as a `hook` record in the session log. Hooks cannot change a permission decision, are skipped for denied calls, and a failing hook never blocks the tool.

## Desktop app

`desktop/` is an Electron shell over the same core. The agent loop runs in the main process and streams `RunEvent`s to the renderer over IPC; approvals round-trip through a modal, and the preload bridge exposes nothing beyond the channels the window uses. There is no HTTP listener.

The window opens on a bilingual home screen: a centered welcome line with the composer beneath it, which sinks to the bottom once the first turn starts. Each turn renders as a timeline with a live timer, collapsible reasoning, one row per tool call, and the answer as Markdown.

- **Work modes**: a three-button bar under the Altiora wordmark switches General (code, commands, file edits), Research (verify primary sources) and 3D (auto-generate and iterate 3D models; a dedicated prompt set is planned). The choice persists locally and only changes the per-run system prompt.
- **Sidebar**: new task and automations entries, an app menu with Skills, Connections, Settings and About, and a workspace list whose group row animates between a closed and an open folder. Skills and Connections open read-only panels listing discovered markdown skills and declared MCP servers with their tool counts and startup errors. Session titles come from the first user message in the log; search filters them and the sort control toggles between recent and name.
- **Progress panel**: a docked column with plan, working files and skills cards. Result files are collected only after a write succeeds, and history replay rebuilds the plan, the file list and the used-tool chips.
- **Composer**: the permission chip opens a menu for `default / plan / auto / full` (ask each time, plan only, auto approve, full access) at runtime; the model chip shows the active model and its context window.
- **Settings**: language (Chinese or English) and theme (light or dark), both persisted locally.

The scheduler starts with the app and stops on quit, so scheduled tasks fire while the window is open.

| Workflow | Command |
|---|---|
| Run the source CLI | `node src/cli/main.ts run "..."` |
| Run the built CLI | `altiora run "..."` |
| Start the desktop app | `cd desktop && npm install && npm run start` |
| Build the installer | `cd desktop && npm run package` |

`npm run package` rebuilds the core, copies its `dist` into the app, and writes an NSIS installer plus an unpacked build to `desktop/release/`. The installer is per-user, allows choosing the directory, and is unsigned, so Windows SmartScreen warns on first run. Installer art comes from `desktop/scripts/make-icons.py`, which needs Pillow and regenerates the ICO, header and sidebar bitmaps in `desktop/build/`. The mark is a charcoal rounded square with a white twin-peak glyph; the same glyph appears in the sidebar and on the home screen.

### Screenshots

![Home screen with the bilingual welcome line and the centered composer](docs/screenshots/home.png)

The home screen: a bilingual welcome line, the composer centered beneath it, the permission and model chips, and the workspace switcher in the sidebar.

![A finished turn with the timeline, the answer and the docked progress panel](docs/screenshots/app.png)

A finished turn: the timeline with reasoning and localized tool rows, the Markdown answer, and the progress panel with the environment, git changes, plan and output files.

![Approval dialog shown before a write tool call](docs/screenshots/approval.png)

Tool calls that write files wait for explicit approval, and the dialog lists the exact paths.

![Read-only preview of a file opened from the quick-open picker](docs/screenshots/preview.png)

The quick-open picker opens files as a read-only preview.

Regenerate these from the current UI with `cd desktop && npm run shots` (English and Chinese variants).

## Project instructions and context

`AGENTS.md` files are loaded from the repository root down to the working directory, plus a global file in the config directory. A line that is just `@path` imports another file, up to four levels deep and only inside the repository; the combined text is capped at 48k characters.

Before each step the harness estimates the request size, calibrates the estimate against the provider's reported input tokens, and once the context passes 85% of the usable window it summarizes the older part into a fixed template, keeps the most recent tail verbatim, and records the compaction in the session log. The summary survives replay, so `sessions show` and resume see the same context the model saw.

## Development

```sh
npm install
node src/cli/main.ts --help
node src/cli/main.ts config path
npm test
npm run typecheck
npm run build
cd desktop && npm run typecheck && npm test
```

## Layout

| Path | Contents |
|---|---|
| `src/cli` | command entry points and output renderers |
| `src/core` | agent loop, context assembly, compaction, run events |
| `src/config` | schema, path resolution, profiles, AGENTS.md discovery |
| `src/providers` | model adapters (OpenAI-compatible, Anthropic, Gemini) and vendor presets |
| `src/tools` | tool definitions and execution |
| `src/permissions` | permission rules and workspace containment |
| `src/session` | append-only JSONL log, projection, resume, checkpoints |
| `src/schedule` | cron parsing, schedule store, headless scheduler |
| `src/mcp` | zero-dependency MCP stdio client and tool manager |
| `src/skills` | Markdown skill loader |
| `src/hooks` | pre/post tool-use hook runner |
| `src/runtime` | runtime assembly and shared session runner |
| `src/util` | glob and concurrency pool helpers |
| `desktop/src` | Electron main process, agent service and IPC handlers |
| `desktop/renderer` | window markup, styles, renderer modules and i18n strings |
| `desktop/scripts` | core copy, icon generation, UI smoke and screenshot scripts |
| `test` | unit, e2e and mock server fixtures |
| `scripts` | build helpers (`fix-dts.mjs`) |
| `docs/brand` | README hero artwork |
| `docs/screenshots` | README screenshots, per UI language |

## Roadmap

The detailed plan, acceptance criteria and deferred items live in [docs/PLAN.md](docs/PLAN.md).

| Milestone | Target | Scope |
|---|---|---|
| M12 | CLI 0.4.0 (shipped) | Native Anthropic and Gemini adapters, capability matrix, `altiora models`, mid-session model switching, desktop model setup card |
| M13 | desktop 0.4.0 (in progress) | Session rename/pin/delete, workspace history, read-only skills and connections panels; usage view and density/keyboard work remain |

The order is deliberate: MCP added the largest pool of external tools, M10 turned the harness itself into versioned data that sessions can be compared against, and M11 adds the safety net for file writes. Pointer-based compaction is deferred until summary-based compaction shows measured context loss.

Delivered: M9 MCP, M10a/M10b doctor, skills, hooks and harness fingerprints, M11 checkpointing, the MA-MD optimization pass, M12 provider and model selection with presets and the model setup card, M13 session management and read-only catalog panels, session search and sort in the sidebar, and the schedules module.

### Explicit non-goals

- A browser UI or a local HTTP server; the desktop app talks to the loop over Electron IPC.
- A plugin-graph architecture; MCP, skills and hooks are planned to cover the same ground with less machinery.
- OS sandboxes, LSP servers, agent teams and computer use.
- Native Anthropic and Gemini wire formats until the OpenAI-compatible adapter stops being enough.

## License

Apache-2.0

Releasing is documented in [RELEASING.md](RELEASING.md).
