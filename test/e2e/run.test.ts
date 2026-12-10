import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { sseChunks, startMockServer } from "../mock/openai-server.ts";

const cli = fileURLToPath(new URL("../../src/cli/main.ts", import.meta.url));
const cleanups: string[] = [];

function envFor(cwd: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ALTIORA_API_KEY: "test-key",
    ALTIORA_DATA_DIR: join(cwd, ".data"),
    ALTIORA_CONTEXT_WINDOW: "128000",
  };
}

function autoEnv(cwd: string): NodeJS.ProcessEnv {
  const env = envFor(cwd);
  delete env.ALTIORA_CONTEXT_WINDOW;
  return env;
}

after(async () => {
  await Promise.all(cleanups.map((directory) => rm(directory, { recursive: true, force: true })));
});

async function workspace(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "altiora-e2e-"));
  cleanups.push(directory);
  return directory;
}

interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function runCli(args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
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

test("prints streamed text from an openai-compatible endpoint", async () => {
  const cwd = await workspace();
  const server = await startMockServer(() => ({
    chunks: sseChunks([
      { choices: [{ delta: { content: "Hello " } }] },
      { choices: [{ delta: { content: "from mock" }, finish_reason: "stop" }] },
    ]),
  }));
  try {
    const result = await runCli(["run", "say hi", "--base-url", server.url, "--model", "test-model"], {
      cwd,
      env: envFor(cwd),
    });

    assert.equal(result.code, 0);
    assert.equal(result.stdout, "Hello from mock\n");
    assert.equal(result.stderr, "");

    const body = server.requests[0]?.body;
    assert.equal(body?.["model"], "test-model");
    const messages = body?.["messages"] as Record<string, unknown>[];
    assert.equal(messages[0]?.["role"], "system");
    assert.deepEqual(messages[1], { role: "user", content: "say hi" });
  } finally {
    await server.close();
  }
});

test("injects the skill catalog into the system prompt", async () => {
  const cwd = await workspace();
  await mkdir(join(cwd, ".altiora", "skills"), { recursive: true });
  await writeFile(
    join(cwd, ".altiora", "skills", "review.md"),
    "---\ndescription: Review a diff\n---\nRead the diff, then report.\n",
  );
  const server = await startMockServer(() => ({
    chunks: sseChunks([{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }]),
  }));

  try {
    const result = await runCli(["run", "hello", "--base-url", server.url, "--model", "test-model"], {
      cwd,
      env: envFor(cwd),
    });

    assert.equal(result.code, 0);
    const messages = server.requests[0]?.body?.["messages"] as Record<string, unknown>[];
    assert.equal(messages[0]?.["role"], "system");
    assert.match(String(messages[0]?.["content"]), /# Skills/);
    assert.match(String(messages[0]?.["content"]), /- review: Review a diff/);
  } finally {
    await server.close();
  }
});

test("rewinds files and truncates the session log across checkpoints", async () => {
  const cwd = await workspace();
  const server = await startMockServer((_request, index) => {
    if (index === 0) return { chunks: sseChunks([toolCall("call_a", "write", { path: "a.txt", content: "A" })]) };
    if (index === 1) {
      return { chunks: sseChunks([toolCall("call_bash", "bash", { command: 'node -e "console.log(1)"' })]) };
    }
    if (index === 2) return { chunks: sseChunks([toolCall("call_b", "write", { path: "b.txt", content: "B" })]) };
    return { chunks: sseChunks([{ choices: [{ delta: { content: "done" }, finish_reason: "stop" }] }]) };
  });

  try {
    const run = await runCli(
      [
        "run",
        "make files",
        "--base-url",
        server.url,
        "--model",
        "test-model",
        "--allow",
        "write",
        "--allow",
        "bash",
        "--output-format",
        "json",
      ],
      { cwd, env: envFor(cwd) },
    );
    assert.equal(run.code, 0);
    const summary = JSON.parse(run.stdout.trim().split("\n").at(-1) ?? "{}") as { session_id?: string };
    const id = summary.session_id ?? "";
    assert.match(id, /^s_/);
    assert.equal(await readFile(join(cwd, "a.txt"), "utf8"), "A");
    assert.equal(await readFile(join(cwd, "b.txt"), "utf8"), "B");

    await writeFile(join(cwd, "a.txt"), "edited", "utf8");

    const first = await runCli(["sessions", "rewind", id], { cwd, env: envFor(cwd) });
    assert.equal(first.code, 0);
    assert.match(first.stdout, /to checkpoint 3/);
    assert.equal(existsSync(join(cwd, "b.txt")), false);
    assert.equal(await readFile(join(cwd, "a.txt"), "utf8"), "edited");

    const second = await runCli(["sessions", "rewind", id], { cwd, env: envFor(cwd) });
    assert.equal(second.code, 0);
    assert.match(second.stdout, /to checkpoint 2/);
    assert.equal(await readFile(join(cwd, "a.txt"), "utf8"), "edited");

    const third = await runCli(["sessions", "rewind", id], { cwd, env: envFor(cwd) });
    assert.equal(third.code, 0);
    assert.match(third.stdout, /to checkpoint 1/);
    assert.equal(existsSync(join(cwd, "a.txt")), false);

    const shown = await runCli(["sessions", "show", id, "--json"], { cwd, env: envFor(cwd) });
    assert.equal(shown.code, 0);
    const records = JSON.parse(shown.stdout) as { t: string }[];
    assert.equal(records.some((record) => record.t === "tool/call"), false);
    assert.equal(records.some((record) => record.t === "tool/result"), false);
    assert.equal(records.some((record) => record.t === "assistant/attempt"), true);
  } finally {
    await server.close();
  }
});

test("runs tools across steps and feeds results back", async () => {  const cwd = await workspace();
  const server = await startMockServer((_request, index) => {
    if (index === 0) {
      return { chunks: sseChunks([toolCall("call_1", "write", { path: "note.txt", content: "hi" })]) };
    }
    if (index === 1) {
      return { chunks: sseChunks([toolCall("call_2", "bash", { command: 'node -e "console.log(42)"' })]) };
    }
    return {
      chunks: sseChunks([{ choices: [{ delta: { content: "done" }, finish_reason: "stop" }] }]),
    };
  });

  try {
    const result = await runCli(
      [
        "run",
        "make a note",
        "--base-url",
        server.url,
        "--model",
        "test-model",
        "--allow",
        "write",
        "--allow",
        "bash",
      ],
      { cwd, env: envFor(cwd) },
    );

    assert.equal(result.code, 0);
    assert.equal(result.stdout, "done\n");
    assert.equal(await readFile(join(cwd, "note.txt"), "utf8"), "hi");
    assert.match(result.stderr, /\[write note\.txt\]/);
    assert.match(result.stderr, /\[bash node -e/);

    const second = server.requests[1]?.body;
    const messages = second?.["messages"] as Record<string, unknown>[];
    assert.equal(messages.length, 4);
    assert.equal(messages[0]?.["role"], "system");
    assert.equal(messages[2]?.["role"], "assistant");
    assert.equal(messages[3]?.["role"], "tool");
    assert.equal(messages[3]?.["tool_call_id"], "call_1");
    assert.match(String(messages[3]?.["content"]), /wrote 2 bytes to note\.txt/);

    const bashResult = (server.requests[2]?.body?.["messages"] as Record<string, unknown>[]).at(-1);
    assert.match(String(bashResult?.["content"]), /42/);
  } finally {
    await server.close();
  }
});

test("denies tools without a matching allow rule", async () => {
  const cwd = await workspace();
  const server = await startMockServer((_request, index) =>
    index === 0
      ? { chunks: sseChunks([toolCall("call_1", "write", { path: "blocked.txt", content: "x" })]) }
      : { chunks: sseChunks([{ choices: [{ delta: { content: "blocked" }, finish_reason: "stop" }] }]) },
  );

  try {
    const result = await runCli(["run", "write a file", "--base-url", server.url, "--model", "m"], {
      cwd,
      env: envFor(cwd),
    });

    assert.equal(result.code, 0);
    assert.equal(existsSync(join(cwd, "blocked.txt")), false);
    assert.match(result.stderr, /\[write\] denied: no matching rule/);

    const second = server.requests[1]?.body;
    const toolMessage = (second?.["messages"] as Record<string, unknown>[]).at(-1);
    assert.match(String(toolMessage?.["content"]), /denied/);
  } finally {
    await server.close();
  }
});

test("detects the context window from the models endpoint", async () => {
  const cwd = await workspace();
  const server = await startMockServer((request) => {
    if (request.url === "/v1/models") {
      return {
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ data: [{ id: "m", context_window: 1048576, max_output: 393216 }] }),
      };
    }
    return { chunks: sseChunks([{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] }]) };
  });
  try {
    const result = await runCli(
      ["run", "hello", "--base-url", server.url, "--model", "m", "--verbose"],
      { cwd, env: autoEnv(cwd) },
    );

    assert.equal(result.code, 0);
    assert.equal(result.stdout, "hi\n");
    assert.match(result.stderr, /\[context\] window=1048576 source=models/);
    assert.equal(server.requests[0]?.url, "/v1/models");
    assert.equal(server.requests[1]?.url, "/v1/chat/completions");
  } finally {
    await server.close();
  }
});

