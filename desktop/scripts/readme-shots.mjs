import { app, BrowserWindow, ipcMain } from "electron";
import { mkdir, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const args = process.argv.slice(2);
function arg(name, fallback) {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1];
}
const lang = arg("--lang", "en") === "zh" ? "zh" : "en";
const outDir = arg("--out", join(root, "..", "docs", "screenshots", lang === "en" ? "" : "zh"));
const workspacePath = "D:/projects/altiora";

const copy = {
  en: {
    sessions: [
      ["s_gemini", "Add native Gemini support", 2],
      ["s_presets", "Vendor presets for mainstream APIs", 18],
      ["s_catalog", "Live skills and connections panels", 74],
      ["s_rewind", "Rewind checkpoints for sessions", 210],
    ],
    pin: "s_gemini",
    history: [
      { role: "user", content: "Add native Gemini support and vendor presets to the provider layer." },
      {
        role: "assistant",
        content: [{ type: "text", text: "I will inspect the provider boundary before adding a new wire format." }],
        reasoning: "Gemini uses GenerateContent instead of chat/completions, so it needs its own adapter. Vendor presets only need endpoint defaults.",
      },
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read", input: { path: "src/providers/capabilities.ts" } }] },
      { role: "tool", toolCallId: "t1", output: "export type ProviderId = ...", isError: false },
      {
        role: "assistant",
        content: [{ type: "tool_use", id: "t2", name: "todo_write", input: { todos: [
          { status: "completed", content: "Map the provider boundary" },
          { status: "completed", content: "Add the Gemini adapter" },
          { status: "completed", content: "Ship vendor presets" },
          { status: "completed", content: "Run the test suite" },
        ] } }],
      },
      { role: "tool", toolCallId: "t2", output: "todos updated", isError: false },
      {
        role: "assistant",
        content: [
          { type: "tool_use", id: "t3", name: "write", input: { path: "src/providers/gemini.ts" } },
          { type: "tool_use", id: "t4", name: "write", input: { path: "src/providers/presets.ts" } },
        ],
      },
      { role: "tool", toolCallId: "t3", output: "wrote src/providers/gemini.ts", isError: false },
      { role: "tool", toolCallId: "t4", output: "wrote src/providers/presets.ts", isError: false },
      { role: "assistant", content: [{ type: "tool_use", id: "t5", name: "bash", input: { command: "npm test" } }] },
      { role: "tool", toolCallId: "t5", output: "tests 362\npass 362\nfail 0", isError: false },
      {
        role: "assistant",
        content: [{ type: "text", text:
          "Gemini and the vendor presets are in.\n\n" +
          "- `provider: \"gemini\"` streams through `v1beta:streamGenerateContent` and keeps `thoughtSignature` on tool calls\n" +
          "- `deepseek`, `qwen`, `kimi`, `zhipu`, `minimax`, `mimo`, `xai`, `opencode`, `opencode-go` and `openrouter` fill the endpoint and key variable\n" +
          "- `altiora models --presets` prints the full table\n\n" +
          "`npm test` passes 362 tests across the CLI and the desktop shell." }],
      },
    ],
    previewPath: "src/providers/presets.ts",
    previewText: [
      "const PRESETS = [",
      '  { id: "gemini", kind: "gemini", baseUrl: "https://generativelanguage.googleapis.com" },',
      '  { id: "deepseek", kind: "openai", baseUrl: "https://api.deepseek.com" },',
      '  { id: "qwen", kind: "openai", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1" },',
      '  { id: "kimi", kind: "openai", baseUrl: "https://api.moonshot.cn/v1" },',
      '  { id: "opencode", kind: "openai", baseUrl: "https://opencode.ai/zen/v1" }',
      "];",
    ].join("\n"),
    confirm: { tool: "edit", resources: ["src/providers/presets.ts", "src/cli/models.ts"] },
  },
  zh: {
    sessions: [
      ["s_gemini", "接入 Gemini 原生协议", 2],
      ["s_presets", "主流厂商预设", 18],
      ["s_catalog", "技能与连接实时面板", 74],
      ["s_rewind", "会话检查点回滚", 210],
    ],
    pin: "s_gemini",
    history: [
      { role: "user", content: "在 provider 层接入 Gemini 原生协议，并补上主流厂商预设。" },
      {
        role: "assistant",
        content: [{ type: "text", text: "先检查 provider 边界，再决定新协议放在哪里。" }],
        reasoning: "Gemini 走 GenerateContent 而不是 chat/completions，需要独立适配器；厂商预设只需要补端点默认值。",
      },
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "read", input: { path: "src/providers/capabilities.ts" } }] },
      { role: "tool", toolCallId: "t1", output: "export type ProviderId = ...", isError: false },
      {
        role: "assistant",
        content: [{ type: "tool_use", id: "t2", name: "todo_write", input: { todos: [
          { status: "completed", content: "梳理 provider 边界" },
          { status: "completed", content: "实现 Gemini 适配器" },
          { status: "completed", content: "加入厂商预设" },
          { status: "completed", content: "跑完整测试" },
        ] } }],
      },
      { role: "tool", toolCallId: "t2", output: "todos updated", isError: false },
      {
        role: "assistant",
        content: [
          { type: "tool_use", id: "t3", name: "write", input: { path: "src/providers/gemini.ts" } },
          { type: "tool_use", id: "t4", name: "write", input: { path: "src/providers/presets.ts" } },
        ],
      },
      { role: "tool", toolCallId: "t3", output: "wrote src/providers/gemini.ts", isError: false },
      { role: "tool", toolCallId: "t4", output: "wrote src/providers/presets.ts", isError: false },
      { role: "assistant", content: [{ type: "tool_use", id: "t5", name: "bash", input: { command: "npm test" } }] },
      { role: "tool", toolCallId: "t5", output: "tests 362\npass 362\nfail 0", isError: false },
      {
        role: "assistant",
        content: [{ type: "text", text:
          "Gemini 与厂商预设已经接入。\n\n" +
          "- `provider: \"gemini\"` 走 `v1beta:streamGenerateContent`，工具调用原样回传 `thoughtSignature`\n" +
          "- `deepseek`、`qwen`、`kimi`、`zhipu`、`minimax`、`mimo`、`xai`、`opencode`、`opencode-go`、`openrouter` 自动填入端点与 key 变量\n" +
          "- `altiora models --presets` 打印完整预设表\n\n" +
          "`npm test` 通过 362 个测试，覆盖 CLI 与桌面壳。" }],
      },
    ],
    previewPath: "src/providers/presets.ts",
    previewText: [
      "const PRESETS = [",
      '  { id: "gemini", kind: "gemini", baseUrl: "https://generativelanguage.googleapis.com" },',
      '  { id: "deepseek", kind: "openai", baseUrl: "https://api.deepseek.com" },',
      '  { id: "qwen", kind: "openai", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1" },',
      '  { id: "kimi", kind: "openai", baseUrl: "https://api.moonshot.cn/v1" },',
      '  { id: "opencode", kind: "openai", baseUrl: "https://opencode.ai/zen/v1" }',
      "];",
    ].join("\n"),
    confirm: { tool: "edit", resources: ["src/providers/presets.ts", "src/cli/models.ts"] },
  },
}[lang];

