import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { sseChunks, startMockServer } from "../../test/mock/openai-server.ts";
import { AgentService } from "../dist/agent.js";

const cleanups: string[] = [];

after(async () => {
  await Promise.all(cleanups.map((directory) => rm(directory, { recursive: true, force: true })));
});

async function workspace(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "altiora-desktop-"));
  cleanups.push(directory);
  return directory;
}

function envFor(cwd: string, baseUrl: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ALTIORA_API_KEY: "test-key",
    ALTIORA_BASE_URL: baseUrl,
    ALTIORA_MODEL: "test-model",
    ALTIORA_CONFIG_DIR: join(cwd, ".config"),
    ALTIORA_DATA_DIR: join(cwd, ".data"),
    ALTIORA_WORKSPACE: cwd,
    ALTIORA_CONTEXT_WINDOW: "128000",
  };
}

function toolCall(id: string, name: string, args: unknown): unknown {
  return {
    choices: [
      {
        delta: {
          tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }],
        },
        finish_reason: "tool_calls",
      },
    ],
  };
}

test("streams a turn and records the session", async () => {
  const cwd = await workspace();
  const server = await startMockServer(() => ({
    chunks: sseChunks([{ choices: [{ delta: { content: "hello" }, finish_reason: "stop" }] }]),
  }));
  try {
    const events: { type: string }[] = [];
    const service = await AgentService.create({
      cwd,
      env: envFor(cwd, server.url),
      version: "test",
      send: (_channel, payload) => events.push(payload as { type: string }),
    });

    const outcome = await service.run("hi");
    assert.equal(outcome.ok, true);
    assert.ok(outcome.ok && outcome.stopReason === "completed");
    assert.ok(events.some((event) => event.type === "text-delta"));
    assert.equal(server.requests.length, 1);
    assert.equal(service.sessions().length, 1);
    assert.equal(service.sessions()[0]?.title, "hi");
  } finally {
    await server.close();
  }
});

test("asks for approval before a write and applies it when approved", async () => {
  const cwd = await workspace();
  const server = await startMockServer((_request, index) =>
    index === 0
      ? { chunks: sseChunks([toolCall("call_1", "write", { path: "note.txt", content: "hi" })]) }
      : { chunks: sseChunks([{ choices: [{ delta: { content: "done" }, finish_reason: "stop" }] }]) },
  );

  let service: AgentService | undefined;
  const channels: string[] = [];
  try {
    service = await AgentService.create({
      cwd,
      env: envFor(cwd, server.url),
      version: "test",
      send: (channel, payload) => {
        channels.push(channel);
        if (channel === "altiora:confirm-request") {
          const request = payload as { id: string };
          service?.resolveConfirm(request.id, true);
        }
      },
    });

    const outcome = await service.run("write a note");
    assert.equal(outcome.ok, true);
    assert.ok(channels.includes("altiora:confirm-request"));
    assert.equal(await readFile(join(cwd, "note.txt"), "utf8"), "hi");
  } finally {
    await server.close();
  }
});

test("denies a write when the confirmation is rejected", async () => {
  const cwd = await workspace();
  const server = await startMockServer((_request, index) =>
    index === 0
      ? { chunks: sseChunks([toolCall("call_1", "write", { path: "blocked.txt", content: "x" })]) }
      : { chunks: sseChunks([{ choices: [{ delta: { content: "blocked" }, finish_reason: "stop" }] }]) },
  );

  let service: AgentService | undefined;
  try {
    service = await AgentService.create({
      cwd,
      env: envFor(cwd, server.url),
      version: "test",
      send: (channel, payload) => {
        if (channel === "altiora:confirm-request") {
          const request = payload as { id: string };
          service?.resolveConfirm(request.id, false);
        }
      },
    });

    await service.run("write a file");
    assert.equal(existsSync(join(cwd, "blocked.txt")), false);
  } finally {
    await server.close();
  }
});

