# Altiora project plan

Updated: 2026-12-20 (0.4.2 release; content reflects the 2026-12-07 feature revision). This document records the verified project state, the implementation log, the kernel design optimizations, the expanded roadmap (M9-M13) and the desktop frontend redesign. It replaces the roadmap table formerly kept only in the README.

## 1. Verified state

### Current (2026-12-20)

0.4.2 is a bug-fix release on top of 0.4.1 with no feature changes: desktop renderer icon geometry is re-centered so glyphs are no longer clipped, text-symbol icons (row menu, pin marks, disclosure chevrons, plus and close controls) are replaced with shared SVG marks, and the standalone pin dot button on session rows is removed (pin/unpin stays in the row menu).

| Check | Result |
|---|---|
| `npm test` (root, unit + e2e) | 364/364 pass |
| Desktop `npm test` | 44/44 pass |
| `npm run lint`, `npm run typecheck`, `npm run build` | pass |
| Desktop typecheck and `npm run test:ui` | pass |
| `altiora-agent` on npm | 0.4.0 (0.4.2 not yet published) |
| Git tag | `v0.4.2` on the release commit |

### 2026-12-19

0.4.1 is a maintenance release on top of 0.4.0 with no feature changes: runtime, IPC and renderer module splits, the desktop containment backslash fix, the CI consolidation and the structure pass.

| Check | Result |
|---|---|
| `npm test` (root, unit + e2e) | 364/364 pass |
| Desktop `npm test` | 44/44 pass |
| `npm run lint`, `npm run typecheck`, `npm run build` | pass |
| Desktop typecheck and `npm run test:ui` | pass |
| `altiora-agent` on npm | 0.4.0 (0.4.1 not yet published) |
| Git tag | `v0.4.0` latest (`v0.4.1` not yet tagged) |

### 2026-11-27

All checks were run locally on Windows with Node v24.18.1; CI runs the same gates on ubuntu, macOS and Windows.

| Check | Result |
|---|---|
| `npm test` (root, unit + e2e) | 363/363 pass |
| Desktop `npm test` | 29/29 pass |
| `npm run lint`, `npm run typecheck`, `npm run build` | pass |
| Desktop typecheck (after `prebuild`) | pass |
| `altiora-agent` on npm | 0.2.0 (0.4.0 is on GitHub; npm publish pending) |
| Git tag | `v0.4.0` on the release commit |

M0-M10 shipped through 0.3.0. 0.4.0 adds M11 checkpointing, the MA-MD optimization pass, M12 provider and model selection, the model setup card and four permission modes; M13 desktop parity is partially shipped.

### Historical (2026-08-30)

All checks below were run locally on Windows with Node v24.18.1.

| Check | Result |
|---|---|
| `npm test` (CLI, unit + e2e against mock server) | 138/138 pass |
| `npm run lint` | pass |
| `npm run typecheck` | pass |
| `npm run build` | pass |
| desktop `npm run typecheck` | pass |
| desktop `npm test` | 5/5 pass |
| `npm view altiora-agent version` | 0.1.0 |
| Working tree | clean |
| Git tags | none |

Milestones M0-M8 are implemented: agent loop, tools, permission engine, JSONL sessions with resume/fork, AGENTS.md memory, compaction, subagents, webfetch, apply_patch, interactive chat, and the Electron desktop shell with NSIS packaging.

M9 has a head start: the `mcpServers` config schema, cross-layer merge and validation are implemented and tested (`src/config/schema.ts`, `test/unit/config.test.ts`). No MCP runtime exists yet.

### Findings (2026-08-30)

1. **AGENTS.md status is stale.** It says "M6 complete ... all planned milestones are shipped", contradicting the README and the code (M7/M8 shipped, M9-M11 open). Must be corrected before it misleads contributors or agents.
2. **Version jump.** Current version is 0.1.0, but the old roadmap targeted M9 at 0.3.0 with no purpose for 0.2.0. Renumbered: M9 -> 0.2.0, M10 -> 0.3.0, M11 -> 0.4.0.
3. **Release hygiene gap.** RELEASING.md requires tagging the release commit, but no tags exist. The 0.1.0 release commit needs a retroactive `v0.1.0` tag.
4. **CI coverage gap.** CI runs lint/typecheck/test for the root package only. Desktop typecheck/tests and the root build are not gated.
5. **Installer unsigned.** Known limit; code signing needs a certificate decision and budget, so it stays a backlog item with an explicit trigger.
6. **M10 was overloaded.** "Harness spec and library, skills, hooks, doctor, pointer-based compaction, input fingerprints" bundled six loosely related items in one milestone. Split into 10a (observability + skills) and 10b (spec, hooks, fingerprints), with pointer-based compaction deferred behind a measured need.

