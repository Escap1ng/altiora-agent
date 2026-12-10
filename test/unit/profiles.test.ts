import assert from "node:assert/strict";
import { test } from "node:test";
import {
  resolveModelSwitch,
  resolveProfiles,
  type ModelRole,
  type ProfileResolution,
  type ResolvedProfile,
} from "../../src/config/profiles.ts";
import { resolveConfig, validateConfig, type Config } from "../../src/config/schema.ts";

const env: NodeJS.ProcessEnv = { MAIN_KEY: "main-key", SMALL_KEY: "small-key" };

function config(partial: Partial<Config>): Config {
  return resolveConfig({ model: "big-model", apiKeyEnv: "MAIN_KEY", ...partial });
}

function expectOk(resolution: ProfileResolution): Record<ModelRole, ResolvedProfile> {
  if (!resolution.ok) assert.fail(resolution.error);
  return resolution.profiles;
}

test("roles inherit the main model when routing is empty", () => {
  const profiles = expectOk(resolveProfiles(config({}), env));
  for (const role of ["compaction", "subagent", "explore", "planner", "executor"] as const) {
    assert.equal(profiles[role].model, "big-model");
    assert.equal(profiles[role].name, "main");
    assert.equal(profiles[role].apiKey, "main-key");
  }
});

test("routing sends compaction and executor to the small profile", () => {
  const profiles = expectOk(
    resolveProfiles(
      config({
        models: { small: { model: "small-model", contextWindow: 8000 } },
        routing: { compaction: "small", executor: "small" },
      }),
      env,
    ),
  );

  assert.equal(profiles.compaction.model, "small-model");
  assert.equal(profiles.compaction.name, "small");
  assert.equal(profiles.compaction.contextWindow, 8000);
  assert.equal(profiles.compaction.apiKey, "main-key");
  assert.equal(profiles.explore.model, "big-model");
});

test("a profile can use its own endpoint and key", () => {
  const profiles = expectOk(
    resolveProfiles(
      config({
        models: {
          small: { model: "s", baseUrl: "https://small.example/v1", apiKeyEnv: "SMALL_KEY" },
        },
        routing: { subagentDefault: "small" },
      }),
      env,
    ),
  );

  const subagent = profiles.subagent;
  assert.equal(subagent.baseUrl, "https://small.example/v1");
  assert.equal(subagent.apiKey, "small-key");
  assert.equal(subagent.contextWindow, "auto");
});

test("reports unknown routing targets and missing keys", () => {
  const unknown = resolveProfiles(config({ routing: { compaction: "missing" } }), env);
  assert.equal(unknown.ok, false);
  assert.match(unknown.ok ? "" : unknown.error, /unknown model profile: missing/);

  const missing = resolveProfiles(
    config({ models: { small: { model: "s", apiKeyEnv: "ABSENT" } }, routing: { compaction: "small" } }),
    env,
  );
  assert.equal(missing.ok, false);
  assert.match(missing.ok ? "" : missing.error, /missing api key for model profile small/);
});

test("validateConfig checks model profiles, routing and subagents", () => {
  assert.deepEqual(validateConfig({ models: { small: { model: "s" } }, routing: {}, subagents: {} }), []);

  const problems = validateConfig({
    models: {
      "bad name": { model: "m" },
      empty: { model: "" },
      weird: { model: "m", baseUrl: "ftp://x", contextWindow: 0, temperature: "hot", maxOutputTokens: -1 },
    },
    routing: { compaction: 3 },
    subagents: { maxConcurrency: 0 },
  });

  assert.ok(problems.some((problem) => problem.includes("models.bad name")));
  assert.ok(problems.some((problem) => problem.includes("models.empty.model")));
  assert.ok(problems.some((problem) => problem.includes("models.weird.baseUrl")));
  assert.ok(problems.some((problem) => problem.includes("models.weird.contextWindow")));
  assert.ok(problems.some((problem) => problem.includes("models.weird.temperature")));
  assert.ok(problems.some((problem) => problem.includes("models.weird.maxOutputTokens")));
  assert.ok(problems.some((problem) => problem.includes("routing.compaction")));
  assert.ok(problems.some((problem) => problem.includes("subagents.maxConcurrency")));
});
test("a profile can select the Anthropic provider and default host", () => {
  const profiles = expectOk(
    resolveProfiles(
      config({
        models: {
          claude: { provider: "anthropic", model: "claude-fable-5-2", apiKeyEnv: "SMALL_KEY" },
        },
        routing: { subagentDefault: "claude" },
      }),
      env,
    ),
  );
  assert.equal(profiles.subagent.provider, "anthropic");
  assert.equal(profiles.subagent.baseUrl, "https://api.anthropic.com");
  assert.equal(profiles.subagent.apiKey, "small-key");
});