test("forwards reasoning deltas and replays them on resume", async () => {
  const cwd = await workspace();
  const server = await startMockServer(() => ({
    chunks: sseChunks([
      { choices: [{ delta: { reasoning_content: "thinking hard" } }] },
      { choices: [{ delta: { content: "answer" }, finish_reason: "stop" }] },
    ]),
  }));
  try {
    const events: { type: string; text?: string }[] = [];
    const service = await AgentService.create({
      cwd,
      env: envFor(cwd, server.url),
      version: "test",
      send: (_channel, payload) => events.push(payload as { type: string; text?: string }),
    });

    await service.run("hi");
    const reasoning = events.find((event) => event.type === "reasoning-delta");
    assert.equal(reasoning?.text, "thinking hard");

    const sessionId = service.state().sessionId;
    service.newSession();
    const reopened = await service.openSession(sessionId);
    assert.equal(reopened.ok, true);
    const assistant = reopened.ok
      ? reopened.history.find((message) => message.role === "assistant")
      : undefined;
    assert.equal(
      assistant !== undefined && assistant.role === "assistant" ? assistant.reasoning : undefined,
      "thinking hard",
    );
  } finally {
    await server.close();
  }
});

test("opens a previous session with its history", async () => {
  const cwd = await workspace();
  const server = await startMockServer(() => ({
    chunks: sseChunks([{ choices: [{ delta: { content: "remembered" }, finish_reason: "stop" }] }]),
  }));
  try {
    const service = await AgentService.create({
      cwd,
      env: envFor(cwd, server.url),
      version: "test",
      send: () => {},
    });

    await service.run("first");
    const sessionId = service.state().sessionId;
    const fresh = service.newSession();
    assert.equal(fresh.ok, true);

    const reopened = await service.openSession(sessionId);
    assert.equal(reopened.ok, true);
    assert.ok(reopened.ok && reopened.history.some((message) => message.role === "user"));
    assert.equal(service.state().sessionId, sessionId);
  } finally {
    await server.close();
  }
});

test("switches to a configured model profile between turns", async () => {
  const cwd = await workspace();
  await mkdir(join(cwd, ".config"), { recursive: true });
  await writeFile(
    join(cwd, ".config", "config.json"),
    JSON.stringify({ models: { small: { model: "small-model" } } }),
    "utf8",
  );
  const server = await startMockServer(() => ({
    chunks: sseChunks([{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }]),
  }));
  try {
    const service = await AgentService.create({
      cwd,
      env: envFor(cwd, server.url),
      version: "test",
      send: () => {},
    });
    assert.deepEqual(
      service.state().models.map((choice) => choice.name),
      ["small"],
    );
    assert.equal(service.state().models[0]?.active, false);

    const switched = await service.switchModel("small");
    assert.equal(switched.ok, true);
    assert.equal(service.state().model, "small-model");
    assert.equal(service.state().models[0]?.active, true);

    const sessionId = service.state().sessionId;
    const log = await readFile(join(service.sessionDirectory(), `${sessionId}.jsonl`), "utf8");
    assert.match(log, /model switched to small-model/);
  } finally {
    await server.close();
  }
});

test("refuses to switch models while a turn is running", async () => {
  const cwd = await workspace();
  const server = await startMockServer(() => ({
    chunks: sseChunks([{ choices: [{ delta: { content: "late" }, finish_reason: "stop" }] }]),
  }));
  try {
    const service = await AgentService.create({
      cwd,
      env: envFor(cwd, server.url),
      version: "test",
      send: () => {},
    });
    const running = service.run("hi");
    const refused = await service.switchModel("other");
    assert.equal(refused.ok, false);
    await running;
  } finally {
    await server.close();
  }
});

test("catalog reports discovered skills and mcp server status", async () => {
  const cwd = await workspace();
  await mkdir(join(cwd, ".config", "skills"), { recursive: true });
  await writeFile(join(cwd, ".config", "skills", "hello.md"), "---\nname: hello\ndescription: says hi\n---\nbody\n");
  await mkdir(join(cwd, ".altiora", "skills"), { recursive: true });
  await writeFile(join(cwd, ".altiora", "skills", "local.md"), "---\ndescription: local skill\n---\nbody\n");
  const fixture = fileURLToPath(new URL("../../test/mock/mcp-server.ts", import.meta.url));
  await writeFile(
    join(cwd, ".config", "config.json"),
    JSON.stringify({
      mcpServers: {
        demo: { command: process.execPath, args: [fixture] },
        off: { command: process.execPath, enabled: false },
      },
    }),
  );
  const server = await startMockServer(() => ({
    chunks: sseChunks([{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }]),
  }));
  try {
    const service = await AgentService.create({
      cwd,
      env: envFor(cwd, server.url),
      version: "test",
      send: () => {},
    });
    try {
      const catalog = service.catalog();
      assert.deepEqual(
        catalog.skills.map((skill) => [skill.name, skill.source]),
        [
          ["hello", "user"],
          ["local", "project"],
        ],
      );
      assert.equal(catalog.skills[0]?.description, "says hi");
      const demo = catalog.connections.find((entry) => entry.name === "demo");
      assert.equal(demo?.enabled, true);
      assert.equal(demo?.toolCount, 2);
      const off = catalog.connections.find((entry) => entry.name === "off");
      assert.equal(off?.enabled, false);
      assert.equal(off?.toolCount, 0);
    } finally {
      service.dispose();
    }
  } finally {
    await server.close();
  }
});