## 2. Implementation log

### 2026-12-20 — 0.4.2 bug-fix release

- Desktop icon geometry: ink bounding boxes were sampled and re-centered on the 8,8 viewBox center for the auto/full permission circles, workspace glyphs (folder, bell, pencil, coffee, moon), the work-mode layers icon, the shared folder paths and the theme moon so no glyph is clipped.
- Desktop icon rendering: text glyphs were replaced with SVG primitives (`menuDots`, `pinMark`, `chevronSvg` in `desktop/renderer/icons.js`) for the row menu, pin marks, disclosure chevrons, workspace add button and template dialog close; `.chev`/`.chevron` gained explicit centering CSS.
- Session rows: the standalone pin dot button is removed; pin/unpin stays in the row menu.
- Verification: root `npm test` 364/364, desktop `npm test` 44/44, lint, typecheck, build, desktop typecheck and `npm run test:ui` pass locally on Windows.

### 2026-12-19 — 0.4.1 maintenance release

- Runtime and desktop layout: retry and provider metadata moved out of the core/provider boundaries, a shared runtime assembly layer (`src/runtime/runner.ts`) serves the CLI, desktop and scheduler, history is derived from the session log, and desktop IPC handlers and renderer features are split into modules with stronger path containment.
- Desktop containment fix: workspace containment normalizes backslash separators before the containment check.
- CI: one portable test matrix (ubuntu/windows on Node 22 and 24, macOS on Node 22, plus the UI smoke job) and `realpath`-based temp-dir assertions.
- Structure pass: `desktop/renderer/app.js` split into `markdown.js`, `icons.js`, `terminal.js`, `workspace-dialog.js` and `quick-open.js`; lint covers `scripts/` and `desktop/scripts/`; the superseded root `scripts/ui-smoke.mjs` is removed; README layout tables and this document are reorganized.
- Verification: root `npm test` 364/364, desktop `npm test` 44/44, lint, typecheck, build, desktop typecheck and `npm run test:ui` pass locally on Windows.

### 2026-12-07 — MA-MD optimization and desktop layout (shipped in 0.4.0)

Kernel: two-layer context recovery (`src/core/masking.ts`, `compaction-gate.ts`) masks old successful read-only tool outputs at 0.6 of the window before falling back to LLM summaries, records `context/mask` in the JSONL log for exact replay, and adds a read-only `grep_history` tool over session and sidecar logs. Summaries rebuild their input from the unmasked log and accept a previous summary.

Model routing and subagents: `models`/`routing` config resolves main, compaction, subagent, explore, planner and executor profiles (`src/config/profiles.ts`); `src/core/subagent.ts` replaces the four duplicated runners with typed `general`/`explore` agents, sidecar logs and a shared checkpoint root; task calls run through `src/util/pool.ts` up to `subagents.maxConcurrency`, with `subagent-start/event/end` events.

Planner-executor: opt-in `strategy: "plan-execute"` (CLI `--strategy`) plans with the planner model, executes steps with the executor model, persists `plan` records, revises on reported deviation and falls back to direct mode when planning output is unusable.

Desktop: `nav-rail | session-pane | main | task-monitor` layout; pane with pinned session groups; task monitor (environment, subagents, plan, outputs) on Ctrl+Shift+S with one-way exclusion; default serif 17px body with a sans option in settings; fullscreen retracts rail and pane with edge hover reveal. `desktop/scripts/ui-smoke.mjs` asserts layout, tokens, shortcuts, font stacks and fullscreen retraction and runs in CI.

Verification on 2026-12-07: root `npm test` 317/317, desktop 5/5, `npm run lint`, `npm run typecheck`, `npm run build` and `npm run test:ui` pass locally on Windows.

### Shipped in CLI 0.4.0 — M12 providers and model selection

