import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { test } from "node:test";
import { buildRuntime, switchMainModel } from "../../src/runtime/runtime.ts";
import { startMockServer } from "../mock/openai-server.ts";

function sink(): { stream: Writable; text: () => string } {
  let content = "";
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      content += String(chunk);
      callback();
    },
  });
  return { stream, text: () => content };
}

async function fixture(config: Record<string, unknown>): Promise<{ cwd: string; env: NodeJS.ProcessEnv }> {
  const root = await mkdtemp(join(tmpdir(), "altiora-switch-"));
  const cwd = join(root, "work");
  const configDir = join(root, "config");
  await mkdir(cwd, { recursive: true });
  await mkdir(configDir, { recursive: true });
  await writeFile(join(configDir, "config.json"), JSON.stringify({ model: "big", ...config }), "utf8");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ALTIORA_CONFIG_DIR: configDir,
    ALTIORA_DATA_DIR: join(root, "data"),
    ALTIORA_WORKSPACE: cwd,
    MAIN_KEY: "main-key",
    SMALL_KEY: "small-key",
    CLAUDE_KEY: "claude-key",
  };
  delete env.ALTIORA_MODEL;
  delete env.ALTIORA_BASE_URL;
  delete env.ALTIORA_API_KEY;
  delete env.ALTIORA_CONTEXT_WINDOW;
  return { cwd, env };
}

test("switches between configured profiles and raw model names", async () => {
  const server = await startMockServer((request) => ({
    headers: { "content-type": "application/json" },
    body: request.url.includes("limit=1000")
      ? JSON.stringify({ data: [{ id: "claude-opus-5-5" }] })
      : JSON.stringify({
          data: [
            { id: "big", context_window: 128000 },
            { id: "small", context_window: 64000 },
          ],
        }),
  }));
  try {
    const anthropicBase = server.url.replace(/\/v1$/, "");
    const { cwd, env } = await fixture({
      baseUrl: server.url,
      apiKeyEnv: "MAIN_KEY",
      models: {
        claude: {
          provider: "anthropic",
          model: "claude-opus-5-5",
          baseUrl: anthropicBase,
          apiKeyEnv: "CLAUDE_KEY",
          contextWindow: 1000000,
        },
        small: { model: "small", apiKeyEnv: "SMALL_KEY" },
      },
      routing: { subagentDefault: "small" },
    });
    const logs = sink();
    const built = await buildRuntime(
      { cwd, env, stderr: logs.stream, version: "test" },
      {},
    );
    if (!built.ok) assert.fail(logs.text());
    const runtime = built.runtime;

    assert.equal(runtime.config.model, "big");
    assert.equal(runtime.contextWindow, 128000);

    const claude = await switchMainModel(runtime, env, "claude");
    assert.equal(claude.ok, true);
    assert.equal(runtime.config.model, "claude-opus-5-5");
    assert.equal(runtime.config.provider, "anthropic");
    assert.equal(runtime.contextWindow, 1000000);
    assert.equal(runtime.provider.id, "anthropic");
    assert.equal(runtime.resolvedModels.subagent.provider.id, "openai-compat");
    assert.equal(runtime.resolvedModels.subagent.model, "small");

    const small = await switchMainModel(runtime, env, "small");
    assert.equal(small.ok, true);
    assert.equal(runtime.config.model, "small");
    assert.equal(runtime.config.provider, "openai");
    assert.equal(runtime.contextWindow, 64000);
    assert.equal(runtime.resolvedModels.subagent.model, "small");

    const raw = await switchMainModel(runtime, env, "big");
    assert.equal(raw.ok, true);
    assert.equal(runtime.config.model, "big");
    assert.equal(runtime.contextWindow, 128000);
  } finally {
    await server.close();
  }
});

test("reports an unknown provider instead of starting", async () => {
  const { cwd, env } = await fixture({
    baseUrl: "https://example.com/v1",
    provider: "cohere",
    apiKeyEnv: "MAIN_KEY",
  });
  const logs = sink();
  const built = await buildRuntime({ cwd, env, stderr: logs.stream, version: "test" }, {});
  assert.equal(built.ok, false);
  assert.match(logs.text(), /unknown provider: cohere/);
});
test("builds a native gemini runtime from a preset", async () => {
  const { cwd, env } = await fixture({
    provider: "gemini",
    model: "gemini-4-argon",
    apiKeyEnv: "GEMINI_KEY",
    contextWindow: 1000000,
  });
  env.GEMINI_KEY = "g-key";
  const logs = sink();
  const built = await buildRuntime({ cwd, env, stderr: logs.stream, version: "test" }, {});
  if (!built.ok) assert.fail(logs.text());
  assert.equal(built.runtime.provider.id, "gemini");
  assert.equal(built.runtime.config.baseUrl, "https://generativelanguage.googleapis.com");
  assert.equal(built.runtime.contextWindow, 1000000);
});