test("an explicit context window skips model discovery", async () => {
  const cwd = await workspace();
  const server = await startMockServer(() => ({
    chunks: sseChunks([{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] }]),
  }));
  try {
    const result = await runCli(
      ["run", "hello", "--base-url", server.url, "--model", "m", "--context-window", "200000", "--verbose"],
      { cwd, env: autoEnv(cwd) },
    );

    assert.equal(result.code, 0);
    assert.equal(result.stdout, "hi\n");
    assert.match(result.stderr, /\[context\] window=200000 source=config/);
    assert.equal(server.requests.length, 1);
    assert.equal(server.requests[0]?.url, "/v1/chat/completions");
  } finally {
    await server.close();
  }
});

test("falls back to the default window when the endpoint has no model listing", async () => {
  const cwd = await workspace();
  const server = await startMockServer((request) =>
    request.url === "/v1/models"
      ? { status: 404, body: "not found" }
      : { chunks: sseChunks([{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] }]) },
  );
  try {
    const result = await runCli(
      ["run", "hello", "--base-url", server.url, "--model", "m", "--verbose"],
      { cwd, env: autoEnv(cwd) },
    );

    assert.equal(result.code, 0);
    assert.equal(result.stdout, "hi\n");
    assert.match(result.stderr, /\[context\] window=128000 source=fallback/);
  } finally {
    await server.close();
  }
});