- Providers: a capability table (`src/providers/capabilities.ts`), a provider factory with per-endpoint caching (`factory.ts`), a native Anthropic Messages adapter (`anthropic.ts`) and a native Gemini GenerateContent adapter (`gemini.ts`) that streams `thought` text as reasoning, preserves `thoughtSignature` on text and function-call parts across turns, and maps `functionResponse` results by call id and name. Streaming text, tool_use/tool_result mapping, `input_json_delta` assembly, usage mapping (input plus cache reads), HTTP and stream-error mapping. The OpenAI-compatible wire format stays the default.
- Vendor presets (`presets.ts`): `openai`, `anthropic`, `gemini` plus OpenAI-compatible `deepseek`, `qwen`, `kimi`, `zhipu`, `minimax`, `mimo`, `xai`, `opencode`, `opencode-go` and `openrouter`. A preset supplies the default `baseUrl` and `apiKeyEnv` for the top-level provider and for profiles that set it; explicit values win. `altiora models --presets` lists them.
- Discovery is provider-aware (`models.ts`): OpenAI `/models` for `context_window`/`context_length`, Anthropic `/v1/models` for ids, Gemini `/v1beta/models` for `inputTokenLimit`/`outputTokenLimit` (non-generative entries skipped); windows fall back to config or the fallback constant. Doctor uses the same path. An Anthropic or Gemini config without an explicit `baseUrl` defaults to the vendor host.
- Selection: `altiora models [--live] [--json]`; `/model <profile|model>` switches between turns, where a configured profile moves provider, `baseUrl`, `apiKeyEnv` and window with it and an unknown name is a raw model on the current endpoint; `run`/`chat` resolve a profile name passed to `--model`. Switches append a `notice` and re-resolve an `auto` window. The desktop adds `models` to state, a model-chip menu and `altiora:set-model`, refusing to switch mid-turn.
- Per-model `temperature` and `maxOutputTokens` now reach provider requests for the main loop, subagents and the planner/executor handles.
- Documented vendor ids (December 2026): OpenAI `gpt-6.2-astra`/`gpt-6.2-sol`; Claude Fable 5.2 (`claude-fable-5-2`) and Opus/Sonnet/Haiku 5.5 (1M context, 128K output); DeepSeek `deepseek-flash` and `deepseek-v4-pro` (1M context, up to 384K output); Gemini 4 `gemini-4-neon`/`argon`/`carbon`/`hydrogen`; Qwen `qwen4-max` and `qwen4-35b-a3b`; Kimi `kimi-k3.1-pro`; Zhipu `glm-5.4`; MiniMax `MiniMax-M4`; MiMo `mimo-v2.6-pro`; xAI `grok-4.7`. Each preset carries a few candidates for the desktop model card; `--live` is the source of truth.

### Shipped in CLI 0.4.0 — M11 checkpoints

- Checkpoints use the resources tools already declare. Before a mutating call, every declared path that is absolute and inside the workspace is copied into `<sessionDir>/<id>.checkpoints/<seq>/` with a manifest; absent paths are recorded as `existed: false` so rewind deletes them. Non-path declarations (the `bash` command string) still write a manifest and a `checkpoint` record but carry no files. Storage is capped at 50 checkpoints per session, pruned oldest-first, and never leaves the session directory (`src/session/checkpoints.ts`).
- `altiora sessions rewind <id> [--to <seq>] [--json]` and chat `/rewind [seq]` restore the manifest, remove files the call created, truncate the log before that call's `tool/call` record, and drop the target and later checkpoints. A resumed session therefore sees the restored files and history.
- A snapshot failure (for example an unwritable checkpoint directory) fails the call before execution instead of running un-undoable work.
- Verification: unit tests cover restore, deletion, outside-workspace declarations, prune order, log truncation, missing checkpoints and snapshot failure; a runTool integration test checks the `checkpoint` record and file restore; an e2e run performs write, bash and write again, then three rewinds (bash checkpoint included) and asserts the final log has no tool records. 263 root tests and 5 desktop tests pass with lint, typecheck and build green.

### 2026-11-27 — CLI 0.3.0 hardening, spec, hooks, doctor and skills

