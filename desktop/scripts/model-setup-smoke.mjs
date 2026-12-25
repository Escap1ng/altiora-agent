import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const electron = join(root, "node_modules", "electron", "dist", "electron.exe");
const dir = await mkdtemp(join(tmpdir(), "altiora-model-smoke-"));
const configDir = join(dir, "config");
const workspace = join(dir, "work");
await mkdir(configDir, { recursive: true });
await mkdir(workspace, { recursive: true });
await writeFile(
  join(configDir, "config.json"),
  JSON.stringify({ mcpServers: { demo: { command: "node", args: ["-e", "process.exit(1)"] } } }),
);

const port = await new Promise((resolve) => {
  const server = net.createServer();
  server.listen(0, "127.0.0.1", () => {
    const assigned = server.address().port;
    server.close(() => resolve(assigned));
  });
});
const child = spawn(electron, [root, `--remote-debugging-port=${port}`], {
  env: {
    ...process.env,
    ALTIORA_CONFIG_DIR: configDir,
    ALTIORA_DATA_DIR: join(dir, "data"),
    ALTIORA_WORKSPACE: workspace,
    ALTIORA_MODEL: "",
    ALTIORA_API_KEY: "",
  },
  stdio: "ignore",
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fail = (message) => {
  console.error(`model-setup-smoke: ${message}`);
  child.kill();
  process.exit(1);
};

let target;
for (let attempt = 0; attempt < 60 && target === undefined; attempt += 1) {
  await sleep(500);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    const pages = await response.json();
    target = pages.find((page) => typeof page.url === "string" && page.url.includes("index.html"));
  } catch {
    continue;
  }
}
if (target === undefined) fail("renderer target not found");

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});
let sequence = 0;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const message = JSON.parse(String(event.data));
  const resolve = pending.get(message.id);
  if (resolve !== undefined) {
    pending.delete(message.id);
    resolve(message);
  }
});
function rpc(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, (message) => {
      if (message.error !== undefined) reject(new Error(message.error.message));
      else resolve(message.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

await rpc("Runtime.enable", {});
async function evaluate(expression) {
  const response = await rpc("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  return response.result?.value;
}
let ready = false;
let lastState;
for (let attempt = 0; attempt < 90 && !ready; attempt += 1) {
  lastState = await evaluate("window.altiora.state()");
  ready = lastState?.ok === true;
  if (!ready) await sleep(500);
}
if (!ready) fail(`agent service never became ready: ${JSON.stringify(lastState)}`);
let startupUi;
for (let attempt = 0; attempt < 20; attempt += 1) {
  startupUi = await evaluate(
    '(() => ({ setupHidden: document.getElementById("model-setup").hidden, promptDisabled: document.getElementById("prompt").disabled }))()',
  );
  if (startupUi?.promptDisabled === true) break;
  await sleep(250);
}
if (startupUi?.setupHidden !== true) fail("model setup card auto-opened on launch");
if (startupUi?.promptDisabled !== true) fail("composer not disabled without a model");
const catalog = await evaluate("window.altiora.modelPresets()");
const presetIds = Array.isArray(catalog?.presets) ? catalog.presets.map((preset) => preset.id) : [];
const expectedIds = [
  "openai",
  "anthropic",
  "gemini",
  "deepseek",
  "qwen",
  "kimi",
  "zhipu",
  "minimax",
  "mimo",
  "xai",
  "opencode",
  "opencode-go",
  "openrouter",
];
if (presetIds.join(",") !== expectedIds.join(",")) fail(`unexpected presets: ${presetIds.join(",")}`);
if (!catalog.presets.every((preset) => Array.isArray(preset.models) && preset.models.length >= 2)) {
  fail("every preset must suggest at least two model ids");
}
const evaluated = await evaluate(
  'window.altiora.configureModel({ provider: "deepseek", model: "deepseek-v4-pro", apiKey: "smoke-key" })',
);
const result = evaluated;
if (result?.ok !== true) fail(`configure failed: ${JSON.stringify(result)}`);
if (result.state?.model !== "deepseek-v4-pro" || result.state?.provider !== "deepseek") {
  fail(`unexpected state: ${JSON.stringify(result.state)}`);
}

const config = JSON.parse(await readFile(join(configDir, "config.json"), "utf8"));
if (config.provider !== "deepseek" || config.model !== "deepseek-v4-pro") fail(`bad config: ${JSON.stringify(config)}`);
if (config.apiKeyEnv !== "DEEPSEEK_API_KEY") fail(`bad apiKeyEnv: ${String(config.apiKeyEnv)}`);
if (typeof config.mcpServers !== "object" || config.mcpServers === null) fail("mcpServers was dropped");
const credentials = JSON.parse(await readFile(join(configDir, "credentials.json"), "utf8"));
const stored = credentials.DEEPSEEK_API_KEY;
if (typeof stored !== "string" || stored === "" || stored === "smoke-key") fail("credential was not encrypted");
const backupDir = join(configDir, "backups");
const backupNames = await import("node:fs/promises").then((fs) => fs.readdir(backupDir));
if (!backupNames.some((name) => name.startsWith("config.json."))) fail("config backup missing");

console.log("model-setup-smoke: ok");
ws.close();
child.kill();
await sleep(500);
await rm(dir, { recursive: true, force: true }).catch(() => undefined);
process.exit(0);