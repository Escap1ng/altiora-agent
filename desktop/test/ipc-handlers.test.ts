import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { resolveAppPaths } from "../core-dist/config/paths.js";
import { openSession } from "../core-dist/session/log.js";
import { loadSchedules } from "../core-dist/schedule/store.js";
import { resolveRealWithinRoot, resolveWithinRoot } from "../dist/workspace-path.js";
import { registerAgentHandlers } from "../dist/ipc/agent.js";
import { handler, createIpcRegistry } from "../dist/ipc/registry.js";
import { registerScheduleHandlers } from "../dist/ipc/schedules.js";
import { registerSessionHandlers } from "../dist/ipc/sessions.js";
import { registerTerminalHandlers } from "../dist/ipc/terminal.js";
import { registerWorkspaceHandlers } from "../dist/ipc/workspace.js";
import { stringPayload } from "../dist/ipc-payloads.js";

const cleanups: string[] = [];

after(async () => {
  await Promise.all(cleanups.map((directory) => rm(directory, { recursive: true, force: true })));
});

async function tempDir(prefix: string): Promise<string> {
  const directory = await realpath(await mkdtemp(join(tmpdir(), prefix)));
  cleanups.push(directory);
  return directory;
}

interface OkResult {
  ok: boolean;
  message?: string;
  [key: string]: unknown;
}

function makeSession(directory: string, id: string, input: string): void {
  const log = openSession(directory, id);
  log.append({
    t: "session/start",
    id,
    cwd: directory,
    model: "m",
    provider: "openai-compat",
    harnessVersion: "test",
  });
  log.append({ t: "turn/start", turn: 1, input });
}

test("registry validates payloads and rejects duplicate or unknown channels", async () => {
  const registry = createIpcRegistry();
  const seen: unknown[] = [];
  registry.register(
    "test:echo",
    handler(stringPayload("value"), (value) => {
      seen.push(value);
      return { ok: true, value };
    }),
  );
  const ok = (await registry.invoke("test:echo", "hi")) as { ok: boolean; value: string };
  assert.equal(ok.ok, true);
  assert.equal(ok.value, "hi");
  const invalid = (await registry.invoke("test:echo", "")) as OkResult;
  assert.equal(invalid.ok, false);
  assert.equal(typeof invalid.message, "string");
  assert.deepEqual(seen, ["hi"]);
  assert.throws(() => registry.register("test:echo", () => 0), /duplicate ipc channel/);
  await assert.rejects(() => registry.invoke("test:missing", 1), /unknown ipc channel/);
});

test("session handlers rename, delete and refuse the open or running session", async () => {
  const directory = await tempDir("altiora-ipc-sessions-");
  makeSession(directory, "s_open", "first");
  makeSession(directory, "s_other", "second");
  const state = { running: false, current: "s_open" };
  const service = {
    sessions: () => [{ id: "s_open" }, { id: "s_other" }],
    sessionDirectory: () => directory,
    isRunning: () => state.running,
    state: () => ({ sessionId: state.current, workspace: directory }),
  };
  const registry = createIpcRegistry();
  registerSessionHandlers(registry, { service: () => service, startupError: () => undefined });

  const renamed = (await registry.invoke("altiora:session-rename", {
    id: "s_other",
    title: "Renamed",
  })) as OkResult;
  assert.equal(renamed.ok, true);
  assert.match(await readFile(join(directory, "s_other.jsonl"), "utf8"), /"title":"Renamed"/);

  const invalidRename = (await registry.invoke("altiora:session-rename", {
    id: "s_other",
    title: 7,
  })) as OkResult;
  assert.equal(invalidRename.ok, false);

  const refusedOpen = (await registry.invoke("altiora:session-delete", "s_open")) as OkResult;
  assert.equal(refusedOpen.ok, false);
  assert.match(refusedOpen.message ?? "", /cannot delete the open session/);

  state.running = true;
  const refusedRunning = (await registry.invoke("altiora:session-delete", "s_other")) as OkResult;
  assert.equal(refusedRunning.ok, false);
  assert.equal(existsSync(join(directory, "s_other.jsonl")), true);
  state.running = false;

  const deleted = (await registry.invoke("altiora:session-delete", "s_other")) as OkResult;
  assert.equal(deleted.ok, true);
  assert.equal(existsSync(join(directory, "s_other.jsonl")), false);

  const noService = createIpcRegistry();
  registerSessionHandlers(noService, { service: () => undefined, startupError: () => "boot failed" });
  const unavailable = (await noService.invoke("altiora:open-session", "s_open")) as OkResult;
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.message, "boot failed");
});