test("exits 1 with a clear message when the api key is missing", async () => {
  const cwd = await workspace();
  const env = envFor(cwd);
  delete env.ALTIORA_API_KEY;

  const result = await runCli(["run", "hi", "--model", "some-model"], { cwd, env });

  assert.equal(result.code, 1);
  assert.match(result.stderr, /missing api key: set ALTIORA_API_KEY/);
});

interface NdjsonLine {
  type: string;
  subtype?: string;
  session_id?: string;
  message?: { role: string; content: { type: string; text?: string }[] };
  result?: string;
}

function parseNdjson(stdout: string): NdjsonLine[] {
  return stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as NdjsonLine);
}

test("emits stream-json events and a result", async () => {
  const cwd = await workspace();
  const server = await startMockServer(() => ({
    chunks: sseChunks([{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] }]),
  }));
  try {
    const result = await runCli(
      ["run", "hello", "--base-url", server.url, "--model", "m", "--output-format", "stream-json"],
      { cwd, env: envFor(cwd) },
    );

    assert.equal(result.code, 0);
    const lines = parseNdjson(result.stdout);
    assert.equal(lines[0]?.type, "system");
    assert.equal(lines[0]?.subtype, "init");
    assert.match(lines[0]?.session_id ?? "", /^s_/);

    const assistant = lines.find((line) => line.type === "assistant");
    assert.equal(assistant?.message?.content[0]?.text, "hi");

    const last = lines.at(-1);
    assert.equal(last?.type, "result");
    assert.equal(last?.subtype, "success");
    assert.equal(last?.session_id, lines[0]?.session_id);
  } finally {
    await server.close();
  }
});