const sessions = copy.sessions.map(([id, title, minutes]) => ({
  id,
  path: `${id}.jsonl`,
  cwd: workspacePath,
  model: "gemini-4-argon",
  title,
  updatedAt: Date.now() - minutes * 60_000,
  records: 12,
}));

const baseState = {
  workspace: workspacePath,
  model: "gemini-4-argon",
  contextWindow: 1048576,
  contextWindowSource: "models",
  sessionId: "s_new",
  sessionTitle: "",
  permissionMode: "default",
  workMode: "main",
  memoryFile: "C:/Users/me/.altiora/AGENTS.md",
  version: "0.3.0",
  models: [
    { name: "gemini", model: "gemini-4-argon", provider: "gemini", contextWindow: 1048576, active: true },
    { name: "deepseek", model: "deepseek-v4-pro", provider: "deepseek", contextWindow: 1048576, active: false },
  ],
};

const tree = {
  "": [
    { name: "src", type: "dir", path: "src" },
    { name: "desktop", type: "dir", path: "desktop" },
    { name: "docs", type: "dir", path: "docs" },
    { name: "README.md", type: "file", path: "README.md" },
    { name: "package.json", type: "file", path: "package.json" },
  ],
  src: [
    { name: "providers", type: "dir", path: "src/providers" },
    { name: "cli", type: "dir", path: "src/cli" },
    { name: "core", type: "dir", path: "src/core" },
  ],
  "src/providers": [
    { name: "gemini.ts", type: "file", path: "src/providers/gemini.ts" },
    { name: "presets.ts", type: "file", path: "src/providers/presets.ts" },
    { name: "capabilities.ts", type: "file", path: "src/providers/capabilities.ts" },
  ],
  "src/cli": [{ name: "models.ts", type: "file", path: "src/cli/models.ts" }],
  "src/core": [{ name: "step.ts", type: "file", path: "src/core/step.ts" }],
  desktop: [{ name: "src", type: "dir", path: "desktop/src" }],
  "desktop/src": [{ name: "agent.ts", type: "file", path: "desktop/src/agent.ts" }],
  docs: [{ name: "PLAN.md", type: "file", path: "docs/PLAN.md" }],
};

let demoHistory = false;

