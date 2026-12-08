import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createPermissionEngine } from "../../src/permissions/engine.ts";
import { resolveConfig } from "../../src/config/schema.ts";
import { buildSubagentTypes, createSubagentRunner, type SubagentType } from "../../src/core/subagent.ts";
import type { RunEvent } from "../../src/core/loop.ts";
import type { Provider, ProviderEvent, ProviderRequest } from "../../src/core/types.ts";
import { parseRecords } from "../../src/session/records.ts";
import { sessionPath } from "../../src/session/log.ts";
import { createRegistry, type ToolDefinition } from "../../src/tools/registry.ts";

const stop: ProviderEvent[] = [
  { type: "text-delta", text: "done" },
  { type: "finish", reason: "stop" },
];
const callWrite: ProviderEvent[] = [
  { type: "tool-call-delta", index: 0, id: "c1", name: "write", argsDelta: "{}" },
  { type: "finish", reason: "tool_calls" },
];

function fakeTool(name: string, readOnly: boolean): ToolDefinition {
  return {
    name,
    description: name,
    parameters: { type: "object" },
    readOnly,
    parse: () => ({}),
    execute: async () => ({ output: `${name} ok`, isError: false, truncated: false }),
  };
}

function scripted(requests: ProviderRequest[], script: ProviderEvent[][]): Provider {
  let index = 0;
  return {
    id: "scripted",
    async *stream(request): AsyncGenerator<ProviderEvent> {
      requests.push(request);
      const events = script[index] ?? stop;
      index += 1;
      for (const event of events) yield event;
    },
  };
}

async function withDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "altiora-subagent-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function makeRunner(
  dir: string,
  options: {
    requests: ProviderRequest[];
    script: ProviderEvent[][];
    types?: Map<string, SubagentType>;
    onEvent?: (event: RunEvent) => void;
  },
) {
  const provider = scripted(options.requests, options.script);
  return createSubagentRunner({
    cwd: dir,
    platform: process.platform,
    signal: new AbortController().signal,
    registry: createRegistry([fakeTool("read", true), fakeTool("write", false)]),
    permissions: createPermissionEngine({ mode: "default", rules: [], cwd: dir, platform: process.platform }),
    baseSystemPrompt: "base prompt",
    config: resolveConfig({ model: "main-model", apiKeyEnv: "KEY" }),
    resolveModel: (role) => ({
      provider,
      model: role === "subagent" ? "small-model" : role === "explore" ? "explore-model" : "main-model",
      contextWindow: 8000,
    }),
    ...(options.types === undefined ? {} : { types: options.types }),
    ...(options.onEvent === undefined ? {} : { onEvent: options.onEvent }),
    sessionDirectory: dir,
    parentSessionId: "s_parent",
    harnessVersion: "test",
  });
}

test("runs a general subagent on the routed model and writes a sidecar", async () => {
  await withDir(async (dir) => {
    const requests: ProviderRequest[] = [];
    const runner = makeRunner(dir, { requests, script: [stop] });
    const result = await runner({ description: "look", prompt: "find" });

    assert.equal(result.type, "general");
    assert.equal(result.text, "done");
    assert.equal(result.isError, false);
    assert.equal(requests[0]?.model, "small-model");
    assert.ok(existsSync(sessionPath(dir, result.sidecarId)));

    const records = parseRecords(readFileSync(sessionPath(dir, result.sidecarId), "utf8"));
    assert.ok(records.some((record) => record.t === "session/start"));
    assert.ok(records.some((record) => record.t === "turn/start"));
  });
});

test("explore subagents cannot call write tools", async () => {
  await withDir(async (dir) => {
    const requests: ProviderRequest[] = [];
    const runner = makeRunner(dir, { requests, script: [callWrite, stop] });
    const result = await runner({ type: "explore", description: "scan", prompt: "look around" });

    assert.equal(result.isError, false);
    assert.equal(requests.length, 2);

    const toolMessage = requests[1]?.messages.find((message) => message.role === "tool");
    assert.ok(toolMessage?.role === "tool" && /unknown tool: write/.test(toolMessage.output));
  });
});

test("custom types add a prompt suffix and route to their model", async () => {
  await withDir(async (dir) => {
    const requests: ProviderRequest[] = [];
    const types = buildSubagentTypes({
      critic: { description: "Picky reviewer.", promptSuffix: "Be terse.", modelRole: "explore", toolFilter: "readonly" },
    });
    const runner = makeRunner(dir, { requests, script: [stop], types });
    const result = await runner({ type: "critic", description: "review", prompt: "check" });

    assert.equal(result.isError, false);
    assert.equal(requests[0]?.model, "explore-model");
    const system = requests[0]?.messages[0];
    assert.ok(system?.role === "system");
    assert.match(system.content, /Be terse\./);
    assert.match(system.content, /End your final message/);
  });
});

test("rejects unknown subagent types before calling the model", async () => {
  await withDir(async (dir) => {
    const requests: ProviderRequest[] = [];
    const runner = makeRunner(dir, { requests, script: [stop] });
    const result = await runner({ type: "nope", description: "x", prompt: "y" });

    assert.equal(result.isError, true);
    assert.match(result.text, /unknown subagent type: nope/);
    assert.equal(requests.length, 0);
  });
});

test("stops at the type step limit", async () => {
  await withDir(async (dir) => {
    const requests: ProviderRequest[] = [];
    const types = buildSubagentTypes({ quick: { description: "One step.", maxSteps: 1 } });
    const runner = makeRunner(dir, { requests, script: [callWrite, stop], types });
    const result = await runner({ type: "quick", description: "x", prompt: "y" });

    assert.equal(requests.length, 1);
    assert.equal(result.stopReason, "max_steps");
    assert.equal(result.isError, true);
  });
});

test("emits subagent progress events", async () => {
  await withDir(async (dir) => {
    const requests: ProviderRequest[] = [];
    const events: RunEvent[] = [];
    const runner = makeRunner(dir, {
      requests,
      script: [stop],
      onEvent: (event) => events.push(event),
    });
    await runner({ type: "explore", description: "scan files", prompt: "look" }, { id: "call-9" });

    const start = events[0];
    assert.ok(start?.type === "subagent-start" && start.id === "call-9" && start.subagentType === "explore");
    assert.ok(events.some((event) => event.type === "subagent-event" && event.id === "call-9"));
    const end = events.at(-1);
    assert.ok(end?.type === "subagent-end" && end.id === "call-9" && end.stopReason === "completed");
  });
});