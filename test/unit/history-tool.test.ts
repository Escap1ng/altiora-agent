import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { historyTool } from "../../src/tools/history.ts";
import type { ToolContext } from "../../src/tools/registry.ts";

const bash = { shell: "auto" as const, timeoutMs: 1000 };

function context(history?: ToolContext["history"]): ToolContext {
  return {
    cwd: process.cwd(),
    platform: "win32",
    signal: new AbortController().signal,
    maxOutputChars: 30000,
    bash,
    todos: [],
    ...(history === undefined ? {} : { history }),
  };
}

const LOG_LINES = [
  JSON.stringify({ v: 1, ts: 1, t: "turn/start", turn: 1, input: "read the config" }),
  JSON.stringify({
    v: 1,
    ts: 1,
    t: "tool/result",
    step: 0,
    callId: "c1",
    status: "ok",
    output: "config value 42",
    truncated: false,
    durationMs: 1,
  }),
  JSON.stringify({ v: 1, ts: 1, t: "notice", level: "info", text: "hello" }),
].join("\n") + "\n";

async function withLogs(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "altiora-history-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("finds matching records with their types and line numbers", async () => {
  await withLogs(async (dir) => {
    const logPath = join(dir, "s.jsonl");
    await writeFile(logPath, LOG_LINES, "utf8");
    const result = await historyTool.execute(historyTool.parse({ pattern: "config" }), context({ logPath }));
    assert.equal(result.isError, false);
    assert.match(result.output, /line 1 \[t=turn\/start\]/);
    assert.match(result.output, /line 2 \[t=tool\/result\]/);
  });
});

test("filters by record type", async () => {
  await withLogs(async (dir) => {
    const logPath = join(dir, "s.jsonl");
    await writeFile(logPath, LOG_LINES, "utf8");
    const result = await historyTool.execute(
      historyTool.parse({ pattern: "config", types: ["tool/result"] }),
      context({ logPath }),
    );
    assert.match(result.output, /tool\/result/);
    assert.doesNotMatch(result.output, /turn\/start/);
  });
});

test("caps matches at maxMatches", async () => {
  await withLogs(async (dir) => {
    const logPath = join(dir, "s.jsonl");
    await writeFile(logPath, LOG_LINES, "utf8");
    const result = await historyTool.execute(
      historyTool.parse({ pattern: "config", maxMatches: 1 }),
      context({ logPath }),
    );
    assert.equal(result.output.split("\n").length, 1);
  });
});

test("searches subagent sidecars only when asked", async () => {
  await withLogs(async (dir) => {
    const logPath = join(dir, "s.jsonl");
    const sidecar = join(dir, "s.agent-c2.jsonl");
    await writeFile(logPath, LOG_LINES, "utf8");
    await writeFile(sidecar, `${JSON.stringify({ v: 1, ts: 1, t: "turn/start", turn: 1, input: "config sidecar" })}\n`, "utf8");
    const history = { logPath, sidecarDirectory: dir, sidecarPrefix: "s.agent-" };

    const without = await historyTool.execute(historyTool.parse({ pattern: "sidecar" }), context(history));
    assert.equal(without.output, "(no matches)");

    const withSidecars = await historyTool.execute(
      historyTool.parse({ pattern: "sidecar", includeSubagents: true }),
      context(history),
    );
    assert.match(withSidecars.output, /agent-c2|turn\/start/);
  });
});

test("reports invalid patterns", async () => {
  await withLogs(async (dir) => {
    const result = await historyTool.execute(
      historyTool.parse({ pattern: "(" }),
      context({ logPath: join(dir, "s.jsonl") }),
    );
    assert.equal(result.isError, true);
    assert.match(result.output, /invalid pattern/);
  });
});

test("reports missing history context and bad maxMatches", async () => {
  const missing = await historyTool.execute(historyTool.parse({ pattern: "x" }), context());
  assert.equal(missing.isError, true);
  assert.match(missing.output, /not available/);
  assert.throws(() => historyTool.parse({ pattern: "x", maxMatches: 0 }), /maxMatches/);
});