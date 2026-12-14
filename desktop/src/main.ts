import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AgentService } from "./agent.js";
import { readGitStatus } from "./git.js";
import { registerAgentHandlers } from "./ipc/agent.js";
import { registerScheduleHandlers } from "./ipc/schedules.js";
import { registerSessionHandlers } from "./ipc/sessions.js";
import { registerTerminalHandlers } from "./ipc/terminal.js";
import { registerWorkspaceHandlers } from "./ipc/workspace.js";
import { createIpcRegistry } from "./ipc/registry.js";
import type { ModelSetupPayload } from "./ipc-payloads.js";
import { readJsonObject, runtimeEnv, saveCredential, storedCredentials } from "./credentials.js";
import { buildModelConfig } from "./model-config.js";
import { TerminalHost } from "./terminal.js";
import { resolveAppPaths } from "../core-dist/config/paths.js";
import { defaultApiKeyEnvFor, PROVIDER_PRESETS } from "../core-dist/config/presets.js";
import { Scheduler } from "../core-dist/schedule/scheduler.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

let scheduler: Scheduler | undefined;
let window: BrowserWindow | undefined;
let service: AgentService | undefined;
let startupError: string | undefined;
const terminal = new TerminalHost();

function send(channel: string, payload: unknown): void {
  if (window !== undefined && !window.isDestroyed()) window.webContents.send(channel, payload);
}

