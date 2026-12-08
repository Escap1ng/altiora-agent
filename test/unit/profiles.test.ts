import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveProfiles, type ModelRole, type ProfileResolution, type ResolvedProfile } from "../../src/config/profiles.ts";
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