test("workspace containment allows ..name files and blocks escapes", async () => {
  const root = await tempDir("altiora-ipc-root-");
  const sibling = await tempDir("altiora-ipc-sibling-");
  await writeFile(join(root, "..dotfile"), "inside");
  await writeFile(join(sibling, "secret.txt"), "outside");

  assert.notEqual(resolveWithinRoot(root, "..dotfile"), undefined);
  assert.notEqual(resolveWithinRoot(root, ""), undefined);
  assert.equal(resolveWithinRoot(root, "..\\escape"), undefined);
  assert.equal(resolveWithinRoot(root, "../escape"), undefined);
  assert.equal(resolveWithinRoot(root, join(sibling, "secret.txt")), undefined);

  const inside = await resolveRealWithinRoot(root, "..dotfile");
  assert.equal(inside.ok, true);
  const escaped = await resolveRealWithinRoot(root, join(sibling, "secret.txt"));
  assert.equal(escaped.ok, false);
  assert.equal(escaped.ok === false ? escaped.reason : "", "escape");
  const missing = await resolveRealWithinRoot(root, "missing.txt");
  assert.equal(missing.ok, false);
  assert.equal(missing.ok === false ? missing.reason : "", "missing");

  const linkPath = join(root, "link-out");
  try {
    await symlink(sibling, linkPath, "junction");
    const viaLink = await resolveRealWithinRoot(root, "link-out/secret.txt");
    assert.equal(viaLink.ok, false);
    assert.equal(viaLink.ok === false ? viaLink.reason : "", "escape");
  } catch {
    // symlink creation can be denied on unprivileged Windows accounts
  }
});