- Kernel hardening: aborts are checked between tool calls and before execution; the rest of a batch is settled with `not executed: run aborted` tool results and `turn/end` records `aborted` instead of failing. CLI exit code 130 and a `json`/`stream-json` `aborted` subtype. Compaction now re-arms within a turn when the context regrows after a summary, and disables itself for the turn when summarization fails or does not reduce tokens (`src/core/compaction-gate.ts`).
- Harness spec and fingerprints (M10b): `session/start` records `toolNames` and a canonical config fingerprint, fork headers carry the current spec, and `turn/start` records a sha256 input fingerprint (`src/session/spec.ts`). Tests cover resume, fork and replay stability.
- Hooks (M10b): `hooks[]` in trusted config with `pre_tool_use`/`post_tool_use`, optional `matcher`, argument-array commands and per-hook `timeoutMs`. Hooks run inside `runTool` after the permission decision, are skipped for denied calls, log `hook` records, and never block or alter the call (`src/hooks/runner.ts`). Wired through CLI run/chat/schedule and the desktop agent and subagents.
- Doctor and skills (M10a): `altiora doctor` checks node, config and project-config trust, api key, provider `/models`, workspace and session storage with `--output-format json` (`src/cli/doctor.ts`). Markdown skills load from the user config `skills` directory and `.altiora/skills`, project overrides user, frontmatter or filename/first-line names, `@import` expansion under the AGENTS.md containment rules, a 20k cap, a system-prompt catalog and an on-demand read-only `skill` tool (`src/skills/skills.ts`, `src/tools/skill.ts`). E2e asserts the catalog reaches the model context.
- Verification: 253 root tests, 5 desktop tests, lint/typecheck/build green; doctor smoke run and clean-directory `npx` install smoke for 0.3.0.

### 2026-11-14 — session titles and desktop rebuild

- Session titles are derived from the first non-empty `turn/start` input line (`sessionTitle` in `src/session/store.ts`), exposed on `SessionSummary`, shown by `altiora sessions list` and used by the desktop sidebar. The log stays the only source of truth; no new write path. Covered by `test/unit/store.test.ts`.
- Desktop renderer rebuilt in the Qianwen-app visual language (section 6): activity timeline with collapsible thinking and tool rows, live run timer, task panel fed by `todo_write`, project-scoped session sidebar, pill composer with model and permission chips, light/dark themes. No IPC channel added or removed; the preload bridge is unchanged.
- Verification: root gates and desktop tests pass, including a new assertion that session titles reach the desktop data contract. Automated in-renderer UI checks were attempted (CDP page sessions, preload-injected driver, GPU/sandbox/occlusion variants) but this execution environment never runs renderer JavaScript; visual verification therefore requires one manual run of `cd desktop && npm run start` on an interactive desktop. `desktop/scripts/ui-smoke.mjs` keeps the mock-provider harness for that purpose.
- Second-pass detail work (same day), driven by the Qianwen reference screenshots: the right panel is a docked progress column (per user constraint it must NOT float) with collapsible Plan / Working files / Skills & connections cards; opening it auto-collapses the left sidebar and closing restores it, and the main content reflows rather than being overlaid; result files are collected from write/edit/apply_patch calls only after the tool result succeeds (live and on replay) with type-colored icons and a folder-open action; the sidebar gained a real Default/Plan/Auto segmented control backed by a new runtime `PermissionEngine.setMode` and `altiora:set-mode` IPC, plus a collapsible project group. Esc prioritizes the approval modal over the panel. History replay rebuilds the plan, result files and used-tool chips.
- Localization (2026-11-15): the desktop UI defaults to Simplified Chinese with English kept as a switch inside a new Settings dialog (sidebar gear), alongside the theme choice; `renderer/i18n.js` holds 106 keys per locale, static markup uses data-i18n attributes and dynamic strings go through `t()`, language persists in localStorage and re-renders live (sessions, tree, timeline labels). CLI output stays English by repo convention (lowercase specific errors); localizing it is deferred.
- Schedules module (2026-11-15): zero-dependency cron parser (`src/schedule/cron.ts`, 5-field, ranges/lists/steps, dom/dow OR semantics), JSON store (`schedules.json` in the data dir, atomic writes), and a `Scheduler` that runs due entries headless under the unattended policy with per-entry allow rules, recording last status/session and recomputing nextRunAt. CLI: `altiora schedule list|add|remove|enable|disable|run-now|watch`. Desktop: sidebar "Schedules" entry opens a manager modal (add/enable/disable/run-now/delete) backed by new IPC channels; the scheduler starts with the app and stops on quit. Covered by cron/store/scheduler unit tests (149 root tests total).
- Home hero (2026-11-15): the empty state is a centered bilingual welcome slogan ("Altiora，你的工作助理" / "Altiora, your work assistant") with the composer centered beneath it and suggestion chips below; on first send the composer sinks to the bottom via a FLIP transform while the timeline takes over. The cluttered top-left was simplified by removing the sidebar permission segmented control (permission stays on the composer chip) and tightening brand/nav spacing. Verified offscreen via PrintWindow without stealing focus.
- Visual polish and rebrand (2026-11-16): the app mark is now a charcoal rounded square with a white twin-peak glyph (Altiora = "higher"), generated by `desktop/scripts/make-icons.py` and reused in the sidebar and home hero; installer art regenerated. Hover states unified on a softer `--hover` tone, keyboard focus rings and selection color added, layered shadows, composer focus glow, send-button press feedback, online-dot halo, and a global reduced-motion override. History replay now resolves each tool row's real name and input from the matching `tool_use` record instead of a literal "tool" label. Verified light/dark, home, timeline, panel, approval and preview via CDP-driven screenshots; README screenshots retaken.