function backupConfig(file: string): void {
  if (!existsSync(file)) return;
  const directory = join(resolveAppPaths(process.env).configDir, "backups");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, `config.json.${Date.now()}.json`), readFileSync(file));
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1320,
    height: 820,
    minWidth: 900,
    minHeight: 560,
    title: "Altiora",
    icon: join(root, "build", "icon.ico"),
    backgroundColor: "#ffffff",
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#ffffff", symbolColor: "#1a1c1e", height: 40 },
    show: false,
    webPreferences: {
      preload: join(root, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.once("ready-to-show", () => window?.show());
  window.on("enter-full-screen", () => send("altiora:fullscreen", true));
  window.on("leave-full-screen", () => send("altiora:fullscreen", false));
  window.on("closed", () => {
    window = undefined;
  });
  void window.loadFile(join(root, "renderer", "index.html"));
}

async function switchWorkspace(
  cwd: string,
): Promise<{ ok: true; state: ReturnType<AgentService["state"]> } | { ok: false; message: string }> {
  const workMode = service?.state().workMode ?? "main";
  try {
    service?.abort();
    service?.dispose();
    service = await AgentService.create({
      cwd,
      env: await runtimeEnv(),
      version: app.getVersion(),
      send,
      workMode,
    });
    const state = service.state();
    send("altiora:ready", state);
    return { ok: true, state };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

async function configureModel(input: ModelSetupPayload): Promise<unknown> {
  if (service === undefined) return { ok: false, message: startupError ?? "starting" };
  const paths = resolveAppPaths(process.env);
  const existing = readJsonObject(paths.configFile);
  const keyEnv =
    defaultApiKeyEnvFor(input.provider) ??
    (typeof existing["apiKeyEnv"] === "string" ? existing["apiKeyEnv"] : "ALTIORA_API_KEY");
  const stored = await storedCredentials();
  const key = input.apiKey ?? "";
  const built = buildModelConfig(existing, {
    provider: input.provider,
    model: input.model,
    apiKey: key,
    hasStoredKey: stored[keyEnv] !== undefined,
    ...(input.baseUrl === undefined ? {} : { baseUrl: input.baseUrl }),
  });
  if (!built.ok) return built;
  if (key.trim() !== "") {
    const saved = await saveCredential(built.apiKeyEnv, key.trim());
    if (!saved.ok) return saved;
  }
  backupConfig(paths.configFile);
  mkdirSync(dirname(paths.configFile), { recursive: true });
  writeFileSync(paths.configFile, `${JSON.stringify(built.config, null, 2)}\n`, "utf8");
  const reloaded = await service.reloadModel(await runtimeEnv());
  if (!reloaded.ok) return reloaded;
  return { ok: true, state: reloaded.state };
}

async function chooseDirectory(title: string): Promise<string | undefined> {
  const options: Electron.OpenDialogOptions = { title, properties: ["openDirectory"] };
  const result =
    window === undefined ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(window, options);
  if (result.canceled) return undefined;
  return result.filePaths[0];
}

async function chooseSavePath(defaultName: string): Promise<string | undefined> {
  const options: Electron.SaveDialogOptions = {
    defaultPath: defaultName,
    filters: [{ name: "Markdown", extensions: ["md", "txt"] }],
  };
  const result =
    window === undefined ? await dialog.showSaveDialog(options) : await dialog.showSaveDialog(window, options);
  if (result.canceled || result.filePath === undefined) return undefined;
  return result.filePath;
}

async function chooseOpenFile(): Promise<string | undefined> {
  const options: Electron.OpenDialogOptions = {
    properties: ["openFile"],
    filters: [{ name: "Markdown", extensions: ["md", "txt"] }],
  };
  const result =
    window === undefined ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(window, options);
  if (result.canceled) return undefined;
  return result.filePaths[0];
}

function registerIpcHandlers(): void {
  const registry = createIpcRegistry((channel, listener) => {
    ipcMain.handle(channel, (_event, payload: unknown) => listener(payload));
  });
  const serviceSource = {
    service: () => service,
    startupError: () => startupError,
  };
  registerSessionHandlers(registry, serviceSource);
  registerWorkspaceHandlers(registry, {
    ...serviceSource,
    isRunning: () => service?.isRunning() === true,
    paths: () => resolveAppPaths(process.env),
    switchWorkspace,
    pickDirectory: chooseDirectory,
    openPath: (target) => shell.openPath(target),
  });
  registerAgentHandlers(registry, {
    ...serviceSource,
    gitStatus: readGitStatus,
    applyTitlebarTheme: (theme) => {
      if (window === undefined) return { ok: false, message: "no window" };
      const dark = theme === "dark";
      window.setTitleBarOverlay({
        color: dark ? "#2a2d31" : "#ffffff",
        symbolColor: dark ? "#edeef0" : "#1a1c1e",
        height: 40,
      });
      return { ok: true };
    },
    presets: () =>
      PROVIDER_PRESETS.map((preset) => ({
        id: preset.id,
        kind: preset.kind,
        displayName: preset.displayName,
        baseUrl: preset.baseUrl,
        apiKeyEnv: preset.apiKeyEnv,
        models: [...preset.models],
        requiresApiKey: preset.requiresApiKey !== false,
      })),
    configureModel,
    pickSavePath: chooseSavePath,
    pickOpenPath: chooseOpenFile,
    paths: () => resolveAppPaths(process.env),
  });
  registerScheduleHandlers(registry, {
    dataDir: () => resolveAppPaths(process.env).dataDir,
    workspace: () => service?.state().workspace,
    scheduler: () => scheduler,
  });
  registerTerminalHandlers(registry, {
    workspaceRoot: () => service?.state().workspace,
    start: (cwd, events) => terminal.start(cwd, events),
    write: (line) => terminal.write(line),
    stop: () => terminal.stop(),
    emit: send,
  });
}

void app.whenReady().then(async () => {
  if (process.platform !== "darwin") Menu.setApplicationMenu(null);
  registerIpcHandlers();
  createWindow();

  scheduler = new Scheduler({ env: await runtimeEnv(), version: app.getVersion() });
  scheduler.start();

  try {
    service = await AgentService.create({
      cwd: process.env.ALTIORA_WORKSPACE ?? process.cwd(),
      env: await runtimeEnv(),
      version: app.getVersion(),
      send,
    });
    send("altiora:ready", service.state());
  } catch (error) {
    startupError = error instanceof Error ? error.message : String(error);
    send("altiora:ready", { error: startupError });
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  scheduler?.stop();
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => {
  terminal.stop();
  service?.dispose();
});
