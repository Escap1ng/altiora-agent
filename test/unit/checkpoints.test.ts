import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { runTool } from "../../src/core/tool-runner.ts";
import { createPermissionEngine } from "../../src/permissions/engine.ts";
import { checkpointRoot, rewindSession, snapshotResources } from "../../src/session/checkpoints.ts";
import { openSession } from "../../src/session/log.ts";
import { createRegistry, type ToolContext } from "../../src/tools/registry.ts";
import { writeTool } from "../../src/tools/write.ts";

const cleanups: string[] = [];

after(() => {
  for (const directory of cleanups) rmSync(directory, { recursive: true, force: true });
});

function workspace(): string {
  const directory = mkdtempSync(join(tmpdir(), "altiora-checkpoints-"));
  cleanups.push(directory);
  return directory;
}

const options = (cwd: string) => ({
  directory: join(cwd, ".sessions"),
  sessionId: "s_test",
  workspace: cwd,
  platform: process.platform,
});

function seedLog(cwd: string, callIds: string[]): void {
  mkdirSync(join(cwd, ".sessions"), { recursive: true });
  const log = openSession(join(cwd, ".sessions"), "s_test");
  log.append({
    t: "session/start",
    id: "s_test",
    cwd,
    model: "m",
    provider: "p",
    harnessVersion: "0",
  });
  log.append({ t: "turn/start", turn: 1, input: "go" });
  for (const callId of callIds) {
    log.append({ t: "tool/call", step: 0, callId, name: "write", input: {} });
    log.append({ t: "checkpoint", callId, tool: "write", seq: 0, paths: [] });
    log.append({ t: "tool/result", step: 0, callId, status: "ok", output: "ok", truncated: false, durationMs: 1 });
  }
}

test("snapshots an existing file and restores it on rewind", async () => {
  const cwd = workspace();
  const file = join(cwd, "a.txt");
  writeFileSync(file, "one");
  seedLog(cwd, ["c1"]);

  const manifest = await snapshotResources([file], { callId: "c1", tool: "write", step: 0 }, options(cwd));
  assert.deepEqual(manifest.entries, [
    { path: file, existed: true, stored: join("files", "0") },
  ]);

  writeFileSync(file, "two");
  const result = await rewindSession({ directory: join(cwd, ".sessions"), sessionId: "s_test" });
  assert.equal(readFileSync(file, "utf8"), "one");
  assert.deepEqual(result.restored, [file]);
  assert.equal(result.removed.length, 0);
});

test("rewind deletes files that did not exist at the checkpoint", async () => {
  const cwd = workspace();
  const file = join(cwd, "new.txt");
  seedLog(cwd, ["c1"]);

  const manifest = await snapshotResources([file], { callId: "c1", tool: "write", step: 0 }, options(cwd));
  assert.deepEqual(manifest.entries, [{ path: file, existed: false }]);
  writeFileSync(file, "created");

  const result = await rewindSession({ directory: join(cwd, ".sessions"), sessionId: "s_test" });
  assert.equal(existsSync(file), false);
  assert.deepEqual(result.removed, [file]);
});

test("resources outside the workspace are not snapshotted", async () => {
  const cwd = workspace();
  const outside = mkdtempSync(join(tmpdir(), "altiora-outside-"));
  cleanups.push(outside);
  const file = join(outside, "x.txt");
  writeFileSync(file, "outside");
  seedLog(cwd, ["c1"]);

  const manifest = await snapshotResources([file, "echo hi"], { callId: "c1", tool: "bash", step: 0 }, options(cwd));
  assert.deepEqual(manifest.entries, []);
  writeFileSync(file, "changed");
  await rewindSession({ directory: join(cwd, ".sessions"), sessionId: "s_test" });
  assert.equal(readFileSync(file, "utf8"), "changed");
});

test("checkpoint storage is pruned oldest-first", async () => {
  const cwd = workspace();
  seedLog(cwd, ["c1", "c2", "c3"]);
  const opts = { ...options(cwd), maxCheckpoints: 2 };
  for (const callId of ["c1", "c2", "c3"]) {
    await snapshotResources([], { callId, tool: "bash", step: 0 }, opts);
  }
  const dirs = readdirSync(checkpointRoot(opts.directory, opts.sessionId)).sort();
  assert.deepEqual(dirs, ["000002", "000003"]);
});

test("rewind truncates the log before the checkpoint's tool call", async () => {
  const cwd = workspace();
  seedLog(cwd, ["c1", "c2"]);
  await snapshotResources([], { callId: "c2", tool: "bash", step: 0 }, options(cwd));

  const result = await rewindSession({ directory: join(cwd, ".sessions"), sessionId: "s_test" });
  assert.equal(result.droppedRecords, 3);
  const raw = readFileSync(join(cwd, ".sessions", "s_test.jsonl"), "utf8").trim().split("\n");
  const types = raw.map((line) => (JSON.parse(line) as { t: string; callId?: string }).t);
  assert.deepEqual(types, ["session/start", "turn/start", "tool/call", "checkpoint", "tool/result"]);
});

test("rewind removes the target and later checkpoints but keeps earlier ones", async () => {
  const cwd = workspace();
  seedLog(cwd, ["c1", "c2", "c3"]);
  for (const callId of ["c1", "c2", "c3"]) {
    await snapshotResources([], { callId, tool: "bash", step: 0 }, options(cwd));
  }
  await rewindSession({ directory: join(cwd, ".sessions"), sessionId: "s_test", to: 2 });
  const dirs = readdirSync(checkpointRoot(join(cwd, ".sessions"), "s_test")).sort();
  assert.deepEqual(dirs, ["000001"]);
});

