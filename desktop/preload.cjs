const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld("altiora", {
  ping: () => ipcRenderer.invoke("app:ping"),
  setTitlebarTheme: (theme) => ipcRenderer.invoke("altiora:titlebar-theme", theme),
  state: () => ipcRenderer.invoke("altiora:state"),
  catalog: () => ipcRenderer.invoke("altiora:catalog"),
  gitStatus: () => ipcRenderer.invoke("altiora:git-status"),
  run: (prompt) => ipcRenderer.invoke("altiora:run", prompt),
  abort: () => ipcRenderer.invoke("altiora:abort"),
  sessions: () => ipcRenderer.invoke("altiora:sessions"),
  openSession: (id) => ipcRenderer.invoke("altiora:open-session", id),
  newSession: () => ipcRenderer.invoke("altiora:new-session"),
  pickWorkspace: () => ipcRenderer.invoke("altiora:pick-workspace"),
  pickFolder: () => ipcRenderer.invoke("altiora:pick-folder"),
  openWorkspace: (path) => ipcRenderer.invoke("altiora:open-workspace", path),
  workspaceInfo: (path) => ipcRenderer.invoke("altiora:workspace-info", path),
  workspaceSessions: (path) => ipcRenderer.invoke("altiora:workspace-sessions", path),
  renameSession: (id, title) => ipcRenderer.invoke("altiora:session-rename", { id, title }),
  deleteSession: (id) => ipcRenderer.invoke("altiora:session-delete", id),
  setMode: (mode) => ipcRenderer.invoke("altiora:set-mode", mode),
  setWorkMode: (mode) => ipcRenderer.invoke("altiora:set-work-mode", mode),
  setModel: (target) => ipcRenderer.invoke("altiora:set-model", target),
  openFolder: (path) => ipcRenderer.invoke("altiora:open-folder", path),
  openFolderAt: (path) => ipcRenderer.invoke("altiora:open-folder-at", path),
  schedules: () => ipcRenderer.invoke("altiora:schedules"),
  addSchedule: (payload) => ipcRenderer.invoke("altiora:schedule-add", payload),
  removeSchedule: (id) => ipcRenderer.invoke("altiora:schedule-remove", id),
  toggleSchedule: (id, enabled) => ipcRenderer.invoke("altiora:schedule-toggle", { id, enabled }),
  runSchedule: (id) => ipcRenderer.invoke("altiora:schedule-run", id),
  listDir: (path) => ipcRenderer.invoke("altiora:list-dir", path),
  readFile: (path) => ipcRenderer.invoke("altiora:read-file", path),
  respond: (id, approved) => ipcRenderer.invoke("altiora:confirm-response", { id, approved }),
  memoryExport: () => ipcRenderer.invoke("altiora:memory-export"),
  memoryImport: () => ipcRenderer.invoke("altiora:memory-import"),
  terminalStart: (cwd) => ipcRenderer.invoke("altiora:terminal-start", cwd),
  terminalInput: (line) => ipcRenderer.invoke("altiora:terminal-input", line),
  terminalStop: () => ipcRenderer.invoke("altiora:terminal-stop"),
  onTerminalData: (callback) => subscribe("altiora:terminal-data", callback),
  onTerminalExit: (callback) => subscribe("altiora:terminal-exit", callback),
  onReady: (callback) => subscribe("altiora:ready", callback),
  onEvent: (callback) => subscribe("altiora:event", callback),
  onFinish: (callback) => subscribe("altiora:run-finished", callback),
  onError: (callback) => subscribe("altiora:run-error", callback),
  onConfirm: (callback) => subscribe("altiora:confirm-request", callback),
  onFullscreen: (callback) => subscribe("altiora:fullscreen", callback),
});
