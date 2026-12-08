import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runAgent } from "../../src/core/loop.ts";
import type { Provider, ProviderEvent, ProviderRequest } from "../../src/core/types.ts";
import { createPermissionEngine } from "../../src/permissions/engine.ts";
import type { ToolDefinition } from "../../src/tools/registry.ts";
import { createRegistry } from "../../src/tools/registry.ts";

function provider(requests: ProviderRequest[]): Provider {
  let call = 0;
  return {
    id: "parallel",
    async *stream(request): AsyncGenerator<ProviderEvent> {
      requests.push(request);
      call += 1;
      if (call === 1) {
        yield { type: "tool-call-delta", index: 0, id: "c1", name: "task", argsDelta: '{"description":"d","prompt":"1"}' };
        yield { type: "tool-call-delta", index: 1, id: "c2", name: "task", argsDelta: '{"description":"d","prompt":"2"}' };
        yield { type: "tool-call-delta", index: 2, id: "c3", name: "task", argsDelta: '{"description":"d","prompt":"3"}' };
        yield { type: "finish", reason: "tool_calls" };
        return;
      }
      yield { type: "text-delta", text: "done" };
      yield { type: "finish", reason: "stop" };
    },
  };
}

function taskTool(observed: { peak: number; active: number }): ToolDefinition {
  return {
    name: "task",
    description: "test task",
    parameters: { type: "object" },
    readOnly: true,
    parse(input) {
      return input as { prompt: string };
    },
    async execute(input) {
      observed.active += 1;
      observed.peak = Math.max(observed.peak, observed.active);
      await new Promise((resolve) => setTimeout(resolve, 20));
      observed.active -= 1;
      return { output: `done-${(input as { prompt: string }).prompt}`, isError: false, truncated: false };
    },
  };
}

async function runWithConcurrency(concurrency: number): Promise<{ peak: number; outputs: string[] }> {
  const dir = await mkdtemp(join(tmpdir(), "altiora-parallel-"));
  try {
    const observed = { peak: 0, active: 0 };
    const requests: ProviderRequest[] = [];
    const result = await runAgent("go", {
      provider: provider(requests),
      registry: createRegistry([taskTool(observed)]),
      permissions: createPermissionEngine({ mode: "default", rules: [], cwd: dir, platform: process.platform }),
      model: "m",
      cwd: dir,
      platform: process.platform,
      signal: new AbortController().signal,
      maxSteps: 3,
      maxToolCallsPerStep: 16,
      maxOutputChars: 4000,
      bash: { shell: "auto", timeoutMs: 1000 },
      retry: { maxAttempts: 1, baseDelayMs: 1 },
      subagentConcurrency: concurrency,
    });
    const outputs = result.messages
      .filter((message) => message.role === "tool")
      .map((message) => (message.role === "tool" ? message.output : ""));
    return { peak: observed.peak, outputs };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("runs task calls concurrently and keeps message order", async () => {
  const { peak, outputs } = await runWithConcurrency(2);
  assert.equal(peak, 2);
  assert.deepEqual(outputs, ["done-1", "done-2", "done-3"]);
});

test("concurrency one keeps task calls serial", async () => {
  const { peak, outputs } = await runWithConcurrency(1);
  assert.equal(peak, 1);
  assert.deepEqual(outputs, ["done-1", "done-2", "done-3"]);
});