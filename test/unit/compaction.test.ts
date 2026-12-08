import assert from "node:assert/strict";
import { test } from "node:test";
import { runCompactionGate } from "../../src/core/compaction-gate.ts";
import {
  compactMessages,
  compactionThreshold,
  shouldCompact,
  splitForCompaction,
  summarize,
} from "../../src/core/compaction.ts";
import { TokenEstimator } from "../../src/core/tokens.ts";
import type { Message, Provider, ProviderEvent, ProviderRequest } from "../../src/core/types.ts";
import type { SessionLog } from "../../src/session/log.ts";
import type { Rec } from "../../src/session/records.ts";

const config = {
  enabled: true,
  thresholdRatio: 0.85,
  minThresholdTokens: 16000,
  keepTailTokens: 15000,
  maskEnabled: false,
  maskThresholdRatio: 0.6,
  maskMinOutputChars: 500,
};

function fakeProvider(text: string): Provider {
  return {
    id: "fake",
    async *stream(): AsyncGenerator<ProviderEvent> {
      yield { type: "text-delta", text };
      yield { type: "finish", reason: "stop" };
    },
  };
}

function captureProvider(prompts: string[], text: string): Provider {
  return {
    id: "capture",
    async *stream(request: ProviderRequest): AsyncGenerator<ProviderEvent> {
      const message = request.messages[0];
      prompts.push(message?.role === "user" ? message.content : "");
      yield { type: "text-delta", text };
      yield { type: "finish", reason: "stop" };
    },
  };
}

function stubLog(records: Rec[], appends: string[]): SessionLog {
  return {
    id: "s",
    path: "",
    append: (record: { t: string }) => appends.push(record.t),
    records: () => records,
  } as unknown as SessionLog;
}

const signal = (): AbortSignal => new AbortController().signal;

test("computes the threshold from the usable window", () => {
  assert.equal(compactionThreshold(config, 128000, 16000), Math.floor(112000 * 0.85));
  assert.equal(compactionThreshold({ ...config, minThresholdTokens: 200000 }, 128000, 16000), 200000);
});

test("ignores the threshold when compaction is disabled", () => {
  assert.equal(shouldCompact(1_000_000, { ...config, enabled: false }, 128000, 0), false);
  assert.equal(shouldCompact(50000, config, 128000, 16000), false);
  assert.equal(shouldCompact(100000, config, 128000, 16000), true);
});

test("keeps a tail that starts at a user message", () => {
  const messages: Message[] = [
    { role: "user", content: "first" },
    { role: "assistant", content: [{ type: "text", text: "answer one" }] },
    { role: "user", content: "second" },
    { role: "assistant", content: [{ type: "text", text: "answer two" }] },
  ];
  const split = splitForCompaction(messages, new TokenEstimator(), 1);

  assert.equal(split.kept[0]?.role, "user");
  assert.equal(split.kept.length, 2);
  assert.equal(split.prefix.length, 2);
});

test("replaces the prefix with a summary and keeps the tail", async () => {
  const estimator = new TokenEstimator();
  const messages: Message[] = [
    { role: "user", content: "a".repeat(4000) },
    { role: "assistant", content: [{ type: "text", text: "b".repeat(4000) }] },
    { role: "user", content: "recent question" },
  ];

  const outcome = await compactMessages(messages, {
    provider: fakeProvider("Objective: test\nNext Move: continue"),
    model: "m",
    config: { ...config, keepTailTokens: 10 },
    estimator,
    signal: signal(),
    policy: { maxAttempts: 1, baseDelayMs: 1 },
  });

  assert.ok(outcome);
  assert.equal(outcome.messages[0]?.role, "system");
  assert.match(outcome.messages[0]?.role === "system" ? outcome.messages[0].content : "", /test/);
  assert.equal(outcome.kept.at(-1)?.role, "user");
  assert.ok(outcome.tokensAfter < outcome.tokensBefore);
});

test("does not compact when there is no prefix to summarize", async () => {
  const outcome = await compactMessages([{ role: "user", content: "short" }], {
    provider: fakeProvider("summary"),
    model: "m",
    config,
    estimator: new TokenEstimator(),
    signal: signal(),
    policy: { maxAttempts: 1, baseDelayMs: 1 },
  });
  assert.equal(outcome, null);
});

const gateConfig = {
  enabled: true,
  thresholdRatio: 1,
  minThresholdTokens: 1,
  keepTailTokens: 1,
  maskEnabled: false,
  maskThresholdRatio: 0.6,
  maskMinOutputChars: 500,
};

function gateMessages(): Message[] {
  return [
    { role: "user", content: "a".repeat(4000) },
    { role: "assistant", content: [{ type: "text", text: "b".repeat(4000) }] },
    { role: "user", content: "recent" },
  ];
}

