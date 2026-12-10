import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import { readFile, readdir, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AgentService } from "./agent.js";
import { readGitStatus } from "./git.js";
import { isWorkMode } from "../core-dist/core/modes.js";
import {
  modelTargetPayload,
  renamePayload,
  sessionIdPayload,
  workspacePathPayload,
} from "./ipc-payloads.js";
import { exportMemory, importMemory } from "./memory-store.js";
import { TerminalHost } from "./terminal.js";
import { resolveAppPaths, sessionDirFor } from "../core-dist/config/paths.js";
import { nextRun } from "../core-dist/schedule/cron.js";
import { Scheduler, recomputeNext } from "../core-dist/schedule/scheduler.js";
import { loadSchedules, newScheduleId, saveSchedules, type ScheduleEntry } from "../core-dist/schedule/store.js";
import { deleteSession, listSessions, renameSession } from "../core-dist/session/store.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

let scheduler: Scheduler | undefined;

function scheduleDir(): string {
  return resolveAppPaths(process.env).dataDir;
}

let window: BrowserWindow | undefined;
let service: AgentService | undefined;
let startupError: string | undefined;
const terminal = new TerminalHost();

function send(channel: string, payload: unknown): void {
  if (window !== undefined && !window.isDestroyed()) window.webContents.send(channel, payload);
}