test("rejects unknown providers", () => {
  const resolution = resolveProfiles(config({ provider: "cohere" }), env);
  assert.equal(resolution.ok, false);
  if (resolution.ok) return;
  assert.match(resolution.error, /unknown provider/);
});

test("a vendor preset supplies the endpoint and key env", () => {
  const profiles = expectOk(
    resolveProfiles(
      config({
        models: {
          ds: { provider: "deepseek", model: "deepseek-flash" },
        },
        routing: { explore: "ds" },
      }),
      { ...env, DEEPSEEK_API_KEY: "ds-key" },
    ),
  );
  assert.equal(profiles.explore.provider, "deepseek");
  assert.equal(profiles.explore.baseUrl, "https://api.deepseek.com");
  assert.equal(profiles.explore.apiKeyEnv, "DEEPSEEK_API_KEY");
  assert.equal(profiles.explore.apiKey, "ds-key");
});

test("a local preset without a required key does not fail resolution", () => {
  const profiles = expectOk(
    resolveProfiles(
      config({
        models: {
          local: { provider: "ollama", model: "qwen3.8:27b" },
        },
        routing: { planner: "local" },
      }),
      env,
    ),
  );
  assert.equal(profiles.planner.provider, "ollama");
  assert.equal(profiles.planner.baseUrl, "http://127.0.0.1:11434/v1");
  assert.equal(profiles.planner.apiKey, "");
});

test("switching to a vendor profile rewrites endpoint and key env", () => {
  const base = config({
    models: {
      ds: { provider: "deepseek", model: "deepseek-v4-pro", contextWindow: 1000000 },
    },
  });
  const switched = resolveModelSwitch(base, { ...env, DEEPSEEK_API_KEY: "ds-key" }, "ds");
  if (!switched.ok) assert.fail(switched.error);
  assert.equal(switched.value.config.provider, "deepseek");
  assert.equal(switched.value.config.baseUrl, "https://api.deepseek.com");
  assert.equal(switched.value.config.apiKeyEnv, "DEEPSEEK_API_KEY");
  assert.equal(switched.value.profiles.main.apiKey, "ds-key");
});

test("switching to a profile rewrites provider, endpoint and window", () => {
  const base = config({
    models: {
      claude: {
        provider: "anthropic",
        model: "claude-opus-5-5",
        apiKeyEnv: "SMALL_KEY",
        contextWindow: 1000000,
      },
    },
  });
  const switched = resolveModelSwitch(base, env, "claude");
  if (!switched.ok) assert.fail(switched.error);
  assert.equal(switched.value.config.model, "claude-opus-5-5");
  assert.equal(switched.value.config.provider, "anthropic");
  assert.equal(switched.value.config.baseUrl, "https://api.anthropic.com");
  assert.equal(switched.value.config.apiKeyEnv, "SMALL_KEY");
  assert.equal(switched.value.config.contextWindow, 1000000);
  assert.equal(switched.value.profiles.main.provider, "anthropic");
  assert.equal(switched.value.profiles.main.apiKey, "small-key");
});

test("switching to a raw model keeps the current endpoint", () => {
  const base = config({ contextWindow: 64000 });
  const switched = resolveModelSwitch(base, env, "some-new-model");
  if (!switched.ok) assert.fail(switched.error);
  assert.equal(switched.value.config.model, "some-new-model");
  assert.equal(switched.value.config.provider, "openai");
  assert.equal(switched.value.config.baseUrl, base.baseUrl);
  assert.equal(switched.value.config.contextWindow, 64000);
});

test("an unknown profile name is treated as a raw model", () => {
  const switched = resolveModelSwitch(config({}), env, "missing-profile");
  if (!switched.ok) assert.fail(switched.error);
  assert.equal(switched.value.config.model, "missing-profile");
});