function gateOptions(provider: Provider, compactedAt: number | undefined) {
  const messages = gateMessages();
  return {
    messages,
    requestMessages: messages,
    compactedAt,
    compaction: gateConfig,
    contextWindow: 10,
    reserveOutputTokens: 0,
    systemPrompt: undefined,
    estimator: new TokenEstimator(),
    provider,
    model: "m",
    retry: { maxAttempts: 1, baseDelayMs: 1 },
    signal: signal(),
  };
}

test("recompacts within one run after the context regrows", async () => {
  let summaries = 0;
  const provider: Provider = {
    id: "counting",
    async *stream(): AsyncGenerator<ProviderEvent> {
      summaries += 1;
      yield { type: "text-delta", text: "summary" };
      yield { type: "finish", reason: "stop" };
    },
  };

  const first = await runCompactionGate(gateOptions(provider, undefined));
  assert.equal(summaries, 1);
  assert.equal(first.compactedAt, first.messages.length);

  const same = await runCompactionGate({
    ...gateOptions(provider, first.compactedAt),
    messages: first.messages,
    requestMessages: first.requestMessages,
  });
  assert.equal(summaries, 1);
  assert.equal(same.compactedAt, first.compactedAt);

  const grown: Message[] = [...first.messages, { role: "user", content: "c".repeat(4000) }];
  const third = await runCompactionGate({
    ...gateOptions(provider, first.compactedAt),
    messages: grown,
    requestMessages: grown,
  });
  assert.equal(summaries, 2);
  assert.ok(third.compactedAt !== undefined && third.compactedAt < grown.length);
});

test("stalls compaction for the rest of the run when summarization fails", async () => {
  let calls = 0;
  const provider: Provider = {
    id: "empty",
    async *stream(): AsyncGenerator<ProviderEvent> {
      calls += 1;
      yield { type: "finish", reason: "stop" };
    },
  };

  const first = await runCompactionGate(gateOptions(provider, undefined));
  assert.equal(calls, 1);
  assert.equal(first.compactedAt, Number.MAX_SAFE_INTEGER);

  const grown: Message[] = [...gateMessages(), { role: "user", content: "c".repeat(4000) }];
  await runCompactionGate({ ...gateOptions(provider, first.compactedAt), messages: grown, requestMessages: grown });
  assert.equal(calls, 1);
});

test("stalls compaction when the summary does not reduce tokens", async () => {
  let calls = 0;
  const provider: Provider = {
    id: "huge",
    async *stream(): AsyncGenerator<ProviderEvent> {
      calls += 1;
      yield { type: "text-delta", text: "x".repeat(20000) };
      yield { type: "finish", reason: "stop" };
    },
  };

  const first = await runCompactionGate(gateOptions(provider, undefined));
  assert.equal(calls, 1);
  assert.equal(first.compactedAt, Number.MAX_SAFE_INTEGER);
});

const maskConfig = {
  enabled: true,
  thresholdRatio: 1,
  minThresholdTokens: 1,
  keepTailTokens: 1,
  maskEnabled: true,
  maskThresholdRatio: 0.5,
  maskMinOutputChars: 10,
};

function maskMessages(output: string): Message[] {
  return [
    { role: "user", content: "look" },
    { role: "assistant", content: [{ type: "tool_use", id: "c1", name: "read", input: {} }] },
    { role: "tool", toolCallId: "c1", output, isError: false },
    { role: "user", content: "go" },
  ];
}

test("masks old read-only output without calling the summarizer", async () => {
  let summaries = 0;
  const provider: Provider = {
    id: "counting",
    async *stream(): AsyncGenerator<ProviderEvent> {
      summaries += 1;
      yield { type: "text-delta", text: "summary" };
      yield { type: "finish", reason: "stop" };
    },
  };

  const messages = maskMessages("y".repeat(2000));
  const events: string[] = [];
  const result = await runCompactionGate({
    messages,
    requestMessages: messages,
    compactedAt: undefined,
    compaction: maskConfig,
    contextWindow: 1000,
    reserveOutputTokens: 0,
    systemPrompt: undefined,
    estimator: new TokenEstimator(),
    provider,
    model: "m",
    retry: { maxAttempts: 1, baseDelayMs: 1 },
    signal: signal(),
    eligibleTools: new Set(["read"]),
    onEvent: (event) => events.push(event.type),
  });

  assert.equal(summaries, 0);
  const tool = result.messages.find((message) => message.role === "tool");
  assert.ok(tool?.role === "tool" && tool.output.startsWith("[tool output masked:"));
  assert.deepEqual(events, ["context-mask"]);
});

test("leaves small tool output alone below the mask threshold", async () => {
  const messages = maskMessages("y".repeat(40));
  const result = await runCompactionGate({
    messages,
    requestMessages: messages,
    compactedAt: undefined,
    compaction: maskConfig,
    contextWindow: 1000,
    reserveOutputTokens: 0,
    systemPrompt: undefined,
    estimator: new TokenEstimator(),
    provider: fakeProvider("unused"),
    model: "m",
    retry: { maxAttempts: 1, baseDelayMs: 1 },
    signal: signal(),
    eligibleTools: new Set(["read"]),
  });

  const tool = result.messages.find((message) => message.role === "tool");
  assert.ok(tool?.role === "tool" && tool.output === "y".repeat(40));
});

