import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchModelLimits, listProviderModels } from "../../src/providers/models.ts";
import { startMockServer } from "../mock/openai-server.ts";

test("reads context_window and max_output for the requested model", async () => {
  const mock = await startMockServer(() => ({
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: [{ id: "m", context_window: 1048576, max_output: 393216 }] }),
  }));
  try {
    const limits = await fetchModelLimits({ baseUrl: mock.url, apiKey: "secret", model: "m" });
    assert.deepEqual(limits, { contextWindow: 1048576, maxOutputTokens: 393216 });
    assert.equal(mock.requests[0]?.url, "/v1/models");
    assert.equal(mock.requests[0]?.headers.authorization, "Bearer secret");
  } finally {
    await mock.close();
  }
});

test("accepts context_length as an alias", async () => {
  const mock = await startMockServer(() => ({
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: [{ id: "m", context_length: 200000 }] }),
  }));
  try {
    const limits = await fetchModelLimits({ baseUrl: mock.url, apiKey: "k", model: "m" });
    assert.deepEqual(limits, { contextWindow: 200000 });
  } finally {
    await mock.close();
  }
});

test("returns undefined when the model is absent from the listing", async () => {
  const mock = await startMockServer(() => ({
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: [{ id: "other", context_window: 1048576 }] }),
  }));
  try {
    assert.equal(await fetchModelLimits({ baseUrl: mock.url, apiKey: "k", model: "m" }), undefined);
  } finally {
    await mock.close();
  }
});

test("returns undefined for a non-200 response", async () => {
  const mock = await startMockServer(() => ({ status: 404, body: "not found" }));
  try {
    assert.equal(await fetchModelLimits({ baseUrl: mock.url, apiKey: "k", model: "m" }), undefined);
  } finally {
    await mock.close();
  }
});

test("returns undefined for a malformed payload", async () => {
  const mock = await startMockServer(() => ({
    headers: { "content-type": "application/json" },
    body: "{not json",
  }));
  try {
    assert.equal(await fetchModelLimits({ baseUrl: mock.url, apiKey: "k", model: "m" }), undefined);
  } finally {
    await mock.close();
  }
});

test("returns undefined when the connection drops", async () => {
  const mock = await startMockServer(() => ({ destroy: true }));
  try {
    assert.equal(await fetchModelLimits({ baseUrl: mock.url, apiKey: "k", model: "m" }), undefined);
  } finally {
    await mock.close();
  }
});

test("ignores implausible token counts", async () => {
  const mock = await startMockServer(() => ({
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: [{ id: "m", context_window: 0, max_output: 99_000_000 }] }),
  }));
  try {
    assert.equal(await fetchModelLimits({ baseUrl: mock.url, apiKey: "k", model: "m" }), undefined);
  } finally {
    await mock.close();
  }
});

test("lists Anthropic models with the Anthropic headers", async () => {
  const mock = await startMockServer(() => ({
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      data: [{ id: "claude-fable-5-2", display_name: "Claude Fable 5.2" }, { id: "claude-opus-5-5" }],
      has_more: false,
    }),
  }));
  try {
    const base = mock.url.replace(/\/v1$/, "");
    const models = await listProviderModels({ provider: "anthropic", baseUrl: base, apiKey: "secret" });
    assert.deepEqual(models, [{ id: "claude-fable-5-2" }, { id: "claude-opus-5-5" }]);
    assert.equal(mock.requests[0]?.url, "/v1/models?limit=1000");
    assert.equal(mock.requests[0]?.headers["x-api-key"], "secret");
    assert.equal(mock.requests[0]?.headers["anthropic-version"], "2023-06-01");
    assert.equal(await fetchModelLimits({ provider: "anthropic", baseUrl: base, apiKey: "secret", model: "claude-fable-5-2" }), undefined);
  } finally {
    await mock.close();
  }
});

test("lists Gemini models with token limits and skips non-generative entries", async () => {
  const mock = await startMockServer(() => ({
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      models: [
        {
          name: "models/gemini-4-argon",
          inputTokenLimit: 1048576,
          outputTokenLimit: 65536,
          supportedGenerationMethods: ["generateContent", "countTokens"],
        },
        { name: "models/text-embedding-005", supportedGenerationMethods: ["embedContent"] },
      ],
    }),
  }));
  try {
    const base = mock.url.replace(/\/v1$/, "");
    const models = await listProviderModels({ provider: "gemini", baseUrl: base, apiKey: "secret" });
    assert.deepEqual(models, [{ id: "gemini-4-argon", contextWindow: 1048576, maxOutputTokens: 65536 }]);
    assert.equal(mock.requests[0]?.url, "/v1beta/models?pageSize=1000");
    assert.equal(mock.requests[0]?.headers["x-goog-api-key"], "secret");
  } finally {
    await mock.close();
  }
});

test("returns undefined for an unknown provider", async () => {
  assert.equal(await listProviderModels({ provider: "cohere", baseUrl: "https://example.com", apiKey: "k" }), undefined);
});