## 3. Roadmap

Order stays MCP -> harness introspection -> checkpointing, but each milestone is smaller, has explicit acceptance criteria, and 10b depends on 10a rather than on all of M10.

### M9 - MCP stdio client (shipped in CLI 0.2.0)

Scope:

- Zero-dependency JSON-RPC client over newline-delimited stdio frames: initialize handshake, `tools/list`, `tools/call`. No resources, prompts or sampling in this milestone.
- One child process per configured server, spawned with argument arrays (never `shell: true`); `env`, `cwd`, `timeoutMs`, `enabled` honored from config.
- Servers start only when the project config is trusted; untrusted configs keep MCP disabled, matching the existing trust gate.
- Tool names exposed as `mcp_<server>_<tool>`; schemas mapped into the tool registry; results mapped to tool results with truncation limits applied.
- Permission rules apply to MCP tools like built-ins; unmatched MCP calls default to `ask`, `unattended` turns them into `deny`, and `auto`/`full` keep the ask or approve it.
- Server failure is isolated: a crashed or timed-out server marks its tools unavailable with a clear error, and never fails the whole run.
- Clean shutdown on run end and on abort; no orphan processes on Windows.

Acceptance criteria:

- Unit tests for frame parsing, handshake, tool mapping and name collisions.
- E2e test against a mock stdio MCP server: discovery, call, permission ask/deny, crash isolation, timeout.
- `npm test`, lint, typecheck, build all green; README documents configuration and trust behavior.

Out of scope: HTTP/SSE transports, resources, prompts, OAuth.

### M10a - doctor and skills (shipped in CLI 0.3.0)

Scope:

- `altiora doctor`: checks Node version, config validity and locations, API key env presence, provider `/models` reachability, workspace writability, session directory health. Machine-readable output with `--output-format json`.
- Skills: markdown skill files discovered from the user config directory and `.altiora/skills/`, listed by name and description, injected into context on demand; no code execution in this milestone.

Acceptance criteria: doctor detects each seeded fault in tests; skills load, cap and import rules mirror the AGENTS.md loader conventions; e2e shows a skill reaching model context.

### M10b - harness spec, hooks, fingerprints (shipped in CLI 0.3.0)

Scope:

- Versioned harness spec recorded per session (tool set, config fingerprint, harness version) so sessions can be compared against the harness that produced them.
- Library surface: document and stabilize the `runAgent` entry for embedding (the desktop app is the first consumer).
- Hooks: pre/post tool-call hooks declared in trusted config, executed as argument-array commands with timeout, output captured into the session log; hooks cannot bypass permissions.
- Input fingerprints on user turns for dedupe and replay comparison.

Acceptance criteria: spec round-trips through resume/fork/replay; hook failure modes (timeout, non-zero exit) are tested and logged; fingerprints stable across replay.

### M11 - checkpointing and /rewind (shipped in CLI 0.4.0)

Scope:

- Tools declare the resources they mutate; before a mutating call the harness snapshots those resources (copy-on-write into the session directory).
- `/rewind` in chat and `altiora sessions rewind` restore a chosen checkpoint and truncate the session log consistently; resume after rewind sees the restored state.
- Checkpoint storage is bounded (per-session cap, pruned oldest-first) and never leaves the user data directory.