function workspacePath(target: string): { absolute: string } | undefined {
  const root = service?.state().workspace;
  if (root === undefined) return undefined;
  const absolute = resolve(root, target);
  const rel = relative(root, absolute);
  if (rel.startsWith("..") || isAbsolute(rel)) return undefined;
  return { absolute };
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

ipcMain.handle("app:ping", () => ({ version: app.getVersion() }));

ipcMain.handle("altiora:git-status", async () => {
  const workspace = service?.state().workspace;
  if (workspace === undefined) return { ok: false, message: "no workspace" };
  return { ok: true, status: await readGitStatus(workspace) };
});

ipcMain.handle("altiora:titlebar-theme", (_event, theme: unknown) => {
  if (window === undefined) return { ok: false, message: "no window" };
  const dark = theme === "dark";
  window.setTitleBarOverlay({
    color: dark ? "#2a2d31" : "#ffffff",
    symbolColor: dark ? "#edeef0" : "#1a1c1e",
    height: 40,
  });
  return { ok: true };
});

ipcMain.handle("altiora:state", () =>
  service === undefined
    ? { ok: false, message: startupError ?? "starting" }
    : { ok: true, state: service.state() },
);

ipcMain.handle("altiora:catalog", () =>
  service === undefined
    ? { ok: false, message: startupError ?? "starting" }
    : { ok: true, ...service.catalog() },
);

ipcMain.handle("altiora:run", (_event, prompt: unknown) => {
  if (service === undefined) return { ok: false, message: startupError ?? "starting" };
  if (typeof prompt !== "string" || prompt.trim() === "") {
    return { ok: false, message: "prompt must be a non-empty string" };
  }
  return service.run(prompt.trim());
});

ipcMain.handle("altiora:abort", () => {
  service?.abort();
  return { ok: true };
});

ipcMain.handle("altiora:sessions", () => service?.sessions() ?? []);

ipcMain.handle("altiora:open-session", (_event, id: unknown) => {
  if (service === undefined) return { ok: false, message: startupError ?? "starting" };
  if (typeof id !== "string" || id === "") return { ok: false, message: "invalid session id" };
  return service.openSession(id);
});

ipcMain.handle("altiora:new-session", () =>
  service === undefined ? { ok: false, message: startupError ?? "starting" } : service.newSession(),
);

async function switchWorkspace(
  cwd: string,
): Promise<{ ok: true; state: ReturnType<AgentService["state"]> } | { ok: false; message: string }> {
  const workMode = service?.state().workMode ?? "main";
  try {
    service?.abort();
    service?.dispose();
    service = await AgentService.create({
      cwd,
      env: process.env,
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

ipcMain.handle("altiora:pick-workspace", async () => {  if (service?.isRunning() === true) return { ok: false, message: "stop the current turn first" };
  const options: Electron.OpenDialogOptions = {
    title: "Choose a workspace",
    properties: ["openDirectory"],
  };
  const result =
    window === undefined ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(window, options);
  if (result.canceled) return { canceled: true };
  const cwd = result.filePaths[0];
  if (cwd === undefined) return { canceled: true };
  return switchWorkspace(cwd);
});

ipcMain.handle("altiora:pick-folder", async () => {
  const options: Electron.OpenDialogOptions = {
    title: "Choose a folder",
    properties: ["openDirectory"],
  };
  const result =
    window === undefined ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(window, options);
  if (result.canceled) return { canceled: true };
  const path = result.filePaths[0];
  if (path === undefined) return { canceled: true };
  return { ok: true, path };
});

ipcMain.handle("altiora:open-workspace", async (_event, path: unknown) => {
  if (service?.isRunning() === true) return { ok: false, message: "stop the current turn first" };
  const payload = workspacePathPayload(path);
  if (!payload.ok) return payload;
  const cwd = resolve(payload.value);
  try {
    if (!(await stat(cwd)).isDirectory()) return { ok: false, message: "not a directory" };
  } catch {
    return { ok: false, message: `workspace not found: ${cwd}` };
  }
  return switchWorkspace(cwd);
});

ipcMain.handle("altiora:workspace-info", (_event, path: unknown) => {
  const payload = workspacePathPayload(path);
  if (!payload.ok) return payload;
  try {
    const count = listSessions(sessionDirFor(resolve(payload.value), resolveAppPaths(process.env))).length;
    return { ok: true, count };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("altiora:workspace-sessions", (_event, path: unknown) => {
  const payload = workspacePathPayload(path);
  if (!payload.ok) return payload;
  try {
    const sessions = listSessions(sessionDirFor(resolve(payload.value), resolveAppPaths(process.env)));
    return { ok: true, sessions };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("altiora:session-rename", (_event, input: unknown) => {
  if (service === undefined) return { ok: false, message: startupError ?? "starting" };
  const payload = renamePayload(input);
  if (!payload.ok) return payload;
  try {
    renameSession(service.sessionDirectory(), payload.value.id, payload.value.title);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("altiora:session-delete", (_event, id: unknown) => {
  if (service === undefined) return { ok: false, message: startupError ?? "starting" };
  if (service.isRunning()) return { ok: false, message: "stop the current turn first" };
  const payload = sessionIdPayload(id);
  if (!payload.ok) return payload;
  if (payload.value === service.state().sessionId) return { ok: false, message: "cannot delete the open session" };
  try {
    deleteSession(service.sessionDirectory(), payload.value);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("altiora:list-dir", async (_event, target: unknown) => {
  if (service === undefined) return { ok: false, message: startupError ?? "starting" };
  const relativePath = typeof target === "string" ? target : "";
  const resolved = workspacePath(relativePath);
  if (resolved === undefined) return { ok: false, message: "path escapes the workspace" };
  try {
    const dirents = await readdir(resolved.absolute, { withFileTypes: true });
    const entries = dirents
      .map((entry) => ({
        name: entry.name,
        path: relativePath === "" ? entry.name : `${relativePath}/${entry.name}`,
        type: entry.isDirectory() ? "dir" : "file",
      }))
      .sort((left, right) =>
        left.type === right.type
          ? left.name.localeCompare(right.name)
          : left.type === "dir"
            ? -1
            : 1,
      )
      .slice(0, 500);
    return { ok: true, entries };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("altiora:read-file", async (_event, target: unknown) => {
  if (service === undefined) return { ok: false, message: startupError ?? "starting" };
  if (typeof target !== "string" || target === "") return { ok: false, message: "invalid file path" };
  const resolved = workspacePath(target);
  if (resolved === undefined) return { ok: false, message: "path escapes the workspace" };
  try {
    const info = await stat(resolved.absolute);
    if (!info.isFile()) return { ok: false, message: "not a file" };
    if (info.size > 512 * 1024) {
      return { ok: false, message: `file is too large to preview (${info.size} bytes)` };
    }
    const buffer = await readFile(resolved.absolute);
    if (buffer.includes(0)) return { ok: false, message: "binary file" };
    return { ok: true, content: buffer.toString("utf8"), path: target };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle("altiora:set-mode", (_event, mode: unknown) => {
  if (service === undefined) return { ok: false, message: startupError ?? "starting" };
  if (mode !== "default" && mode !== "plan" && mode !== "unattended") {
    return { ok: false, message: "invalid permission mode" };
  }
  service.setMode(mode);
  return { ok: true, mode };
});

ipcMain.handle("altiora:set-work-mode", (_event, mode: unknown) => {
  if (service === undefined) return { ok: false, message: startupError ?? "starting" };
  if (!isWorkMode(mode)) return { ok: false, message: `invalid work mode: ${String(mode)}` };
  service.setWorkMode(mode);
  return { ok: true, mode };
});

ipcMain.handle("altiora:set-model", async (_event, target: unknown) => {
  if (service === undefined) return { ok: false, message: startupError ?? "starting" };
  const payload = modelTargetPayload(target);
  if (!payload.ok) return payload;
  return service.switchModel(payload.value);
});

ipcMain.handle("altiora:open-folder", async (_event, target: unknown) => {
  if (service === undefined) return { ok: false, message: startupError ?? "starting" };
  const resolved = workspacePath(typeof target === "string" ? target : "");
  if (resolved === undefined) return { ok: false, message: "path escapes the workspace" };
  const error = await shell.openPath(resolved.absolute);
  return error === "" ? { ok: true } : { ok: false, message: error };
});

ipcMain.handle("altiora:open-folder-at", async (_event, target: unknown) => {
  const payload = workspacePathPayload(target);
  if (!payload.ok) return payload;
  const absolute = resolve(payload.value);
  try {
    if (!(await stat(absolute)).isDirectory()) return { ok: false, message: "not a directory" };
  } catch {
    return { ok: false, message: `workspace not found: ${absolute}` };
  }
  const error = await shell.openPath(absolute);
  return error === "" ? { ok: true } : { ok: false, message: error };
});

ipcMain.handle("altiora:schedules", () => loadSchedules(scheduleDir()));

ipcMain.handle("altiora:schedule-add", (_event, payload: unknown) => {
  if (typeof payload !== "object" || payload === null) return { ok: false, message: "invalid payload" };
  const record = payload as Record<string, unknown>;
  const name = typeof record["name"] === "string" ? record["name"].trim() : "";
  const cron = typeof record["cron"] === "string" ? record["cron"].trim() : "";
  const prompt = typeof record["prompt"] === "string" ? record["prompt"].trim() : "";
  const allow = Array.isArray(record["allow"]) ? record["allow"].filter((v): v is string => typeof v === "string") : [];
  if (name === "" || cron === "" || prompt === "") return { ok: false, message: "name, cron and prompt are required" };
  try {
    nextRun(cron, new Date());
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  const entry = recomputeNext(
    {
      id: newScheduleId(),
      name,
      cron,
      prompt,
      cwd: service?.state().workspace ?? process.cwd(),
      enabled: true,
      allow,
      createdAt: Date.now(),
    },
    Date.now(),
  );
  saveSchedules(scheduleDir(), [...loadSchedules(scheduleDir()), entry]);
  return { ok: true, entry };
});

ipcMain.handle("altiora:schedule-remove", (_event, id: unknown) => {
  if (typeof id !== "string") return { ok: false, message: "invalid id" };
  const entries = loadSchedules(scheduleDir());
  const next = entries.filter((entry) => entry.id !== id);
  if (next.length === entries.length) return { ok: false, message: `schedule not found: ${id}` };
  saveSchedules(scheduleDir(), next);
  return { ok: true };
});

ipcMain.handle("altiora:schedule-toggle", (_event, payload: unknown) => {
  if (typeof payload !== "object" || payload === null) return { ok: false, message: "invalid payload" };
  const record = payload as Record<string, unknown>;
  const id = record["id"];
  const enabled = record["enabled"];
  if (typeof id !== "string" || typeof enabled !== "boolean") return { ok: false, message: "invalid payload" };
  const entries = loadSchedules(scheduleDir());
  const target = entries.find((entry) => entry.id === id);
  if (target === undefined) return { ok: false, message: `schedule not found: ${id}` };
  saveSchedules(
    scheduleDir(),
    entries.map((entry) => (entry.id === id ? recomputeNext({ ...entry, enabled }, Date.now()) : entry)),
  );
  return { ok: true };
});

ipcMain.handle("altiora:schedule-run", async (_event, id: unknown) => {
  if (typeof id !== "string") return { ok: false, message: "invalid id" };
  if (scheduler === undefined) return { ok: false, message: "scheduler not ready" };
  return scheduler.runNow(id);
});

ipcMain.handle("altiora:memory-export", async () => {
  const source = resolveAppPaths(process.env).memoryFile;
  const options: Electron.SaveDialogOptions = {
    defaultPath: "altiora-AGENTS.md",
    filters: [{ name: "Markdown", extensions: ["md", "txt"] }],
  };
  const result =
    window === undefined ? await dialog.showSaveDialog(options) : await dialog.showSaveDialog(window, options);
  if (result.canceled || result.filePath === undefined) return { canceled: true };
  const outcome = exportMemory(source, result.filePath);
  return outcome.ok ? { ok: true, path: result.filePath, bytes: outcome.bytes } : outcome;
});

ipcMain.handle("altiora:memory-import", async () => {
  const options: Electron.OpenDialogOptions = {
    properties: ["openFile"],
    filters: [{ name: "Markdown", extensions: ["md", "txt"] }],
  };
  const result =
    window === undefined ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(window, options);
  if (result.canceled) return { canceled: true };
  const source = result.filePaths[0];
  if (source === undefined) return { canceled: true };
  const paths = resolveAppPaths(process.env);
  const outcome = importMemory(source, paths.memoryFile, join(paths.configDir, "backups"));
  return outcome.ok ? { ok: true, path: paths.memoryFile, backupPath: outcome.backupPath, bytes: outcome.bytes } : outcome;
});

ipcMain.handle("altiora:terminal-start", (_event, target: unknown) => {
  const cwd = typeof target === "string" && target !== "" ? target : process.cwd();
  return terminal.start(cwd, {
    data: (chunk) => send("altiora:terminal-data", chunk),
    exit: (code) => send("altiora:terminal-exit", code),
  });
});

ipcMain.handle("altiora:terminal-input", (_event, line: unknown) => {
  if (typeof line !== "string") return { ok: false };
  return { ok: terminal.write(line) };
});

ipcMain.handle("altiora:terminal-stop", () => {
  terminal.stop();
  return { ok: true };
});

ipcMain.handle("altiora:confirm-response", (_event, payload: unknown) => {
  if (typeof payload !== "object" || payload === null) return { ok: false };
  const record = payload as Record<string, unknown>;
  const id = record["id"];
  const approved = record["approved"];
  if (typeof id !== "string" || typeof approved !== "boolean") return { ok: false };
  return { ok: service?.resolveConfirm(id, approved) ?? false };
});

void app.whenReady().then(async () => {
  if (process.platform !== "darwin") Menu.setApplicationMenu(null);
  createWindow();

  scheduler = new Scheduler({ env: process.env, version: app.getVersion() });
  scheduler.start();

  try {
    service = await AgentService.create({
      cwd: process.env.ALTIORA_WORKSPACE ?? process.cwd(),
      env: process.env,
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