test("updates an existing summary instead of restating it", async () => {
  const prompts: string[] = [];
  const summary = await summarize(
    captureProvider(prompts, "updated"),
    "m",
    [{ role: "user", content: "next work" }],
    { signal: signal(), policy: { maxAttempts: 1, baseDelayMs: 1 }, previousSummary: "Old state" },
  );

  assert.equal(summary, "updated");
  assert.match(prompts[0] ?? "", /update it instead of restating/);
  assert.match(prompts[0] ?? "", /Existing summary to update:\nOld state/);
});

const logRecords: Rec[] = [
  { v: 1, ts: 1, t: "turn/start", turn: 1, input: "look" },
  {
    v: 1,
    ts: 1,
    t: "assistant/attempt",
    step: 0,
    status: "ok",
    content: [{ type: "tool_use", id: "c1", name: "read", input: {} }],
  },
  {
    v: 1,
    ts: 1,
    t: "tool/result",
    step: 0,
    callId: "c1",
    status: "ok",
    output: "original secret 777",
    truncated: false,
    durationMs: 1,
  },
];

test("summarizes from the unmasked session log", async () => {
  const prompts: string[] = [];
  const messages: Message[] = [
    { role: "user", content: "look" },
    { role: "assistant", content: [{ type: "tool_use", id: "c1", name: "read", input: {} }] },
    { role: "tool", toolCallId: "c1", output: "[tool output masked: 18 chars, callId=c1...]", isError: false },
    { role: "user", content: "recent question" },
  ];

  const outcome = await compactMessages(messages, {
    provider: captureProvider(prompts, "summary"),
    model: "m",
    config: { ...config, keepTailTokens: 1 },
    estimator: new TokenEstimator(),
    signal: signal(),
    policy: { maxAttempts: 1, baseDelayMs: 1 },
    log: stubLog(logRecords, []),
  });

  assert.ok(outcome);
  assert.match(prompts[0] ?? "", /original secret 777/);
  assert.doesNotMatch(prompts[0] ?? "", /tool output masked/);
});

test("masks first, then summarizes from the unmasked log", async () => {
  const prompts: string[] = [];
  const appends: string[] = [];
  const big = "z".repeat(3000);
  const messages: Message[] = [
    { role: "user", content: big },
    { role: "assistant", content: [{ type: "tool_use", id: "c1", name: "read", input: {} }] },
    { role: "tool", toolCallId: "c1", output: "y".repeat(4000), isError: false },
    { role: "user", content: "go" },
  ];
  const result = await runCompactionGate({
    messages,
    requestMessages: messages,
    compactedAt: undefined,
    compaction: { ...maskConfig, thresholdRatio: 0.5, maskThresholdRatio: 0.4 },
    contextWindow: 1000,
    reserveOutputTokens: 0,
    systemPrompt: undefined,
    estimator: new TokenEstimator(),
    provider: captureProvider(prompts, "summary"),
    model: "m",
    retry: { maxAttempts: 1, baseDelayMs: 1 },
    signal: signal(),
    eligibleTools: new Set(["read"]),
    log: stubLog(
      [
        { v: 1, ts: 1, t: "turn/start", turn: 1, input: big },
        {
          v: 1,
          ts: 1,
          t: "assistant/attempt",
          step: 0,
          status: "ok",
          content: [{ type: "tool_use", id: "c1", name: "read", input: {} }],
        },
        {
          v: 1,
          ts: 1,
          t: "tool/result",
          step: 0,
          callId: "c1",
          status: "ok",
          output: "y".repeat(4000),
          truncated: false,
          durationMs: 1,
        },
      ],
      appends,
    ),
  });

  assert.deepEqual(appends, ["context/mask", "compaction"]);
  assert.match(prompts[0] ?? "", /y{100,}/);
  assert.equal(result.messages[0]?.role, "system");
});

test("routes the summary through the configured summarizer", async () => {
  const models: string[] = [];
  const summarizer: Provider = {
    id: "small",
    async *stream(request: ProviderRequest): AsyncGenerator<ProviderEvent> {
      models.push(request.model);
      yield { type: "text-delta", text: "small summary" };
      yield { type: "finish", reason: "stop" };
    },
  };
  const messages: Message[] = [
    { role: "user", content: "a".repeat(4000) },
    { role: "assistant", content: [{ type: "text", text: "b".repeat(4000) }] },
    { role: "user", content: "recent question" },
  ];

  const outcome = await compactMessages(messages, {
    provider: fakeProvider("main summary"),
    model: "big",
    config: { ...config, keepTailTokens: 10 },
    estimator: new TokenEstimator(),
    signal: signal(),
    policy: { maxAttempts: 1, baseDelayMs: 1 },
    summarizer: { provider: summarizer, model: "small-model" },
  });

  assert.ok(outcome);
  assert.deepEqual(models, ["small-model"]);
});
