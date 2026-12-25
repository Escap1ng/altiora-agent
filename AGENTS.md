# AGENTS.md

Repository conventions for agents working in this codebase.

Project: Altiora. Package `altiora-agent`, binary `altiora`.

## Stack

- Node.js 22.18+, ESM only, TypeScript executed directly by Node in development.
- Build with `tsc -p tsconfig.build.json`; output in `dist/`.
- No runtime dependencies at M0. Add one only when it removes more code than it adds.
- Tests use `node:test` and `node:assert/strict`. No test framework.

## TypeScript constraints

- `erasableSyntaxOnly` is on: no enums, no namespaces, no parameter properties.
- Relative imports include the `.ts` extension (`../config/paths.ts`); the build rewrites them to `.js`.
- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` are enabled. Do not weaken them.

## Layout rules

- `src/core` must not import from `src/providers` or `src/cli`. Provider wire formats stay in adapters and are converted at the boundary.
- Loop code emits `RunEvent` objects; renderers consume them. Never write to stdout from `src/core`.
- All filesystem paths go through `path.resolve`/`path.join`. Permission containment compares paths with `path.relative` on case-insensitive platforms.

## Style

- No emojis anywhere in files, tests, or output.
- Comments only for non-obvious constraints; do not narrate what the code does.
- Error messages are lowercase, specific, and name the offending value.
- Windows is a first-class platform: never use `shell: true`, never inline a script into a command string.

## Commands

```sh
node src/cli/main.ts --help
npm test
npm run lint
npm run typecheck
npm run build
```

## Status

M0-M8 shipped: agent loop, tools and permission engine; JSONL sessions with resume/fork; AGENTS.md memory and compaction; subagents, webfetch and apply_patch; interactive chat with `/stats` `/compress` `/model`; context-window discovery; Electron desktop shell with a docked progress panel; a schedules module (cron parser, JSON store, headless unattended runner) exposed via `altiora schedule` and a desktop Schedules manager. `altiora-agent@0.4.2` is tagged on GitHub but not yet published to npm (0.4.0 remains the latest npm package). M9 (zero-dependency MCP stdio client, tools-only, trust-gated, `mcp_<server>_<tool>` naming) shipped in 0.2.0. M10a/M10b (doctor, Markdown skills, harness spec, tool hooks, turn fingerprints) shipped in 0.3.0. M11 (declared-resource checkpoints, `sessions rewind` and chat `/rewind`) shipped in 0.4.0. A 2026-12-07 optimization pass (MA-MD), shipped in 0.4.0, adds context masking with `grep_history`, routed subagent profiles with parallel task calls, an optional planner-executor strategy, and a rebuilt desktop layout (rail, session pane with pinned groups, task monitor at Ctrl+Shift+S). M12 (native Anthropic and Gemini adapters, vendor presets for DeepSeek/Qwen/Kimi/Zhipu/MiniMax/MiMo/xAI/OpenCode/OpenCode Go/OpenRouter, provider-aware model discovery, `altiora models`, mid-session `/model` switching and the desktop model chip) shipped in 0.4.0, together with the model setup card and four permission modes (ask, plan, auto approve, full access). M13 (desktop parity) is in progress: the skills and connections panels now read live runtime data through `altiora:catalog`; session rename/pin/delete/search and workspace switching already ship in the desktop shell. Remaining M13 items: usage view, density setting, keyboard map documentation, desktop tests for rename/pin/delete and workspace switch; see docs/PLAN.md.

## Desktop UI direction (agreed and implemented 2026-12-07)

- Light theme goes pure white: `--canvas #ffffff`, neutral gray blocks for layering instead of hairlines, accent stays `#16a36a`. The sidebar brand mark uses the monochrome tile (black with white peaks; inverted in dark theme), not the green gradient; the green hero tile remains the accent. Sidebar is neutral light gray `#f4f4f5` (user rejected a green tint); dark theme sidebar is a lighter layer `#232529` over canvas `#17181a`. Dark theme kept.
- Remove the 52px dark rail; the left column becomes a single Qoder-style sidebar: sidebar toggle, search, theme toggle and app menu sit at the top-left of the drag strip, the Altiora wordmark and a three-button mode bar in the sidebar brand slot, then new task and automations, pinned/workspaces sections in the middle with sessions nested under their workspace (current expanded, others lazy, 24px indent, no timestamps); skills/connections/settings/about live in the app menu, with the version shown in About; smooth animated collapse (Ctrl+B). No bottom status bar and no topbar status pill (both removed by user decision); model and context remain in the composer chip and environment panel. The composer permission chip (shield + label + chevron) opens a wide menu with 每次询问 / 计划只读 / 自动审批 / 完全访问, mapped to engine modes default/plan/auto/full; auto mode asks only for risky commands, MCP calls and out-of-workspace paths, while full access approves every ask that deny rules do not block.
- Workspaces are remembered in localStorage (`altiora.workspaces`, `altiora.wsPins`), can be pinned, switched by click, and removed; switching uses `altiora:open-workspace` IPC reusing the pick-workspace rebuild path. The add button opens a workspace dialog (folder via `altiora:pick-folder`, name, 16 icon glyphs, 14 colors) whose choices persist on the entry and drive the colored row icon; unset entries get a deterministic hash default. The row "..." menu also edits icon/color/name.
- Row interactions borrow structure from Qoder screenshots only: workspace hover card (name, session count, path, pin), per-row "..." context menu (session: rename/pin/delete; workspace: pin/open folder/customize/remove), section headers with collapse/sort/add. Selected session is a filled neutral block, no accent bar. Batch, unread, side-task and archive are out of scope (no backend concept).
- Session rename/delete need new backend: a `session/rename` record type plus `renameSession`/`deleteSession` in `src/session/store.ts` (delete also removes the checkpoint root and sidecar logs; refuse the open or running session).
- Interactive controls stay readable: a darker `--icon` tone (#5f656d light / #b6bcc3 dark), 32px icon buttons (28px in the drag strip and section heads), 14px sidebar rows, a 13.5px three-button mode bar, a 36px search field, and 13.5px modal buttons. Small or faint action targets were rejected on 2026-12-09.
- Motion and feel (agreed 2026-12-25): modals enter with a 160ms scrim fade plus 180ms card rise/scale (close stays instant); rows, icon buttons, nav rows, segment tabs and template links carry press feedback; ws-card and notice reuse the 120ms menu-in curve; the three segmented bars slide a measured thumb (220ms house curve); six rectangular surfaces (modal, workarea, composer-card, ws-card, ctx-menu, tpl-card) use continuous-curvature corners via `corner-shape: superellipse(2.5)` (CSS k = n/2, so this is the n=5 squircle; k=5 clamps visually to square corners), while capsules and segment thumbs keep semicircular ends.
- Sidebar list type is deliberately small: session titles 13px, workspace names 13.5px/500, section heads 12px muted. This is an explicit exception to the >=17px body rule and applies to sidebar lists only. Serif is confined to conversation text (`.answer`, `.msg.user`); every other surface stays sans regardless of the font setting, which is labelled "conversation font".
- The 自动化 modal (`#schedules`) has 自动化 and 模板 tabs. The template tab lists eight preset read-only schedules (online issue report, security scan, tech brief, stale branches, lunch picks, competitor watch, read-only sync, side-project check) with descriptions and recommended cron; 使用模板 opens `#sched-tpl`, a two-column 从模板创建自动化 dialog with an editable prompt, local-only execution (cloud marked unsupported), cron, and allow rules. Creating never runs immediately; it calls `altiora:schedule-add` and returns to the list.
- Three work modes keep internal keys main/research/modeling but display Chinese names 通用/科研/三维 (English UI: General/Research/3D; renamed from Latin Fabrica/Quaestio/Forma on 2026-12-08). The sidebar shows a three-button segmented bar directly under the Altiora wordmark; there is no collapsed or fullscreen mode dropdown. `src/core/modes.ts` holds the per-mode system-prompt addendum (modeling is empty for now; a new auto-3D-modeling prompt set is planned), appended per run by the desktop AgentService so switching never rebuilds the runtime or pollutes session titles. Mode persists in localStorage `altiora.workMode`. Each mode also swaps the home slogan/sub copy and the accent palette via `html[data-work-mode]`: main green #16a36a, research blue #2563eb, modeling purple #6e56cf, with lighter dark-theme variants (#22c07e / #5b9bff / #a78bfa); the home mark gradient follows the accent.
- The composer model chip opens a profile menu backed by `altiora:set-model`; switching is refused while a turn runs and updates the chip, environment panel and window source from the returned state. The menu always ends with 模型管理, which opens the model setup card: vendor presets from `altiora:model-presets` with suggested model IDs, model and API key fields, and `altiora:configure-model`, which writes the config (timestamped backup), stores the key through Electron `safeStorage` in `credentials.json`, and reloads the runtime in place. With no model configured the composer stays disabled and startup opens nothing; setup is reached from the model chip menu.
- Global memory import/export lives in the desktop settings dialog; `desktop/src/memory-store.ts` owns validation, backup (`<configDir>/backups/AGENTS.md.<ts>.md`) and write; `loadMemory` reports per-file chars/truncation and `/stats` prints a memory line.
- The system caption row (minimize/maximize/close) is part of the client area: `titleBarStyle: "hidden"` + `titleBarOverlay` colored exactly like the sidebar (`#ececee` light / `#2a2d31` dark, updated via `altiora:titlebar-theme` on theme change); a 40px `.drag-strip` in the same gray carries the drag region. The app topbar below stays canvas-colored (user decision: only the caption row matches the sidebar).
- A second docked right panel "tools" (`Ctrl+Shift+T`, topbar grid icon) holds card rows borrowing the Qoder tools-panel structure: quick-open workspace file (`Ctrl+Alt+E`, recursive listDir walk capped 400, filter + preview), open workspace folder, new task, task monitor, skills, connections. Tools and monitor are mutually exclusive. The skills and connections cards open read-only catalog panels backed by `altiora:catalog` (discovered skills with source and path; MCP servers with command, tool count and startup error). Side-task, built-in browser, review and terminal cards are deliberately absent (no backend).