Acceptance criteria: e2e covers write/edit/apply_patch/bash-declared resources, rewind across multiple checkpoints, and crash between snapshot and tool execution.

### M12 - provider breadth and model switching (shipped in CLI 0.4.0)

Scope:

- Native Anthropic adapter behind the same `Provider` interface; capability matrix from section 4 drives reasoning and tool-call handling. Gemini stays deferred until a concrete need.
- `altiora models` lists provider models with context windows; `/model` in chat and a model chip in the desktop composer switch models mid-session and re-discover limits.
- Per-model defaults (temperature, max output) resolved from config with CLI/env overrides.

Acceptance criteria: adapter contract tests run against recorded wire fixtures for both providers; switching models mid-session keeps the log replayable; desktop chip reflects the active model without restart.

### M13 - desktop experience parity (desktop 0.4.0)

Scope:

- Session management: rename (metadata record), pin, delete with confirmation, search across titles; workspace history with one-click switch (the sidebar project section).
- Skills and connections panels backed by M10a skills and M9 MCP config; read-only status first, editing later.
- Usage view from session stats (`/stats` parity): tokens per turn, tool counts, compaction history.
- Theme and density settings persisted per user; keyboard map documented; installer signing tracked separately.

Acceptance criteria: every panel action round-trips through the existing IPC bridge or a newly reviewed channel; no HTTP listener; desktop tests cover rename/pin/delete and workspace switch; screenshots refreshed.

Shipped in 0.4.0: session rename/pin/delete/search and workspace switching; the skills and connections panels render live runtime data through the `altiora:catalog` IPC (discovered skills with source and path, MCP servers with command, tool count and startup error), and the model setup card writes the config with an encrypted key and reloads the runtime. Remaining: usage view, density setting, keyboard map documentation, desktop tests for rename/pin/delete and workspace switch.

### Deferred, with triggers

- **Pointer-based compaction**: revisit only when summary-based compaction shows measured context loss in real sessions (track via `/stats` and replay diffs).
- **Cloud-specific auth for native adapters**: Vertex AI and Bedrock when their auth schemes become a target.
- **Installer code signing**: when a certificate budget is approved; until then the SmartScreen warning stays documented.
- **Browser UI, OS sandboxes, LSP, agent teams**: remain non-goals.

## 4. Kernel design optimization

Invariants (never traded away):

- The append-only JSONL log is the only source of truth; model context, titles, stats and checkpoints are projections of it.
- `src/core` emits `RunEvent` and never writes to stdout or imports providers/cli; wire formats stay in adapters.
- Permissions are enforced by the harness with `deny -> ask -> allow` first-match; `unattended` maps ask to deny, `auto` keeps risky asks, and `full` maps ask to allow; hooks and MCP can never bypass the engine.
- Zero runtime dependencies unless a change removes more code than it adds; Windows first-class (argument arrays, `path.relative` containment, no `shell: true`).

Optimizations, ordered by payoff:

1. **Additive event enrichment (M9).** `tool-call` carries declared resources and a start timestamp; `tool-result` carries `durationMs`; a `usage` event surfaces per-step token usage. Events stay a discriminated union; old logs replay unchanged because enrichment lives on events, not on stored records. Renderers (CLI and desktop) consume the same enriched stream.
2. **Session metadata as projection (done).** Titles derive from `turn/start`; future rename/pin metadata goes into a `notice`-style record so resume/fork/replay keep one code path. No sidecar databases.
3. **Provider capability matrix (M12).** One declared table per adapter: reasoning round-trip, tool-call chunk assembly, usage reporting, model listing. The core branches on capabilities, never on provider names.
4. **Compaction pointer mode (deferred, trigger-gated).** Keep summaries as the default; add pointer-based compaction only with measured context-loss evidence, and record both forms in the log so replay can compare them.
5. **Checkpoint resource declarations (M11).** Tools declare mutated resources once; the same declaration feeds permission patterns, checkpoint snapshots and the approval dialog, removing three parallel lists.
6. **Runtime as a library (M10b).** `buildRuntime`/`runAgent` become the documented embedding surface; the desktop service is the reference consumer and must not grow private core forks.

## 5. Cross-cutting work (before or alongside M9)