test("workspace handlers enforce containment and report cancel and running states", async () => {
  const root = await tempDir("altiora-ipc-ws-");
  const sibling = await tempDir("altiora-ipc-ws-sibling-");
  await mkdir(join(root, "sub"));
  await writeFile(join(root, "note.txt"), "hello");
  await writeFile(join(root, "..dotfile"), "dot");
  await writeFile(join(sibling, "outside.txt"), "secret");
  const env = { ...process.env, ALTIORA_CONFIG_DIR: join(root, ".config"), ALTIORA_DATA_DIR: join(root, ".data") };
  const opened: string[] = [];
  const state = { running: false };
  const switched: string[] = [];
  const registry = createIpcRegistry();
  registerWorkspaceHandlers(registry, {
    service: () => ({ state: () => ({ workspace: root }) }),
    startupError: () => undefined,
    isRunning: () => state.running,
    paths: () => resolveAppPaths(env),
    switchWorkspace: async (cwd: string) => {
      switched.push(cwd);
      return { ok: true, state: { workspace: cwd } };
    },
    pickDirectory: async () => undefined,
    openPath: async (target: string) => {
      opened.push(target);
      return "";
    },
  });

  const content = (await registry.invoke("altiora:read-file", "note.txt")) as OkResult;
  assert.equal(content.ok, true);
  assert.equal(content.content, "hello");
  const dot = (await registry.invoke("altiora:read-file", "..dotfile")) as OkResult;
  assert.equal(dot.ok, true);
  assert.equal(dot.content, "dot");
  const escape = (await registry.invoke("altiora:read-file", "../outside.txt")) as OkResult;
  assert.equal(escape.ok, false);
  assert.match(escape.message ?? "", /escapes/);
  const outsideAbsolute = (await registry.invoke("altiora:read-file", join(sibling, "outside.txt"))) as OkResult;
  assert.equal(outsideAbsolute.ok, false);
  const missing = (await registry.invoke("altiora:read-file", "nope.txt")) as OkResult;
  assert.equal(missing.ok, false);
  assert.match(missing.message ?? "", /not found/);

  const listed = (await registry.invoke("altiora:list-dir", "")) as OkResult;
  assert.equal(listed.ok, true);
  assert.ok(Array.isArray(listed.entries));
  const listEscape = (await registry.invoke("altiora:list-dir", "..")) as OkResult;
  assert.equal(listEscape.ok, false);

  const openedFolder = (await registry.invoke("altiora:open-folder", "")) as OkResult;
  assert.equal(openedFolder.ok, true);
  assert.equal(opened[0], root);

  const cancel = (await registry.invoke("altiora:pick-workspace")) as OkResult;
  assert.equal(cancel.canceled, true);

  state.running = true;
  const busy = (await registry.invoke("altiora:open-workspace", root)) as OkResult;
  assert.equal(busy.ok, false);
  assert.match(busy.message ?? "", /stop the current turn first/);
  const busyPick = (await registry.invoke("altiora:pick-workspace")) as OkResult;
  assert.equal(busyPick.ok, false);
  state.running = false;

  const missingWorkspace = (await registry.invoke("altiora:open-workspace", join(root, "nope"))) as OkResult;
  assert.equal(missingWorkspace.ok, false);
  const switchedResult = (await registry.invoke("altiora:open-workspace", root)) as OkResult;
  assert.equal(switchedResult.ok, true);
  assert.deepEqual(switched, [root]);
});

test("terminal handlers constrain cwd to the workspace", async () => {
  const root = await tempDir("altiora-ipc-term-");
  await mkdir(join(root, "sub"));
  const started: string[] = [];
  const written: string[] = [];
  let stopped = false;
  const emitted: { channel: string; payload: unknown }[] = [];
  const registry = createIpcRegistry();
  registerTerminalHandlers(registry, {
    workspaceRoot: () => root,
    start: (cwd, events) => {
      started.push(cwd);
      events.data("out");
      return { ok: true, cwd };
    },
    write: (line) => {
      written.push(line);
      return true;
    },
    stop: () => {
      stopped = true;
    },
    emit: (channel, payload) => emitted.push({ channel, payload }),
  });

  const def = (await registry.invoke("altiora:terminal-start", undefined)) as OkResult;
  assert.equal(def.ok, true);
  assert.deepEqual(started, [root]);
  const sub = (await registry.invoke("altiora:terminal-start", "sub")) as OkResult;
  assert.equal(sub.ok, true);
  assert.equal(started[1], join(root, "sub"));
  const escape = (await registry.invoke("altiora:terminal-start", "../elsewhere")) as OkResult;
  assert.equal(escape.ok, false);
  assert.equal(started.length, 2);

  const input = (await registry.invoke("altiora:terminal-input", "dir")) as OkResult;
  assert.equal(input.ok, true);
  assert.deepEqual(written, ["dir"]);
  const stop = (await registry.invoke("altiora:terminal-stop")) as OkResult;
  assert.equal(stop.ok, true);
  assert.equal(stopped, true);
  assert.ok(emitted.some((entry) => entry.channel === "altiora:terminal-data"));
});

