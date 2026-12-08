import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { sseChunks, startMockServer } from "../mock/openai-server.ts";

const cli = fileURLToPath(new URL("../../src/cli/main.ts", import.meta.url));
const cleanups: string[] = [];

after(async () => {
  await Promise.all(cleanups.map((directory) => rm(directory, { recursive: true, force: true })));
});

async function workspace(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "altiora-plan-e2e-"));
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

function envFor(cwd: string, configDir: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ALTIORA_API_KEY: "test-key",
    ALTIORA_CONFIG_DIR: configDir,
    ALTIORA_DATA_DIR: join(cwd, ".data"),
  };
}

const PLAN = {
  goal: "ship it",
  constraints: [],
  steps: [
    { id: "1", title: "first", instructions: "do first" },
    { id: "2", title: "second", instructions: "do second" },
  ],
};

function textReply(text: string): { chunks: string[] } {
  return { chunks: sseChunks([{ choices: [{ delta: { content: text }, finish_reason: "stop" }] }]) };
}

function stepReply(status: "done" | "deviated"): string {
  return `worked\n\`\`\`json\n${JSON.stringify({ status, evidence: "checked", notes: "" })}\n\`\`\``;
}

async function writeConfig(directory: string, extra: Record<string, unknown>): Promise<void> {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "config.json"), JSON.stringify(extra), "utf8");
}

test("plan-execute routes planner and executor to their profiles and revises on failure", async () => {
  const cwd = await workspace();
  const configDir = join(cwd, ".cfg");
  await writeConfig(configDir, {
    strategy: "plan-execute",
    models: {
      big: { model: "planner-m", contextWindow: 100000 },
      small: { model: "executor-m", contextWindow: 100000 },
    },
    routing: { planner: "big", executor: "small" },
  });

  let executorCalls = 0;
  const server = await startMockServer((request) => {
    const model = request.body?.["model"];
    if (model === "planner-m") return textReply(JSON.stringify(PLAN));
    executorCalls += 1;
    return textReply(stepReply(executorCalls === 1 ? "deviated" : "done"));
  });

  try {
    const result = await runCli(["run", "ship it", "--base-url", server.url, "--model", "main-m", "--context-window", "100000"], {
      cwd,
      env: envFor(cwd, configDir),
    });

    assert.equal(result.code, 0);
    assert.deepEqual(
      server.requests.map((request) => request.body?.["model"]),
      ["planner-m", "executor-m", "planner-m", "executor-m", "executor-m"],
    );
    assert.match(result.stderr, /\[plan initial\] 2 steps: ship it/);
    assert.match(result.stderr, /\[plan\] step 1: failed/);
    assert.match(result.stderr, /\[plan\] step 2: done/);
  } finally {
    await server.close();
  }
});

test("--strategy plan-execute overrides the config default", async () => {
  const cwd = await workspace();
  const configDir = join(cwd, ".cfg");
  await writeConfig(configDir, { strategy: "direct" });

  const server = await startMockServer((_request, index) =>
    textReply(index === 0 ? JSON.stringify(PLAN) : stepReply("done")),
  );

  try {
    const result = await runCli(
      ["run", "ship it", "--base-url", server.url, "--model", "m", "--context-window", "100000", "--strategy", "plan-execute"],
      { cwd, env: envFor(cwd, configDir) },
    );

    assert.equal(result.code, 0);
    assert.equal(server.requests.length, 3);
    assert.match(result.stderr, /\[plan initial\]/);
    assert.equal(server.requests[0]?.body?.["model"], "m");
  } finally {
    await server.close();
  }
});

test("rejects an unknown strategy before calling the provider", async () => {
  const cwd = await workspace();
  const configDir = join(cwd, ".cfg");
  await writeConfig(configDir, {});

  const result = await runCli(
    ["run", "ship it", "--base-url", "http://127.0.0.1:9/v1", "--model", "m", "--strategy", "turbo"],
    { cwd, env: envFor(cwd, configDir) },
  );

  assert.equal(result.code, 2);
  assert.match(result.stderr, /unknown strategy: turbo/);
});

test("falls back to direct mode when the planner returns garbage", async () => {
  const cwd = await workspace();
  const configDir = join(cwd, ".cfg");
  await writeConfig(configDir, {
    strategy: "plan-execute",
    models: { big: { model: "planner-m", contextWindow: 100000 } },
    routing: { planner: "big" },
  });

  const server = await startMockServer((request) =>
    request.body?.["model"] === "planner-m" ? textReply("I am not a planner") : textReply("direct answer"),
  );

  try {
    const result = await runCli(
      ["run", "ship it", "--base-url", server.url, "--model", "main-m", "--context-window", "100000"],
      { cwd, env: envFor(cwd, configDir) },
    );

    assert.equal(result.code, 0);
    assert.equal(result.stdout, "direct answer\n");
    const logs = join(cwd, ".data", "sessions");
    const files = (await readdir(logs, { recursive: true })).filter((name) => name.endsWith(".jsonl"));
    assert.equal(files.length, 1);
    const records = (await readFile(join(logs, files[0]!), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { t: string; text?: string });
    assert.ok(
      records.some(
        (record) => record.t === "notice" && /falling back to direct/.test(record.text ?? ""),
      ),
    );
  } finally {
    await server.close();
  }
});