test("opens unconfigured and refuses to run without a model", async () => {
  const cwd = await workspace();
  const env = envFor(cwd, "http://127.0.0.1:9");
  delete env.ALTIORA_MODEL;
  delete env.ALTIORA_API_KEY;
  delete env.ALTIORA_BASE_URL;
  const service = await AgentService.create({ cwd, env, version: "test", send: () => {} });
  try {
    assert.equal(service.state().model, "");
    assert.ok(service.state().configFile.endsWith("config.json"));
    const outcome = await service.run("hi");
    assert.equal(outcome.ok, false);
    assert.match(outcome.ok ? "" : outcome.message, /no model configured/);
  } finally {
    service.dispose();
  }
});

test("reloads the runtime after a model configuration is written", async () => {
  const cwd = await workspace();
  const env = envFor(cwd, "http://127.0.0.1:9");
  const service = await AgentService.create({ cwd, env, version: "test", send: () => {} });
  try {
    assert.equal(service.state().model, "test-model");
    service.setMode("plan");
    await mkdir(join(cwd, ".config"), { recursive: true });
    await writeFile(
      join(cwd, ".config", "config.json"),
      JSON.stringify({
        provider: "gemini",
        model: "gemini-4-argon",
        apiKeyEnv: "GEMINI_TEST_KEY",
        contextWindow: 1000000,
      }),
    );
    const reloadEnv = { ...env, GEMINI_TEST_KEY: "g-key" };
    delete reloadEnv.ALTIORA_MODEL;
    delete reloadEnv.ALTIORA_CONTEXT_WINDOW;
    delete reloadEnv.ALTIORA_BASE_URL;
    delete reloadEnv.ALTIORA_API_KEY;
    const reloaded = await service.reloadModel(reloadEnv);
    if (!reloaded.ok) assert.fail(reloaded.message);
    assert.equal(reloaded.state.model, "gemini-4-argon");
    assert.equal(reloaded.state.provider, "gemini");
    assert.equal(reloaded.state.contextWindow, 1000000);
    assert.equal(reloaded.state.permissionMode, "plan");
    const log = await readFile(
      join(service.sessionDirectory(), `${service.state().sessionId}.jsonl`),
      "utf8",
    );
    assert.match(log, /model configured: gemini-4-argon \(gemini\)/);
  } finally {
    service.dispose();
  }
});

test("keeps history consistent with the session log after a failed turn", async () => {
  const cwd = await workspace();
  const server = await startMockServer((_request, index) =>
    index === 0
      ? { status: 400, body: "{\"error\":{\"message\":\"bad request\"}}" }
      : { chunks: sseChunks([{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }]) },
  );
  try {
    const service = await AgentService.create({
      cwd,
      env: envFor(cwd, server.url),
      version: "test",
      send: () => {},
    });
    try {
      const failed = await service.run("first prompt");
      assert.equal(failed.ok, false);
      const succeeded = await service.run("second prompt");
      assert.equal(succeeded.ok, true);
      assert.equal(server.requests.length, 2);
      const messages = (server.requests[1]?.body?.["messages"] ?? []) as { role: string; content?: unknown }[];
      const userMessages = messages.filter((message) => message.role === "user").map((message) => message.content);
      assert.deepEqual(userMessages, ["first prompt", "second prompt"]);
      const log = await readFile(
        join(service.sessionDirectory(), `${service.state().sessionId}.jsonl`),
        "utf8",
      );
      assert.equal(log.match(/"t":"turn\/start"/g)?.length, 2);
    } finally {
      service.dispose();
    }
  } finally {
    await server.close();
  }
});
