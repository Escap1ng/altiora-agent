import assert from "node:assert/strict";
import { test } from "node:test";
import { deriveMessages } from "../../src/session/derive.ts";
import type { Rec } from "../../src/session/records.ts";

const toolResult = (output: string): Rec => ({
  v: 1,
  ts: 1,
  t: "tool/result",
  step: 0,
  callId: "c1",
  status: "ok",
  output,
  truncated: false,
  durationMs: 1,
});

test("replays a context/mask record over tool output", () => {
  const records: Rec[] = [
    { v: 1, ts: 1, t: "turn/start", turn: 1, input: "look" },
    {
      v: 1,
      ts: 1,
      t: "assistant/attempt",
      step: 0,
      status: "ok",
      content: [{ type: "tool_use", id: "c1", name: "read", input: {} }],
    },
    toolResult("y".repeat(2000)),
    { v: 1, ts: 1, t: "context/mask", maskedCallIds: ["c1"], tokensBefore: 500, tokensAfter: 20 },
    { v: 1, ts: 1, t: "turn/end", turn: 1, stopReason: "completed", usage: { inputTokens: 0, outputTokens: 0 } },
  ];

  const tool = deriveMessages(records).messages.find((message) => message.role === "tool");
  assert.ok(tool?.role === "tool" && tool.output.startsWith("[tool output masked:"));
});

test("replays a context/mask record after compaction kept messages", () => {
  const records: Rec[] = [
    {
      v: 1,
      ts: 1,
      t: "compaction",
      tokensBefore: 900,
      tokensAfter: 100,
      summary: "earlier",
      keptMessages: [{ role: "tool", toolCallId: "c1", output: "y".repeat(2000), isError: false }],
    },
    { v: 1, ts: 1, t: "context/mask", maskedCallIds: ["c1"], tokensBefore: 500, tokensAfter: 20 },
  ];

  const tool = deriveMessages(records).messages.find((message) => message.role === "tool");
  assert.ok(tool?.role === "tool" && tool.output.startsWith("[tool output masked:"));
});

test("ignores mask records for unknown call ids", () => {
  const records: Rec[] = [
    { v: 1, ts: 1, t: "turn/start", turn: 1, input: "look" },
    toolResult("y".repeat(200)),
    { v: 1, ts: 1, t: "context/mask", maskedCallIds: ["missing"], tokensBefore: 100, tokensAfter: 20 },
  ];

  const tool = deriveMessages(records).messages.find((message) => message.role === "tool");
  assert.ok(tool?.role === "tool" && tool.output === "y".repeat(200));
});