test("resumes a session with the prior conversation", async () => {
  const cwd = await workspace();
  const server = await startMockServer((_request, index) => ({
    chunks: sseChunks([
      { choices: [{ delta: { content: index === 0 ? "first" : "second" }, finish_reason: "stop" }] },
    ]),
  }));

  try {
    const first = await runCli(
      ["run", "first turn", "--base-url", server.url, "--model", "m"],
      { cwd, env: envFor(cwd) },
    );
    assert.equal(first.stdout, "first\n");

    const list = await runCli(["sessions", "list", "--json"], { cwd, env: envFor(cwd) });
    const sessions = JSON.parse(list.stdout) as { id: string }[];
    assert.equal(sessions.length, 1);
    const id = sessions[0]!.id;

    const second = await runCli(
      ["run", "another", "--resume", id, "--base-url", server.url, "--model", "m"],
      { cwd, env: envFor(cwd) },
    );
    assert.equal(second.stdout, "second\n");

    const messages = server.requests[1]?.body?.["messages"] as Record<string, unknown>[];
    assert.deepEqual(
      messages.map((message) => message["role"]),
      ["system", "user", "assistant", "user"],
    );
    assert.equal(messages[1]?.["content"], "first turn");
  } finally {
    await server.close();
  }
});

test("forks a session into a new log without touching the source", async () => {
  const cwd = await workspace();
  const server = await startMockServer((_request, index) => ({
    chunks: sseChunks([
      { choices: [{ delta: { content: index === 0 ? "one" : "two" }, finish_reason: "stop" }] },
    ]),
  }));

  try {
    await runCli(["run", "base", "--base-url", server.url, "--model", "m"], { cwd, env: envFor(cwd) });
    const list = await runCli(["sessions", "list", "--json"], { cwd, env: envFor(cwd) });
    const sourceId = (JSON.parse(list.stdout) as { id: string }[])[0]!.id;

    const forked = await runCli(
      ["run", "child", "--fork", sourceId, "--base-url", server.url, "--model", "m"],
      { cwd, env: envFor(cwd) },
    );
    assert.equal(forked.stdout, "two\n");

    const after = JSON.parse(
      (await runCli(["sessions", "list", "--json"], { cwd, env: envFor(cwd) })).stdout,
    ) as { id: string }[];
    assert.equal(after.length, 2);
    assert.ok(after.some((session) => session.id === sourceId));
    assert.ok(after.some((session) => session.id !== sourceId));

    const show = await runCli(["sessions", "show", sourceId], { cwd, env: envFor(cwd) });
    assert.match(show.stdout, /assistant: one/);
  } finally {
    await server.close();
  }
});

test("retries a connection reset transparently in a headless run", async () => {
  const cwd = await workspace();
  const server = await startMockServer((_request, index) =>
    index === 0 ? { destroy: true } : {
      chunks: sseChunks([{ choices: [{ delta: { content: "survived" }, finish_reason: "stop" }] }]),
    },
  );
  try {
    const result = await runCli(["run", "hi", "--base-url", server.url, "--model", "m"], {
      cwd,
      env: envFor(cwd),
    });

    assert.equal(result.code, 0);
    assert.equal(result.stdout, "survived\n");
    assert.equal(server.requests.length, 2);
  } finally {
    await server.close();
  }
});

test("fails cleanly when the stream breaks mid-response", async () => {
  const cwd = await workspace();
  const server = await startMockServer(() => ({
    chunks: sseChunks([{ choices: [{ delta: { content: "Hel" } }] }]),
    destroy: { afterChunks: 1 },
  }));
  try {
    const result = await runCli(["run", "hi", "--base-url", server.url, "--model", "m"], {
      cwd,
      env: envFor(cwd),
    });

    assert.equal(result.code, 1);
    assert.match(result.stdout, /Hel/);
    assert.notEqual(result.stderr, "");

    const list = await runCli(["sessions", "list", "--json"], { cwd, env: envFor(cwd) });
    const sessions = JSON.parse(list.stdout) as { id: string }[];
    assert.equal(sessions.length, 1, "the failed turn must still leave a resumable session log");
  } finally {
    await server.close();
  }
});

test("prints a single json result object", async () => {
  const cwd = await workspace();
  const server = await startMockServer(() => ({
    chunks: sseChunks([{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] }]),
  }));
  try {
    const result = await runCli(
      ["run", "hello", "--base-url", server.url, "--model", "m", "--output-format", "json"],
      { cwd, env: envFor(cwd) },
    );

    assert.equal(result.code, 0);
    const parsed = JSON.parse(result.stdout) as { type: string; result: string; subtype: string };
    assert.equal(parsed.type, "result");
    assert.equal(parsed.subtype, "success");
    assert.equal(parsed.result, "hi");
  } finally {
    await server.close();
  }
});