test("rewind reports a missing checkpoint", async () => {
  const cwd = workspace();
  seedLog(cwd, ["c1"]);
  await snapshotResources([], { callId: "c1", tool: "bash", step: 0 }, options(cwd));
  await assert.rejects(
    rewindSession({ directory: join(cwd, ".sessions"), sessionId: "s_test", to: 9 }),
    /checkpoint not found: 9/,
  );
  await assert.rejects(
    rewindSession({ directory: join(cwd, ".sessions"), sessionId: "missing" }),
    /no checkpoints/,
  );
});

test("rewind deletes sidecars for dropped task calls", async () => {
  const cwd = workspace();
  mkdirSync(join(cwd, ".sessions"), { recursive: true });
  const log = openSession(join(cwd, ".sessions"), "s_test");
  log.append({ t: "session/start", id: "s_test", cwd, model: "m", provider: "p", harnessVersion: "0" });
  log.append({ t: "turn/start", turn: 1, input: "go" });
  log.append({ t: "tool/call", step: 0, callId: "c1", name: "write", input: {} });
  log.append({ t: "checkpoint", callId: "c1", tool: "write", seq: 0, paths: [] });
  log.append({ t: "tool/result", step: 0, callId: "c1", status: "ok", output: "ok", truncated: false, durationMs: 1 });
  log.append({ t: "tool/call", step: 1, callId: "c2", name: "task", input: {} });
  writeFileSync(join(cwd, ".sessions", "s_test.agent-c2.jsonl"), "{}\n");

  await snapshotResources([], { callId: "c1", tool: "write", step: 0 }, options(cwd));
  await rewindSession({ directory: join(cwd, ".sessions"), sessionId: "s_test", to: 1 });

  assert.equal(existsSync(join(cwd, ".sessions", "s_test.agent-c2.jsonl")), false);
});

test("runTool snapshots declared resources before executing a write", async () => {
  const cwd = workspace();
  mkdirSync(join(cwd, ".sessions"), { recursive: true });
  const log = openSession(join(cwd, ".sessions"), "s_test");
  log.append({ t: "turn/start", turn: 1, input: "go" });
  log.append({ t: "tool/call", step: 0, callId: "c1", name: "write", input: {} });

  const context: ToolContext = {
    cwd,
    platform: process.platform,
    signal: new AbortController().signal,
    maxOutputChars: 1000,
    bash: { shell: "auto", timeoutMs: 1000 },
    todos: [],
  };
  const outcome = await runTool(
    { id: "c1", name: "write", input: { path: "out.txt", content: "v1" } },
    context,
    {
      registry: createRegistry([writeTool]),
      permissions: createPermissionEngine({
        mode: "unattended",
        rules: [{ tool: "write", effect: "allow" }],
        cwd,
        platform: process.platform,
      }),
      checkpoints: options(cwd),
      log,
    },
    0,
  );

  assert.equal(outcome.isError, false);
  assert.equal(readFileSync(join(cwd, "out.txt"), "utf8"), "v1");
  const checkpoint = log.records().find((record) => record.t === "checkpoint");
  assert.ok(checkpoint !== undefined && checkpoint.t === "checkpoint");
  assert.deepEqual(checkpoint.paths, [join(cwd, "out.txt")]);

  writeFileSync(join(cwd, "out.txt"), "v2");
  await rewindSession({ directory: join(cwd, ".sessions"), sessionId: "s_test" });
  assert.equal(existsSync(join(cwd, "out.txt")), false);
});

test("a snapshot failure blocks the call", async () => {
  const cwd = workspace();
  const file = join(cwd, "a.txt");
  writeFileSync(file, "x");
  seedLog(cwd, ["c1"]);
  writeFileSync(checkpointRoot(join(cwd, ".sessions"), "s_test"), "not a directory");

  const outcome = await runTool(
    { id: "c2", name: "write", input: { path: "a.txt", content: "y" } },
    {
      cwd,
      platform: process.platform,
      signal: new AbortController().signal,
      maxOutputChars: 1000,
      bash: { shell: "auto", timeoutMs: 1000 },
      todos: [],
    },
    {
      registry: createRegistry([writeTool]),
      permissions: createPermissionEngine({
        mode: "unattended",
        rules: [{ tool: "write", effect: "allow" }],
        cwd,
        platform: process.platform,
      }),
      checkpoints: options(cwd),
    },
    0,
  );
  assert.equal(outcome.isError, true);
  assert.match(outcome.output, /checkpoint failed/);
  assert.equal(readFileSync(file, "utf8"), "x");
});

test("rewind drops plan records written after the checkpoint", async () => {
  const cwd = workspace();
  mkdirSync(join(cwd, ".sessions"), { recursive: true });
  const log = openSession(join(cwd, ".sessions"), "s_test");
  log.append({ t: "session/start", id: "s_test", cwd, model: "m", provider: "p", harnessVersion: "0" });
  log.append({ t: "turn/start", turn: 1, input: "go" });
  log.append({ t: "tool/call", step: 0, callId: "c1", name: "write", input: {} });
  log.append({ t: "checkpoint", callId: "c1", tool: "write", seq: 0, paths: [] });
  log.append({ t: "tool/result", step: 0, callId: "c1", status: "ok", output: "ok", truncated: false, durationMs: 1 });
  log.append({
    t: "plan",
    reason: "initial",
    plan: {
      goal: "g",
      constraints: [],
      revision: 0,
      steps: [{ id: "1", title: "t", instructions: "i", status: "pending" }],
    },
  });

  await snapshotResources([], { callId: "c1", tool: "write", step: 0 }, options(cwd));
  await rewindSession({ directory: join(cwd, ".sessions"), sessionId: "s_test" });

  const types = log.records().map((record) => record.t);
  assert.deepEqual(types, ["session/start", "turn/start"]);
});
