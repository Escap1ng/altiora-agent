import assert from "node:assert/strict";
import { test } from "node:test";
import { buildModelConfig } from "../dist/model-config.js";

test("a preset fills the key env and drops the old base url", () => {
  const existing = { mcpServers: { cad: { command: "node" } }, baseUrl: "https://old.example/v1" };
  const result = buildModelConfig(existing, { provider: "deepseek", model: "deepseek-v4-pro", apiKey: "k" });
  if (!result.ok) assert.fail(result.message);
  assert.equal(result.apiKeyEnv, "DEEPSEEK_API_KEY");
  assert.deepEqual(result.config["mcpServers"], { cad: { command: "node" } });
  assert.equal(result.config["provider"], "deepseek");
  assert.equal(result.config["model"], "deepseek-v4-pro");
  assert.equal(result.config["apiKeyEnv"], "DEEPSEEK_API_KEY");
  assert.equal("baseUrl" in result.config, false);
});

test("gemini uses its own key env and a custom base url is kept", () => {
  const result = buildModelConfig({}, {
    provider: "gemini",
    model: "gemini-4-argon",
    apiKey: "k",
    baseUrl: "https://proxy.example",
  });
  if (!result.ok) assert.fail(result.message);
  assert.equal(result.apiKeyEnv, "GEMINI_API_KEY");
  assert.equal(result.config["baseUrl"], "https://proxy.example");
});

test("openai keeps a configured key env", () => {
  const result = buildModelConfig({ apiKeyEnv: "MY_KEY" }, { provider: "openai", model: "m", apiKey: "k" });
  if (!result.ok) assert.fail(result.message);
  assert.equal(result.apiKeyEnv, "MY_KEY");
});

test("a stored key satisfies the requirement for the same env", () => {
  const missing = buildModelConfig({}, { provider: "deepseek", model: "m", apiKey: "" });
  assert.equal(missing.ok, false);
  if (missing.ok) return;
  assert.match(missing.message, /missing api key for deepseek/);
  const stored = buildModelConfig({}, { provider: "deepseek", model: "m", apiKey: "", hasStoredKey: true });
  assert.equal(stored.ok, true);
});

test("opencode requires a key", () => {
  const missing = buildModelConfig({}, { provider: "opencode", model: "gpt-5.5", apiKey: "" });
  assert.equal(missing.ok, false);
  const result = buildModelConfig({}, { provider: "opencode", model: "gpt-5.5", apiKey: "k" });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.apiKeyEnv, "OPENCODE_API_KEY");
});

test("rejects unknown providers, empty models and bad base urls", () => {
  const unknown = buildModelConfig({}, { provider: "cohere", model: "m", apiKey: "k" });
  assert.equal(unknown.ok, false);
  const empty = buildModelConfig({}, { provider: "deepseek", model: "  ", apiKey: "k" });
  assert.equal(empty.ok, false);
  const base = buildModelConfig({}, { provider: "deepseek", model: "m", apiKey: "k", baseUrl: "ftp://x" });
  assert.equal(base.ok, false);
});