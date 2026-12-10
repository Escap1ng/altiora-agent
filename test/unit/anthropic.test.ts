import assert from "node:assert/strict";
import { test } from "node:test";
import { HarnessError } from "../../src/core/errors.ts";
import type { ProviderEvent } from "../../src/core/types.ts";
import { AnthropicProvider } from "../../src/providers/anthropic.ts";
import { startMockServer } from "../mock/openai-server.ts";

const signal = (): AbortSignal => new AbortController().signal;

async function collect(events: AsyncIterable<ProviderEvent>): Promise<ProviderEvent[]> {
  const collected: ProviderEvent[] = [];
  for await (const event of events) collected.push(event);
  return collected;
}

function event(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function baseUrl(mockUrl: string): string {
  return mockUrl.replace(/\/v1$/, "");
}

test("streams text, maps usage and finishes", async () => {
  const server = await startMockServer(() => ({
    chunks: [
      event({ type: "message_start", message: { usage: { input_tokens: 5, cache_read_input_tokens: 2 } } }),
      event({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
      event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hel" } }),
      event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "lo" } }),
      event({ type: "content_block_stop", index: 0 }),
      event({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2 } }),
      event({ type: "message_stop" }),
    ],
  }));
  try {
    const provider = new AnthropicProvider({ baseUrl: baseUrl(server.url), apiKey: "test-key" });
    const events = await collect(
      provider.stream(
        {
          model: "claude-fable-5-2",
          messages: [
            { role: "system", content: "be brief" },
            { role: "user", content: "hi" },
          ],
          maxOutputTokens: 100,
          temperature: 0.2,
        },
        { signal: signal() },
      ),
    );

    assert.deepEqual(events, [
      { type: "text-delta", text: "Hel" },
      { type: "text-delta", text: "lo" },
      { type: "usage", usage: { inputTokens: 7, outputTokens: 2, cachedInputTokens: 2 } },
      { type: "finish", reason: "stop" },
    ]);

    assert.equal(server.requests[0]?.url, "/v1/messages");
    assert.equal(server.requests[0]?.headers["x-api-key"], "test-key");
    assert.equal(server.requests[0]?.headers["anthropic-version"], "2023-06-01");
    const body = server.requests[0]?.body;
    assert.equal(body?.["model"], "claude-fable-5-2");
    assert.equal(body?.["max_tokens"], 100);
    assert.equal(body?.["temperature"], 0.2);
    assert.equal(body?.["stream"], true);
    assert.equal(body?.["system"], "be brief");
    assert.deepEqual(body?.["messages"], [{ role: "user", content: [{ type: "text", text: "hi" }] }]);
  } finally {
    await server.close();
  }
});

test("assembles tool use blocks from input_json_delta", async () => {
  const server = await startMockServer(() => ({
    chunks: [
      event({ type: "message_start", message: { usage: { input_tokens: 3 } } }),
      event({
        type: "content_block_start",
        index: 0,
        content_block: { type: "tool_use", id: "call_1", name: "read", input: {} },
      }),
      event({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"pa' } }),
      event({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: 'th":"a.ts"}' } }),
      event({ type: "content_block_stop", index: 0 }),
      event({ type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 9 } }),
      event({ type: "message_stop" }),
    ],
  }));
  try {
    const provider = new AnthropicProvider({ baseUrl: baseUrl(server.url), apiKey: "k" });
    const events = await collect(
      provider.stream({ model: "claude-opus-5-5", messages: [{ role: "user", content: "read" }] }, { signal: signal() }),
    );

    assert.deepEqual(events, [
      { type: "tool-call-delta", index: 0, id: "call_1", name: "read" },
      { type: "tool-call-delta", index: 0, argsDelta: '{"pa' },
      { type: "tool-call-delta", index: 0, argsDelta: 'th":"a.ts"}' },
      { type: "usage", usage: { inputTokens: 3, outputTokens: 9 } },
      { type: "finish", reason: "tool_calls" },
    ]);
  } finally {
    await server.close();
  }
});

test("maps history to content blocks and groups tool results", async () => {
  const server = await startMockServer(() => ({
    chunks: [event({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: {} }), event({ type: "message_stop" })],
  }));
  try {
    const provider = new AnthropicProvider({ baseUrl: baseUrl(server.url), apiKey: "k" });
    await collect(
      provider.stream(
        {
          model: "m",
          messages: [
            { role: "system", content: "sys" },
            { role: "user", content: "read two files" },
            {
              role: "assistant",
              content: [
                { type: "text", text: "reading" },
                { type: "tool_use", id: "c1", name: "read", input: { path: "a.ts" } },
                { type: "tool_use", id: "c2", name: "read", input: { path: "b.ts" } },
              ],
              reasoning: "ignored",
            },
            { role: "tool", toolCallId: "c1", output: "aaa", isError: false },
            { role: "tool", toolCallId: "c2", output: "bbb", isError: true },
            { role: "user", content: "next" },
          ],
          tools: [
            { name: "read", description: "Read a file", parameters: { type: "object", properties: {} } },
          ],
          toolChoice: "none",
        },
        { signal: signal() },
      ),
    );

    const body = server.requests[0]?.body;
    assert.equal(body?.["system"], "sys");
    assert.deepEqual(body?.["tools"], [
      { name: "read", description: "Read a file", input_schema: { type: "object", properties: {} } },
    ]);
    assert.deepEqual(body?.["tool_choice"], { type: "none" });
    assert.deepEqual(body?.["messages"], [
      { role: "user", content: [{ type: "text", text: "read two files" }] },
      {
        role: "assistant",
        content: [
          { type: "text", text: "reading" },
          { type: "tool_use", id: "c1", name: "read", input: { path: "a.ts" } },
          { type: "tool_use", id: "c2", name: "read", input: { path: "b.ts" } },
        ],
      },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "c1", content: "aaa", is_error: false },
          { type: "tool_result", tool_use_id: "c2", content: "bbb", is_error: true },
        ],
      },
      { role: "user", content: [{ type: "text", text: "next" }] },
    ]);
  } finally {
    await server.close();
  }
});

test("maps HTTP failures through errorFromStatus", async () => {
  const server = await startMockServer(() => ({ status: 401, body: '{"error":"bad key"}' }));
  try {
    const provider = new AnthropicProvider({ baseUrl: baseUrl(server.url), apiKey: "k" });
    await assert.rejects(
      () => collect(provider.stream({ model: "m", messages: [] }, { signal: signal() })),
      (error: unknown) => error instanceof HarnessError && error.code === "auth",
    );
  } finally {
    await server.close();
  }
});

test("stream error events become retryable provider errors", async () => {
  const server = await startMockServer(() => ({
    chunks: [event({ type: "error", error: { type: "overloaded_error", message: "busy" } })],
  }));
  try {
    const provider = new AnthropicProvider({ baseUrl: baseUrl(server.url), apiKey: "k" });
    await assert.rejects(
      () => collect(provider.stream({ model: "m", messages: [{ role: "user", content: "hi" }] }, { signal: signal() })),
      (error: unknown) =>
        error instanceof HarnessError && error.code === "server" && error.retryable === true,
    );
  } finally {
    await server.close();
  }
});