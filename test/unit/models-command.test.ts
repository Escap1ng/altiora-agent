import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { test } from "node:test";
import { modelsCommand } from "../../src/cli/models.ts";
import { startMockServer } from "../mock/openai-server.ts";

function capture(): { stream: Writable; text: () => string } {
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
  const root = await mkdtemp(join(tmpdir(), "altiora-models-"));
  const cwd = join(root, "work");
  const configDir = join(root, "config");
  await mkdir(cwd, { recursive: true });
  await mkdir(configDir, { recursive: true });
  await writeFile(join(configDir, "config.json"), JSON.stringify(config), "utf8");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ALTIORA_CONFIG_DIR: configDir,
    ALTIORA_DATA_DIR: join(root, "data"),
    MAIN_KEY: "main-key",
    CLAUDE_KEY: "claude-key",
  };
  delete env.ALTIORA_MODEL;
  delete env.ALTIORA_BASE_URL;
  delete env.ALTIORA_API_KEY;
  delete env.ALTIORA_CONTEXT_WINDOW;
  delete env.ALTIORA_PROVIDER;
  return { cwd, env };
}

test("prints the active model and configured profiles as json", async () => {
  const { cwd, env } = await fixture({
    provider: "openai",
    baseUrl: "https://api.example/v1",
    model: "deepseek-v4-pro",
    apiKeyEnv: "MAIN_KEY",
    models: {
      claude: { provider: "anthropic", model: "claude-fable-5-2", apiKeyEnv: "CLAUDE_KEY", contextWindow: 1000000 },
      small: { model: "deepseek-flash" },
    },
    routing: { subagentDefault: "small", compaction: "small" },
  });
  const out = capture();
  const err = capture();
  const code = await modelsCommand(["--json"], { cwd, env, stdout: out.stream, stderr: err.stream });
  assert.equal(code, 0);
  const payload = JSON.parse(out.text()) as {
    active: { model: string; provider: string; contextWindow: number | "auto" };
    profiles: { name: string; provider: string; baseUrl: string; contextWindow: number | "auto"; routing: string[] }[];
  };
  assert.equal(payload.active.model, "deepseek-v4-pro");
  assert.equal(payload.active.provider, "openai");
  assert.deepEqual(
    payload.profiles.map((profile) => profile.name),
    ["claude", "small"],
  );
  const claude = payload.profiles[0]!;
  assert.equal(claude.provider, "anthropic");
  assert.equal(claude.baseUrl, "https://api.anthropic.com");
  assert.equal(claude.contextWindow, 1000000);
  const small = payload.profiles[1]!;
  assert.deepEqual(small.routing, ["compaction", "subagent"]);
  assert.equal(err.text(), "");
});

test("prints a readable table and lists live models", async () => {
  const server = await startMockServer((request) => ({
    headers: { "content-type": "application/json" },
    body: request.url.includes("limit=1000")
      ? JSON.stringify({ data: [{ id: "claude-opus-5-5" }, { id: "claude-sonnet-5-5" }] })
      : JSON.stringify({ data: [{ id: "deepseek-flash", context_window: 1048576 }] }),
  }));
  try {
    const { cwd, env } = await fixture({
      provider: "openai",
      baseUrl: server.url,
      model: "deepseek-v4-pro",
      apiKeyEnv: "MAIN_KEY",
      models: {
        claude: {
          provider: "anthropic",
          model: "claude-opus-5-5",
          baseUrl: server.url.replace(/\/v1$/, ""),
          apiKeyEnv: "CLAUDE_KEY",
        },
        small: { model: "deepseek-flash" },
      },
    });
    const out = capture();
    const err = capture();
    const code = await modelsCommand(["--live"], { cwd, env, stdout: out.stream, stderr: err.stream });
    assert.equal(code, 0);
    const text = out.text();
    assert.match(text, /active deepseek-v4-pro provider=openai/);
    assert.match(text, /claude\s+claude-opus-5-5 provider=anthropic/);
    assert.match(text, /live claude: claude-opus-5-5 claude-sonnet-5-5/);
    assert.match(text, /live small: deepseek-flash\(1048576\)/);
    assert.equal(err.text(), "");
  } finally {
    await server.close();
  }
});

test("reports an invalid config without printing a table", async () => {
  const { cwd, env } = await fixture({ model: "m", routing: { compaction: 7 } });
  const out = capture();
  const err = capture();
  const code = await modelsCommand([], { cwd, env, stdout: out.stream, stderr: err.stream });
  assert.equal(code, 1);
  assert.match(err.text(), /routing\.compaction must be a non-empty string/);
  assert.equal(out.text(), "");
});
test("lists provider presets on demand", async () => {
  const { cwd, env } = await fixture({
    provider: "openai",
    baseUrl: "https://api.example/v1",
    model: "deepseek-v4-pro",
    apiKeyEnv: "MAIN_KEY",
  });
  const out = capture();
  const err = capture();
  const code = await modelsCommand(["--presets"], { cwd, env, stdout: out.stream, stderr: err.stream });
  assert.equal(code, 0);
  const text = out.text();
  assert.match(text, /preset gemini\s+kind=gemini baseUrl=https:\/\/generativelanguage\.googleapis\.com key=GEMINI_API_KEY/);
  assert.match(text, /preset deepseek\s+kind=openai baseUrl=https:\/\/api\.deepseek\.com key=DEEPSEEK_API_KEY/);
  assert.match(text, /preset opencode\s+kind=openai baseUrl=https:\/\/opencode\.ai\/zen\/v1 key=OPENCODE_API_KEY/);
  assert.equal(err.text(), "");
});
