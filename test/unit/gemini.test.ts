import assert from "node:assert/strict";
import { test } from "node:test";
import { HarnessError } from "../../src/core/errors.ts";
import { collectStep } from "../../src/core/step.ts";
import type { Message, ProviderEvent } from "../../src/core/types.ts";
import { GeminiProvider, geminiRoot } from "../../src/providers/gemini.ts";
import { startMockServer } from "../mock/openai-server.ts";

const signal = (): AbortSignal => new AbortController().signal;
const retry = { maxAttempts: 1, baseDelayMs: 1 };

async function collect(events: AsyncIterable<ProviderEvent>): Promise<ProviderEvent[]> {
  const collected: ProviderEvent[] = [];
  for await (const event of events) collected.push(event);
  return collected;
}

function event(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function host(mockUrl: string): string {
  return mockUrl.replace(/\/v1$/, "");
}

test("streams thoughts and text, maps usage and finishes", async () => {
  const server = await startMockServer(() => ({
    chunks: [
      event({ candidates: [{ content: { parts: [{ text: "thinking", thought: true }] } }] }),
      event({ candidates: [{ content: { parts: [{ text: "Hel" }] } }] }),
      event({
        candidates: [{ content: { parts: [{ text: "lo", thoughtSignature: "sig-text" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 4, cachedContentTokenCount: 2 },
      }),
    ],
  }));
  try {
    const provider = new GeminiProvider({ baseUrl: host(server.url), apiKey: "test-key" });
    const events = await collect(
      provider.stream(
        {
          model: "gemini-4-argon",
          messages: [
            { role: "system", content: "be brief" },
            { role: "user", content: "hi" },
          ],
          tools: [{ name: "read", description: "read a file", parameters: { type: "object" } }],
          toolChoice: "none",
          maxOutputTokens: 100,
          temperature: 0.2,
        },
        { signal: signal() },
      ),
    );

    assert.deepEqual(events, [
      { type: "reasoning-delta", text: "thinking" },
      { type: "text-delta", text: "Hel" },
      { type: "text-delta", text: "lo", signature: "sig-text" },
      { type: "usage", usage: { inputTokens: 9, outputTokens: 4, cachedInputTokens: 2 } },
      { type: "finish", reason: "stop" },
    ]);

    assert.equal(
      server.requests[0]?.url,
      "/v1beta/models/gemini-4-argon:streamGenerateContent?alt=sse",
    );
    assert.equal(server.requests[0]?.headers["x-goog-api-key"], "test-key");
    const body = server.requests[0]?.body;
    assert.deepEqual(body?.["systemInstruction"], { parts: [{ text: "be brief" }] });
    assert.deepEqual(body?.["contents"], [{ role: "user", parts: [{ text: "hi" }] }]);
    assert.deepEqual(body?.["generationConfig"], { temperature: 0.2, maxOutputTokens: 100 });
    assert.deepEqual(body?.["tools"], [
      { functionDeclarations: [{ name: "read", description: "read a file", parameters: { type: "object" } }] },
    ]);
    assert.deepEqual(body?.["toolConfig"], { functionCallingConfig: { mode: "NONE" } });
  } finally {
    await server.close();
  }
});

test("captures function calls with their signature and replays them with tool results", async () => {
  const server = await startMockServer(() => ({
    chunks: [
      event({
        candidates: [
          {
            content: {
              parts: [
                {
                  functionCall: { id: "call_abc", name: "read", args: { path: "a.txt" } },
                  thoughtSignature: "sig-1",
                },
              ],
            },
            finishReason: "STOP",
          },
        ],
      }),
    ],
  }));
  try {
    const provider = new GeminiProvider({ baseUrl: host(server.url), apiKey: "k" });

    const step = await collectStep(
      { model: "gemini-4-argon", messages: [{ role: "user", content: "read a" }] },
      { provider, retry, signal: signal() },
    );
    assert.deepEqual(step.parts, [
      { type: "tool_use", id: "call_abc", name: "read", input: { path: "a.txt" }, signature: "sig-1" },
    ]);
    assert.equal(step.toolCalls[0]?.name, "read");

    const history: Message[] = [
      { role: "user", content: "read a" },
      {
        role: "assistant",
        content: [{ type: "tool_use", id: "call_abc", name: "read", input: { path: "a.txt" }, signature: "sig-1" }],
      },
      { role: "tool", toolCallId: "call_abc", output: "contents", isError: false },
    ];
    await collect(provider.stream({ model: "gemini-4-argon", messages: history }, { signal: signal() }));

    const contents = server.requests[1]?.body?.["contents"] as Record<string, unknown>[];
    assert.deepEqual(contents[1], {
      role: "model",
      parts: [{ functionCall: { id: "call_abc", name: "read", args: { path: "a.txt" } }, thoughtSignature: "sig-1" }],
    });
    assert.deepEqual(contents[2], {
      role: "user",
      parts: [
        {
          functionResponse: { id: "call_abc", name: "read", response: { output: "contents" } },
        },
      ],
    });
  } finally {
    await server.close();
  }
});

test("maps http auth failures", async () => {
  const server = await startMockServer(() => ({ status: 401, body: "denied" }));
  try {
    const provider = new GeminiProvider({ baseUrl: host(server.url), apiKey: "bad" });
    await assert.rejects(
      async () => collect(provider.stream({ model: "gemini-4-argon", messages: [{ role: "user", content: "hi" }] }, { signal: signal() })),
      (error: unknown) => error instanceof HarnessError && error.code === "auth",
    );
  } finally {
    await server.close();
  }
});

test("maps inline rate limit errors as retryable", async () => {
  const server = await startMockServer(() => ({
    chunks: [event({ error: { code: 429, message: "quota exceeded", status: "RESOURCE_EXHAUSTED" } })],
  }));
  try {
    const provider = new GeminiProvider({ baseUrl: host(server.url), apiKey: "k" });
    await assert.rejects(
      async () => collect(provider.stream({ model: "gemini-4-argon", messages: [{ role: "user", content: "hi" }] }, { signal: signal() })),
      (error: unknown) => error instanceof HarnessError && error.code === "rate_limit" && error.retryable,
    );
  } finally {
    await server.close();
  }
});

test("does not duplicate the api version in the base url", () => {
  assert.equal(geminiRoot("https://generativelanguage.googleapis.com/"), "https://generativelanguage.googleapis.com/v1beta");
  assert.equal(
    geminiRoot("https://generativelanguage.googleapis.com/v1beta/"),
    "https://generativelanguage.googleapis.com/v1beta",
  );
});