test("init writes project config and AGENTS.md once", async () => {
  const cwd = await workspace();

  const first = await runCli(["init"], { cwd, env: envFor(cwd) });
  assert.equal(first.code, 0);
  assert.match(first.stdout, /wrote/);
  assert.equal(existsSync(join(cwd, ".altiora", "config.json")), true);
  assert.equal(existsSync(join(cwd, "AGENTS.md")), true);

  const config = JSON.parse(await readFile(join(cwd, ".altiora", "config.json"), "utf8")) as {
    permissions: { mode: string };
  };
  assert.equal(config.permissions.mode, "default");

  const second = await runCli(["init"], { cwd, env: envFor(cwd) });
  assert.match(second.stdout, /nothing to write/);
});

function runChat(args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }, lines: string[]): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, "chat", ...args], {
      cwd: options.cwd,
      env: options.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let sent = 0;
    const pump = (): void => {
      const prompts = (stdout.match(/altiora> /g) ?? []).length;
      while (sent < lines.length && prompts > sent) {
        child.stdin.write(`${lines[sent]}\n`);
        sent += 1;
      }
    };
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("chat did not exit in time"));
    }, 20000);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
      pump();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

test("chat streams a turn and exits on /exit", async () => {
  const cwd = await workspace();
  const server = await startMockServer(() => ({
    chunks: sseChunks([{ choices: [{ delta: { content: "hello from chat" }, finish_reason: "stop" }] }]),
  }));

  try {
    const result = await runChat(
      ["--base-url", server.url, "--model", "m"],
      { cwd, env: envFor(cwd) },
      ["hi", "/exit"],
    );

    assert.equal(result.code, 0);
    assert.match(result.stdout, /hello from chat/);
    assert.equal(server.requests.length, 1);
  } finally {
    await server.close();
  }
});

test("chat reports stats and switches models", async () => {
  const cwd = await workspace();
  const server = await startMockServer(() => ({
    chunks: sseChunks([{ choices: [{ delta: { content: "hello" }, finish_reason: "stop" }] }]),
  }));

  try {
    const result = await runChat(
      ["--base-url", server.url, "--model", "m"],
      { cwd, env: envFor(cwd) },
      ["hi", "/stats", "/model other", "/model", "/stats", "/exit"],
    );

    assert.equal(result.code, 0);
    assert.match(result.stdout, /turns=1 steps=1 /);
    assert.match(result.stdout, /tools=0 errors=0 denied=0 /);
    assert.match(result.stdout, /context=\d+\/128000 threshold=95200 source=config/);
    assert.match(result.stdout, /model other provider=openai window=128000 \(config\)/);
    assert.equal(server.requests.length, 1);
  } finally {
    await server.close();
  }
});

test("chat compresses history on /compress and keeps it on the next turn", async () => {
  const cwd = await workspace();
  const configDir = join(cwd, ".cfg");
  await mkdir(configDir, { recursive: true });
  await writeFile(
    join(configDir, "config.json"),
    JSON.stringify({ compaction: { keepTailTokens: 1 } }),
    "utf8",
  );

  let turns = 0;
  const server = await startMockServer((request) => {
    const messages = request.body?.["messages"] as { role: string; content: unknown }[] | undefined;
    const first = messages?.[0];
    if (typeof first?.content === "string" && first.content.includes("Summarize the conversation below")) {
      return { chunks: sseChunks([{ choices: [{ delta: { content: "earlier work" }, finish_reason: "stop" }] }]) };
    }
    turns += 1;
    return { chunks: sseChunks([{ choices: [{ delta: { content: `turn ${turns}` }, finish_reason: "stop" }] }]) };
  });

  try {
    const env = { ...envFor(cwd), ALTIORA_CONFIG_DIR: configDir };
    const result = await runChat(
      ["--base-url", server.url, "--model", "m"],
      { cwd, env },
      ["one", "two", "/compress", "three", "/exit"],
    );

    assert.equal(result.code, 0);
    assert.match(result.stdout, /\[compacted \d+ -> \d+ estimated tokens\]/);
    assert.equal(server.requests.length, 4);

    const last = server.requests.at(-1)?.body?.["messages"] as { role: string; content: unknown }[];
    assert.equal(last[0]?.role, "system");
    assert.equal(last[1]?.content, "Summary of earlier conversation:\nearlier work");
    assert.equal(last[2]?.content, "two");
    assert.equal(last.at(-1)?.content, "three");
  } finally {
    await server.close();
  }
});