test("schedule handlers validate, add, toggle, run and remove entries", async () => {
  const dataDir = await tempDir("altiora-ipc-sched-");
  const runIds: string[] = [];
  const registry = createIpcRegistry();
  registerScheduleHandlers(registry, {
    dataDir: () => dataDir,
    workspace: () => dataDir,
    scheduler: () =>
      ({
        runNow: async (id: string) => {
          runIds.push(id);
          return { ok: true, sessionId: "s_run" };
        },
      }) as never,
  });

  const invalid = (await registry.invoke("altiora:schedule-add", {
    name: "",
    cron: "*/5 * * * *",
    prompt: "x",
  })) as OkResult;
  assert.equal(invalid.ok, false);
  const badCron = (await registry.invoke("altiora:schedule-add", {
    name: "bad",
    cron: "not-a-cron",
    prompt: "x",
  })) as OkResult;
  assert.equal(badCron.ok, false);

  const added = (await registry.invoke("altiora:schedule-add", {
    name: "daily",
    cron: "*/5 * * * *",
    prompt: "check",
    allow: ["read"],
  })) as OkResult & { entry: { id: string; enabled: boolean } };
  assert.equal(added.ok, true);
  assert.equal(loadSchedules(dataDir).length, 1);
  const id = added.entry.id;

  const toggled = (await registry.invoke("altiora:schedule-toggle", { id, enabled: false })) as OkResult;
  assert.equal(toggled.ok, true);
  assert.equal(loadSchedules(dataDir)[0]?.enabled, false);
  const unknownToggle = (await registry.invoke("altiora:schedule-toggle", {
    id: "sch_missing",
    enabled: true,
  })) as OkResult;
  assert.equal(unknownToggle.ok, false);

  const run = (await registry.invoke("altiora:schedule-run", id)) as OkResult;
  assert.equal(run.ok, true);
  assert.deepEqual(runIds, [id]);

  const removed = (await registry.invoke("altiora:schedule-remove", id)) as OkResult;
  assert.equal(removed.ok, true);
  const removedAgain = (await registry.invoke("altiora:schedule-remove", id)) as OkResult;
  assert.equal(removedAgain.ok, false);
  assert.equal(loadSchedules(dataDir).length, 0);

  const listed = (await registry.invoke("altiora:schedules")) as unknown[];
  assert.deepEqual(listed, []);
});

test("agent handlers validate prompts and modes before touching the service", async () => {
  const runs: string[] = [];
  const modes: string[] = [];
  const service = {
    state: () => ({ workspace: "D:/w", sessionId: "s" }),
    catalog: () => ({ skills: [], connections: [] }),
    run: async (prompt: string) => {
      runs.push(prompt);
      return { ok: true, stopReason: "completed" };
    },
    abort: () => undefined,
    setMode: (mode: string) => modes.push(mode),
    setWorkMode: () => undefined,
    switchModel: async () => ({ ok: true }),
    resolveConfirm: () => true,
  };
  const registry = createIpcRegistry();
  registerAgentHandlers(registry, {
    service: () => service,
    startupError: () => undefined,
    gitStatus: async () => ({ repo: false }),
    applyTitlebarTheme: () => ({ ok: true }),
    presets: () => [],
    configureModel: async () => ({ ok: true }),
    pickSavePath: async () => undefined,
    pickOpenPath: async () => undefined,
    paths: () => ({ memoryFile: "m", configDir: "c" }),
  });

  const blank = (await registry.invoke("altiora:run", "   ")) as OkResult;
  assert.equal(blank.ok, false);
  assert.equal(runs.length, 0);
  const run = (await registry.invoke("altiora:run", "  hi  ")) as OkResult;
  assert.equal(run.ok, true);
  assert.deepEqual(runs, ["hi"]);

  const badMode = (await registry.invoke("altiora:set-mode", "root")) as OkResult;
  assert.equal(badMode.ok, false);
  const goodMode = (await registry.invoke("altiora:set-mode", "auto")) as OkResult;
  assert.equal(goodMode.ok, true);
  assert.deepEqual(modes, ["auto"]);

  const badWorkMode = (await registry.invoke("altiora:set-work-mode", "latin")) as OkResult;
  assert.equal(badWorkMode.ok, false);
  const badConfirm = (await registry.invoke("altiora:confirm-response", { id: "c", approved: "yes" })) as OkResult;
  assert.equal(badConfirm.ok, false);
  const exported = (await registry.invoke("altiora:memory-export")) as OkResult;
  assert.equal(exported.canceled, true);
});