1. Fix the stale status section in AGENTS.md (done 2026-11-14: now reflects M0-M8 shipped and M9-M13 next).
2. Add root `npm run build`, desktop typecheck and desktop tests to CI; keep the OS/Node matrix (done 2026-11-14: root build step plus a desktop job with its own npm ci/build/typecheck/test).
3. Tag the existing 0.1.0 release commit `v0.1.0`; tag every future release per RELEASING.md.
4. Keep the zero-runtime-dependency rule: MCP client, skills and hooks must not add runtime deps without removing more code than they add.

## 6. Desktop frontend design (Qianwen-app language)

Reference: the Qianwen desktop app screenshot supplied by the user (2026-11-14). The redesign borrows its layout grammar and restraint, not its brand: a quiet warm-gray canvas, one narrow sidebar, a centered reading column, and a floating pill composer.

Layout:

- Left sidebar (264px, collapsible): brand row; "New task" primary row; navigation rows for Skills and Connections (status panels, read-only until M13); a Projects section listing the active workspace with its sessions grouped beneath (title from the log, relative time, active highlight); a Tasks section live-fed by `todo_write` with pending/in-progress/completed markers; footer with version and theme toggle.
- Main column: minimal top bar (sidebar toggle, session title, workspace chip, status dot, files-panel toggle); a centered 760px activity stream; floating composer pinned to the bottom with a soft shadow and 16px radius.
- Right files panel: unchanged tree + read-only preview, restyled to the same tokens.

Activity stream (the core surface):

- Each run opens with a live status line: spinner + "Running m s" while busy, settling to "Completed in m s" or the stop reason; the line is a collapse toggle for the whole run.
- Thinking renders as a gray collapsible row ("Thinking" / "Thought for N chars") with the reasoning text inside; it auto-collapses when the answer starts unless the user touched it.
- Tool calls render as compact rows: verb-first label derived from the tool name and input ("Read src/core/loop.ts", "Ran npm test", "Edited 2 files"), a status dot (running/ok/error/denied), and an expandable output pane. Consecutive rows group visually; errors use the danger tone, denials the warning tone.
- Assistant answers are plain reading text with lightweight Markdown (headings, lists, code blocks, inline code, links rendered as text-only for CSP safety); user messages are right-aligned soft bubbles.
- Compaction and system notices are centered hairline chips.

Composer:

- Auto-growing textarea (1-8 rows), Enter sends, Shift+Enter newline.
- Bottom row inside the pill: attach-style "+" opens the workspace picker; permission-mode chip opens a menu for default/plan/auto/full; model chip shows the active model (switching arrives with M12); right side holds the send button, which becomes a square stop button while running.
- Below the pill: a one-line hint "Enter to send - Shift+Enter for a new line" and the session's token estimate when available.

Visual tokens:

- Light: canvas #f7f7f8, sidebar #f2f2f3, surface #ffffff, ink #1a1c1e, muted #8a8f98, hairline #e6e7ea; accent electric blue #2f6bff; success #16a34a; warning #d97706; danger #dc2626; thinking gray #9aa0a6.
- Dark: canvas #17181a, sidebar #1e2023, surface #232529, ink #edeef0, muted #9ba1a8, hairline #33363b; same accents lifted for contrast.
- Type: system UI stack, 13px base, 15px answers, tabular numerals for timers; radius 10-16px; shadows only on the composer and modals; scrollbars styled to the palette in both themes.
- Motion: 120-160ms ease-out for collapses and hovers; spinner is a rotating arc; no sound (a work tool stays silent).

Behavioral guarantees:

- All existing IPC channels keep their payloads; the redesign is renderer-only plus the additive `title` field on session summaries.
- Approval modal, preview modal, keyboard map (Ctrl+B sidebar, Ctrl+Shift+B files, Esc/Enter in modal) and localStorage persistence are preserved.
- The empty state shows the brand mark, a one-line prompt and three suggestion chips that fill the composer (real prompts, not placeholders).

## 7. Release checklist (per milestone)

1. All local gates green, including desktop.
2. Version bump in `package.json` (and desktop when its behavior changes).
3. README status and roadmap updated.
4. `npm pack --dry-run` contents inspected.
5. Publish, then `npm view altiora-agent version` and a clean-directory `npx` smoke test.
6. Tag the release commit.