ipcMain.handle("app:ping", () => ({ version: "0.3.0" }));
ipcMain.handle("altiora:titlebar-theme", () => ({ ok: true }));
ipcMain.handle("altiora:state", () => ({ ok: true, state: baseState }));
ipcMain.handle("altiora:git-status", () => ({
  ok: true,
  status: { repo: true, branch: "main", detached: false, files: 3, untracked: 0, insertions: 84, deletions: 12, ahead: 0, behind: 0 },
}));
ipcMain.handle("altiora:sessions", () => sessions);
ipcMain.handle("altiora:workspace-sessions", () => ({ ok: true, sessions }));
ipcMain.handle("altiora:open-session", (_event, id) => ({
  ok: true,
  sessionId: typeof id === "string" ? id : "s_gemini",
  title: copy.sessions.find((entry) => entry[0] === id)?.[1] ?? "",
  history: demoHistory ? copy.history : [],
}));
ipcMain.handle("altiora:new-session", () => ({ ok: true, sessionId: "s_new", title: "", history: [] }));
ipcMain.handle("altiora:list-dir", (_event, path) => {
  const entries = tree[path ?? ""] ?? [];
  return { ok: true, entries };
});
ipcMain.handle("altiora:read-file", () => ({ ok: true, content: copy.previewText }));
ipcMain.handle("altiora:confirm-response", () => ({ ok: true }));
ipcMain.handle("altiora:schedules", () => []);
ipcMain.handle("altiora:catalog", () => ({ ok: true, skills: [], connections: [] }));
ipcMain.handle("altiora:set-mode", () => ({ ok: true }));
ipcMain.handle("altiora:set-work-mode", () => ({ ok: true }));
ipcMain.handle("altiora:set-model", () => ({ ok: true, state: baseState }));
ipcMain.handle("altiora:workspace-info", () => ({ ok: true, count: sessions.length }));
ipcMain.handle("altiora:memory-export", () => ({ ok: true, canceled: true }));
ipcMain.handle("altiora:memory-import", () => ({ ok: true, canceled: true }));
ipcMain.handle("altiora:open-folder-at", () => ({ ok: true }));
ipcMain.handle("altiora:terminal-start", () => ({ ok: true }));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function shoot(window, name) {
  const image = await window.webContents.capturePage();
  const path = join(outDir, name);
  await writeFile(path, image.toPNG());
  console.log(`readme-shots: ${path}`);
}

app.whenReady().then(async () => {
  await mkdir(outDir, { recursive: true });
  const window = new BrowserWindow({
    width: 1320,
    height: 900,
    show: false,
    webPreferences: {
      preload: join(root, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      offscreen: true,
    },
  });
  await window.loadFile(join(root, "renderer", "index.html"));
  await window.webContents.executeJavaScript(`(() => {
    localStorage.clear();
    localStorage.setItem("altiora.lang", ${JSON.stringify(lang)});
    localStorage.setItem("altiora.theme", "light");
    localStorage.setItem("altiora.font", "serif");
    localStorage.setItem("altiora.workspaces", JSON.stringify([{ path: ${JSON.stringify(workspacePath)}, name: "altiora", lastOpenedAt: Date.now() }]));
    localStorage.setItem("altiora.pins", JSON.stringify([${JSON.stringify(copy.pin)}]));
    return true;
  })()`);
  await window.webContents.reload();
  await sleep(900);

  await shoot(window, "home.png");

  demoHistory = true;
  const title = copy.sessions[0][1];
  const clicked = await window.webContents.executeJavaScript(`(() => {
    const row = [...document.querySelectorAll("#workspaces .session-item")].find(
      (item) => item.querySelector(".session-title-text")?.textContent === ${JSON.stringify(title)},
    );
    if (row === undefined) return false;
    row.click();
    return true;
  })()`);
  if (clicked !== true) throw new Error("session row not found");
  await sleep(500);
  await window.webContents.executeJavaScript(
    `document.dispatchEvent(new KeyboardEvent("keydown", { key: "S", ctrlKey: true, shiftKey: true, bubbles: true })); true`,
  );
  await sleep(500);
  await shoot(window, "app.png");

  window.webContents.send("altiora:confirm-request", {
    id: "confirm-shot",
    tool: copy.confirm.tool,
    resources: copy.confirm.resources,
    reason: "no matching rule",
  });
  await sleep(350);
  await shoot(window, "approval.png");
  await window.webContents.executeJavaScript(`document.getElementById("deny").click(); true`);
  await sleep(200);

  await window.webContents.reload();
  await sleep(800);
  await window.webContents.executeJavaScript(`(() => {
    const row = [...document.querySelectorAll("#workspaces .session-item")].find(
      (item) => item.querySelector(".session-title-text")?.textContent === ${JSON.stringify(title)},
    );
    if (row !== undefined) row.click();
    return true;
  })()`);
  await sleep(500);

  await window.webContents.executeJavaScript(
    `document.dispatchEvent(new KeyboardEvent("keydown", { key: "e", ctrlKey: true, altKey: true, bubbles: true })); true`,
  );
  await sleep(700);
  await window.webContents.executeJavaScript(`(() => {
    const input = document.getElementById("qo-input");
    if (input !== null) {
      input.value = "presets";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const row = [...document.querySelectorAll("#quick-open .qo-row")].find((item) => item.textContent.includes("presets.ts"));
    if (row !== undefined) row.click();
    return row !== undefined;
  })()`);
  await sleep(400);
  await shoot(window, "preview.png");

  console.log(`readme-shots: ${lang} done`);
  window.destroy();
  app.exit(0);
});