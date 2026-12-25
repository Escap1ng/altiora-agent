import { app, BrowserWindow, ipcMain } from "electron";
import { writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");

const errors = [];

const baseState = {
  workspace: process.cwd(),
  model: "smoke-model",
  provider: "openai",
  baseUrl: "https://api.example/v1",
  contextWindow: 128000,
  contextWindowSource: "fallback",
  sessionId: "s_smoke",
  permissionMode: "default",
  workMode: "main",
  memoryFile: "C:/smoke/AGENTS.md",
  version: "0.0.0",
  models: [
    { name: "main", model: "smoke-model", provider: "openai", contextWindow: 128000, active: true },
    { name: "small", model: "small-model", provider: "anthropic", contextWindow: "auto", active: false },
  ],
};

const modelCalls = [];
ipcMain.handle("altiora:set-model", (_event, target) => {
  modelCalls.push(target);
  const choice = baseState.models.find((entry) => entry.name === target);
  if (choice === undefined) return { ok: false, message: "unknown model profile" };
  baseState.model = choice.model;
  baseState.models = baseState.models.map((entry) => ({ ...entry, active: entry.name === target }));
  return { ok: true, state: baseState };
});

const presetCatalog = [
  { id: "openai", kind: "openai", displayName: "OpenAI", baseUrl: "https://api.openai.com/v1", apiKeyEnv: "ALTIORA_API_KEY", models: ["smoke-a", "smoke-b", "smoke-c"], requiresApiKey: true },
  { id: "deepseek", kind: "openai", displayName: "DeepSeek", baseUrl: "https://api.deepseek.com", apiKeyEnv: "DEEPSEEK_API_KEY", models: ["deepseek-v4-pro", "deepseek-flash", "deepseek-v4"], requiresApiKey: true },
  { id: "gemini", kind: "gemini", displayName: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com", apiKeyEnv: "GEMINI_API_KEY", models: ["gemini-4-argon", "gemini-3.8-flash"], requiresApiKey: true },
];
const configureCalls = [];
ipcMain.handle("altiora:model-presets", () => ({ ok: true, presets: presetCatalog }));
ipcMain.handle("altiora:configure-model", (_event, payload) => {
  configureCalls.push(payload);
  baseState.provider = payload.provider;
  baseState.model = payload.model;
  return { ok: true, state: baseState };
});

ipcMain.handle("app:ping", () => ({ version: "0.0.0" }));
ipcMain.handle("altiora:titlebar-theme", () => ({ ok: true }));
ipcMain.handle("altiora:state", () => ({ ok: true, state: baseState }));
const catalogCalls = [];
ipcMain.handle("altiora:catalog", () => {
  catalogCalls.push(true);
  return {
    ok: true,
    skills: [
      { name: "demo-skill", description: "demo description", source: "user", path: "C:/smoke/skills/demo-skill.md", truncated: false },
    ],
    connections: [
      { name: "smoke-mcp", enabled: true, command: "node mcp.js", toolCount: 3 },
      { name: "broken-mcp", enabled: false, command: "node broken.js", toolCount: 0, error: "spawn failed" },
    ],
  };
});
ipcMain.handle("altiora:git-status", () => ({
  ok: true,
  status: { repo: true, branch: "main", detached: false, files: 5, untracked: 1, insertions: 12, deletions: 3, ahead: 1, behind: 0 },
}));
ipcMain.handle("altiora:sessions", () => [
  { id: "s_a", path: "s_a.jsonl", cwd: process.cwd(), model: "m", title: "alpha task", updatedAt: Date.now() - 1000, records: 3 },
  { id: "s_b", path: "s_b.jsonl", cwd: process.cwd(), model: "m", title: "beta task", updatedAt: Date.now() - 2000, records: 2 },
]);
ipcMain.handle("altiora:schedules", () => []);
const scheduleAddCalls = [];
ipcMain.handle("altiora:schedule-add", (_event, payload) => {
  scheduleAddCalls.push(payload);
  return { ok: true, entry: { id: "s_new", enabled: true, ...payload } };
});
const demoEntries = [
  { name: "src", type: "dir", path: "src" },
  { name: "renderer", type: "dir", path: "renderer" },
  { name: "docs", type: "dir", path: "docs" },
  { name: "package.json", type: "file", path: "package.json" },
  { name: "README.md", type: "file", path: "README.md" },
];
ipcMain.handle("altiora:list-dir", (_event, path) => {
  const rich = process.env.ALTIORA_UI_SHOT_CHAT !== undefined && path === "";
  return { ok: true, entries: rich ? demoEntries : [] };
});
const DEMO_HISTORY = [
  { role: "user", content: "检查这个仓库的测试并给出改进建议。" },
  {
    role: "assistant",
    reasoning: "先看测试目录的结构，再挑一两个文件确认覆盖情况。",
    content: [
      { type: "text", text: "我先看一下测试目录的结构。" },
      { type: "tool_use", id: "t1", name: "list_dir", input: { path: "test" } },
      {
        type: "tool_use",
        id: "t2",
        name: "todo_write",
        input: {
          todos: [
            { status: "completed", content: "检查测试目录结构" },
            { status: "in_progress", content: "补齐工具超时用例" },
            { status: "pending", content: "补充拒绝分支用例" },
          ],
        },
      },
    ],
  },
  { role: "tool", toolCallId: "t1", output: "unit/\ne2e/\nhelpers/", isError: false },
  { role: "tool", toolCallId: "t2", output: "todos updated", isError: false },
  {
    role: "assistant",
    content: [
      {
        type: "text",
        text: "## 结论\n\n测试覆盖了两条主线：\n\n- `test/unit` 覆盖会话存储与压缩\n- `test/e2e` 覆盖一次完整运行\n\n建议先补齐 **工具超时** 与 **拒绝分支** 的用例。",
      },
      { type: "tool_use", id: "t3", name: "write", input: { path: "final-home.png" } },
      { type: "tool_use", id: "t4", name: "write", input: { path: "final-chat.png" } },
    ],
  },
  { role: "tool", toolCallId: "t3", output: "wrote final-home.png", isError: false },
  { role: "tool", toolCallId: "t4", output: "wrote final-chat.png", isError: false },
];
let demoChat = false;
ipcMain.handle("altiora:open-session", (_event, id) => {
  if (demoChat) return { ok: true, sessionId: id, history: DEMO_HISTORY };
  return { ok: false, message: "not available in smoke" };
});
let newSessionCalls = 0;
ipcMain.handle("altiora:new-session", () => {
  newSessionCalls += 1;
  return { ok: true, sessionId: "s_smoke2", history: [] };
});
const openWorkspaceCalls = [];
ipcMain.handle("altiora:open-workspace", (_event, path) => {
  openWorkspaceCalls.push(path);
  return { ok: true, state: { ...baseState, workspace: path, sessionId: "s_ws" } };
});
ipcMain.handle("altiora:workspace-info", () => ({ ok: true, count: 2 }));
ipcMain.handle("altiora:pick-folder", () => ({ ok: true, path: "D:/demo/c" }));
ipcMain.handle("altiora:workspace-sessions", () => ({
  ok: true,
  sessions: [
    { id: "s_a", path: "s_a.jsonl", cwd: process.cwd(), model: "m", title: "alpha task", updatedAt: Date.now() - 1000, records: 3 },
    { id: "s_b", path: "s_b.jsonl", cwd: process.cwd(), model: "m", title: "beta task", updatedAt: Date.now() - 2000, records: 2 },
  ],
}));
const renameCalls = [];
ipcMain.handle("altiora:session-rename", (_event, payload) => {
  renameCalls.push(payload);
  return { ok: true };
});
const deleteCalls = [];
ipcMain.handle("altiora:session-delete", (_event, id) => {
  deleteCalls.push(id);
  return { ok: true };
});
const openFolderAtCalls = [];
ipcMain.handle("altiora:open-folder-at", (_event, path) => {
  openFolderAtCalls.push(path);
  return { ok: true };
});
const workModeCalls = [];
const setModeCalls = [];
ipcMain.handle("altiora:set-mode", (_event, mode) => {
  setModeCalls.push(mode);
  baseState.permissionMode = mode;
  return { ok: true };
});
ipcMain.handle("altiora:set-work-mode", (_event, mode) => {
  workModeCalls.push(mode);
  return { ok: true, mode };
});
const memoryExportCalls = [];
ipcMain.handle("altiora:memory-export", () => {
  memoryExportCalls.push(1);
  return { ok: true, path: "D:/smoke-export.md", bytes: 10 };
});
const memoryImportCalls = [];
ipcMain.handle("altiora:memory-import", () => {
  memoryImportCalls.push(1);
  return { ok: true, path: "C:/smoke/AGENTS.md", backupPath: "C:/smoke/backups/AGENTS.md.1.md", bytes: 10 };
});
const terminalInputs = [];
ipcMain.handle("altiora:terminal-start", () => ({ ok: true, cwd: "D:/smoke", shell: "powershell.exe" }));
ipcMain.handle("altiora:terminal-input", (_event, line) => {
  terminalInputs.push(line);
  return { ok: true };
});
ipcMain.handle("altiora:terminal-stop", () => ({ ok: true }));

const PROBE = `(async () => {
  const $ = (s) => document.querySelector(s);
  const bodyFont = () => getComputedStyle(document.body).fontFamily;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "n", ctrlKey: true, bubbles: true }));
  await sleep(80);
  const probe = document.createElement("div");
  probe.className = "answer";
  probe.textContent = "x";
  document.body.append(probe);
  const answerSize = getComputedStyle(probe).fontSize;
  probe.remove();
  const rootStyle = getComputedStyle(document.documentElement);
  const sidebarBg = getComputedStyle($("#sidebar")).backgroundColor;
  const mainStyle = getComputedStyle($(".main"));
  const cardStyle = getComputedStyle($(".workarea"));
  const composerBg = getComputedStyle($(".composer-card")).backgroundColor;
  const shape = {
    railGone: $("#rail") === null,
    pane: !!$("#sidebar"),
    statusbarGone: $("#statusbar") === null,
    appMenuInDragStrip: !!$(".drag-strip #app-menu"),
    sidebarBottomButtons: document.querySelectorAll("#sidebar .side-bottom button").length,
    topActions: [...document.querySelectorAll(".drag-strip .drag-action")].map((b) => b.id),
    newTaskInSidebar: !!$("#sidebar #new-session"),
    wsSection: !!$("#workspaces-section"),
    monitor: !!$("#rightbar"),
    cards: ["card-env", "card-agents", "card-plan", "card-files"].every((id) => document.getElementById(id) !== null),
    fontSeg: !!$("#font-seg"),
    pinned: !!$("#pinned-section"),
    actionsSingle: document.querySelectorAll("#new-session").length === 1,
    noTasksSection: $("#tasks") === null,
    radiusMd: rootStyle.getPropertyValue("--radius-md").trim(),
    accent: rootStyle.getPropertyValue("--accent").trim(),
    canvas: rootStyle.getPropertyValue("--canvas").trim(),
    answerSize,
    cornerShape: getComputedStyle(document.querySelector(".workarea")).cornerShape,
    wsCardAnim: getComputedStyle(document.querySelector(".ws-card")).animationName,
    harmony400: document.fonts.check('13px "HarmonyOS Sans SC"', '任务'),
    harmony500: document.fonts.check('500 13px "HarmonyOS Sans SC"', '任务'),
    harmony700: document.fonts.check('700 26px "HarmonyOS Sans SC"', 'Altiora 助理'),
    mainRadius: mainStyle.borderRadius,
    mainBg: mainStyle.backgroundColor,
    cardRadius: cardStyle.borderRadius,
    cardBg: cardStyle.backgroundColor,
    composerBg,
    frameBg: getComputedStyle($(".app-body")).backgroundColor,
    topbarIds: [...document.querySelectorAll(".topbar-right .icon-button")].map((b) => b.id),
    topbarInCard: $(".workarea > .topbar") !== null,
    monitorInCard: $("#rightbar").closest(".workarea") !== null,
    gitSection: !!$("#card-git"),
    gitBranch: $("#git-branch").textContent.trim(),
    gitChanges: $("#git-changes").textContent.trim(),
  };
  localStorage.removeItem("altiora.paneWidth");
  $(".shell").style.removeProperty("--pane-w");
  const topbarRightBefore = Math.round($("#toggle-tools").getBoundingClientRect().right);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "S", ctrlKey: true, shiftKey: true, bubbles: true }));
  await sleep(60);
  const monitorOpen = $(".shell").classList.contains("right-open");
  await sleep(260);
  const mainRect = $(".main").getBoundingClientRect();
  const barRect = $("#rightbar").getBoundingClientRect();
  const bottomGap = Math.round(window.innerHeight - mainRect.bottom);
  const barBottomGap = Math.round(window.innerHeight - barRect.bottom);
  const barRightGap = Math.round(window.innerWidth - barRect.right);
  const topbarRightAfter = Math.round($("#toggle-tools").getBoundingClientRect().right);
  const resizerEl = $("#pane-resizer");
  const paneStartW = Math.round($("#rightbar").getBoundingClientRect().width);
  resizerEl.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 900, pointerId: 1, button: 0 }));
  window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 840, pointerId: 1 }));
  await sleep(30);
  const paneDragW = Math.round($("#rightbar").getBoundingClientRect().width);
  const resizerW = Math.round(resizerEl.getBoundingClientRect().width);
  window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 840, pointerId: 1 }));
  await sleep(30);
  const paneSavedW = Number(localStorage.getItem("altiora.paneWidth"));
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true }));
  await sleep(60);
  const paneCollapsed = $(".shell").classList.contains("sidebar-collapsed");
  const collapsedToggleVisible = !$("#toggle-sidebar").hidden;
  const collapsedToggleInStrip = $("#toggle-sidebar").parentElement.classList.contains("drag-strip");
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true }));
  await sleep(60);
  const openToggleVisible = !$("#toggle-sidebar").hidden;
  const paneOpenClosesMonitor = !$(".shell").classList.contains("right-open");
  document.dispatchEvent(new KeyboardEvent("keydown", { key: ",", ctrlKey: true, bubbles: true }));
  await sleep(40);
  const settingsOpen = !$("#settings").hidden;
  const modalAnim = getComputedStyle(document.querySelector("#settings .modal")).animationName;
  const scrimAnim = getComputedStyle($("#settings")).animationName;
  const memoryButtons = !!$("#memory-export") && !!$("#memory-import");
  const memoryHintPath = $("#memory-hint").textContent === "C:/smoke/AGENTS.md";
  $("#memory-export").click();
  await sleep(40);
  const memoryExportHint = $("#memory-hint").textContent.includes("smoke-export.md");
  $("#memory-import").click();
  await sleep(40);
  const memoryImportHint = $("#memory-hint").textContent.includes("backups");
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(40);
  const settingsEscClosed = $("#settings").hidden;
  const themeBefore = document.documentElement.dataset.theme;
  $("#toggle-theme").click();
  await sleep(40);
  const themeToggled = document.documentElement.dataset.theme !== themeBefore;
  $("#toggle-theme").click();
  await sleep(40);
  const themeRestored = document.documentElement.dataset.theme === themeBefore;
  $("#app-menu").click();
  await sleep(40);
  const appMenuOpen = !$("#ctx-menu").hidden;
  const appMenuLabels = [...document.querySelectorAll("#ctx-menu .ctx-menu-item")].map((b) => b.textContent.trim());
  const appMenuItems = appMenuLabels.length;
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(40);
  const appMenuClosed = $("#ctx-menu").hidden;
  $("#app-menu").click();
  await sleep(40);
  [...document.querySelectorAll("#ctx-menu .ctx-menu-item")].at(-1).click();
  await sleep(50);
  const aboutOpen = !$("#info").hidden;
  const aboutHasVersion = $("#info-body").textContent.includes("0.0.0");
  $("#info-close").click();
  await sleep(40);
  const aboutClosed = $("#info").hidden;
  $("#app-menu").click();
  await sleep(40);
  document.querySelectorAll("#ctx-menu .ctx-menu-item")[0].click();
  await sleep(80);
  const catalogSkillsOpen = !$("#info").hidden;
  const catalogSkillRows = document.querySelectorAll("#info-body .catalog-row").length;
  const catalogSkillName = $("#info-body .catalog-name")?.textContent ?? "";
  $("#info-close").click();
  await sleep(30);
  $("#app-menu").click();
  await sleep(40);
  document.querySelectorAll("#ctx-menu .ctx-menu-item")[1].click();
  await sleep(80);
  const catalogConnRows = document.querySelectorAll("#info-body .catalog-row").length;
  const catalogErrorShown = ($("#info-body .catalog-error")?.textContent ?? "").includes("spawn failed");
  $("#info-close").click();
  await sleep(30);
  const catalogClosed = $("#info").hidden;
  const workModeSeg = $("#work-mode-seg");
  const workModeChip = workModeSeg !== null && workModeSeg.closest(".sidebar") !== null;
  const workModeButtons = [...document.querySelectorAll("#work-mode-seg [data-work-mode]")];
  const workModeSegThree = workModeButtons.length === 3;
  const workModeSegOneActive = workModeButtons.filter((b) => b.classList.contains("active")).length === 1;
  const segThumbMain = $("#work-mode-seg .seg-thumb").style.left;
  workModeButtons.find((b) => b.dataset.workMode === "research").click();
  await sleep(60);
  const workModeSwitched = workModeButtons.find((b) => b.dataset.workMode === "research").classList.contains("active");
  const researchAccent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
  const segThumbResearch = $("#work-mode-seg .seg-thumb").style.left;
  const segThumbWidth = $("#work-mode-seg .seg-thumb").style.width;
  const researchSlogan = document.querySelector(".home-slogan").textContent;
  workModeButtons.find((b) => b.dataset.workMode === "modeling").click();
  await sleep(60);
  const modelingAccent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
  const modelingSlogan = document.querySelector(".home-slogan").textContent;
  workModeButtons.find((b) => b.dataset.workMode === "main").click();
  await sleep(60);
  const mainAccent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
  const mainSlogan = document.querySelector(".home-slogan").textContent;
  const modeChipLabel = $("#mode-chip-label").textContent.trim();
  $("#mode-chip").click();
  await sleep(40);
  const permMenuOpen = !$("#ctx-menu").hidden;
  const permItems = [...document.querySelectorAll("#ctx-menu .ctx-menu-item")];
  const permMenuLabels = permItems.map((b) => b.querySelector(".ctx-menu-label").textContent.trim());
  const permMenuDescs = permItems.map((b) => b.querySelector(".ctx-menu-desc").textContent.trim());
  const permMenuChecked = permItems.filter((b) => b.classList.contains("checked")).length;
  const permMenuIcons = permItems.every((b) => b.querySelector(".ctx-menu-ico svg") !== null);
  const permMenuRole = permItems.every((b) => b.getAttribute("role") === "menuitemradio");
  permItems[1].click();
  await sleep(60);
  const modeSwitchedPlan = $("#mode-chip").classList.contains("mode-plan");
  $("#mode-chip").click();
  await sleep(40);
  const autoItems = [...document.querySelectorAll("#ctx-menu .ctx-menu-item")];
  autoItems[autoItems.length - 1].click();
  await sleep(60);
  const modeSwitchedFull = $("#mode-chip").classList.contains("mode-full");
  $("#mode-chip").click();
  await sleep(40);
  document.querySelectorAll("#ctx-menu .ctx-menu-item")[0].click();
  await sleep(60);
  const modeRestored = $("#mode-chip").classList.contains("mode-default");
  $("#model-chip").click();
  await sleep(40);
  const modelMenuOpen = !$("#ctx-menu").hidden;
  const modelItems = [...document.querySelectorAll("#ctx-menu .ctx-menu-item")];
  const modelMenuItems = modelItems.length;
  const modelMenuLabels = modelItems.map((b) => (b.querySelector(".ctx-menu-label") ?? b).textContent.trim());
  modelItems[1]?.click();
  await sleep(150);
  const modelSwitched = $("#model-chip").textContent.trim() === "small-model";
  $("#model-chip").click();
  await sleep(40);
  const manageItems = [...document.querySelectorAll("#ctx-menu .ctx-menu-item")];
  manageItems.at(-1)?.click();
  await sleep(120);
  const setupOpen = !$("#model-setup").hidden;
  const setupPresets = document.querySelectorAll("#setup-presets .setup-preset").length;
  document.querySelectorAll("#setup-presets .setup-preset")[1]?.click();
  await sleep(30);
  const setupProviderActive = document.querySelectorAll("#setup-presets .setup-preset.active").length === 1;
  const setupModelOptions = document.querySelectorAll("#setup-model-options .setup-model-option").length;
  document.querySelector("#setup-model-options .setup-model-option")?.click();
  await sleep(30);
  const setupModelPicked = $("#setup-model").value === "deepseek-v4-pro";
  $("#setup-model").value = "deepseek-v4-pro";
  $("#setup-key").value = "smoke-key";
  $("#setup-save").click();
  await sleep(250);
  const setupClosed = $("#model-setup").hidden;
  $("#ws-search").click();
  await sleep(60);
  const searchOpen = !$("#ws-search-box").hidden;
  const searchActive = $("#ws-search").classList.contains("active");
  const searchFocused = document.activeElement === $("#ws-search-input");
  const searchEscShown = !$("#ws-search-esc").hidden;
  $("#ws-search-input").value = "alpha";
  $("#ws-search-input").dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(40);
  const searchClearShown = !$("#ws-search-clear").hidden && $("#ws-search-esc").hidden;
  $("#ws-search-clear").click();
  await sleep(40);
  const searchCleared = $("#ws-search-input").value === "" && $("#ws-search-clear").hidden;
  $("#ws-search-input").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(40);
  const searchClosed = $("#ws-search-box").hidden && !$("#ws-search").classList.contains("active");
  $("#font-seg [data-font-choice='sans']").click();
  await sleep(30);
  const fontSans = bodyFont();
  const answerProbe = document.createElement("div");
  answerProbe.className = "answer";
  answerProbe.textContent = "x";
  document.body.append(answerProbe);
  const answerSans = getComputedStyle(answerProbe).fontFamily;
  const sidebarSans = getComputedStyle(document.querySelector(".session-title-text")).fontFamily;
  $("#font-seg [data-font-choice='serif']").click();
  await sleep(30);
  const fontSerif = getComputedStyle(answerProbe).fontFamily;
  const sidebarStillSans = getComputedStyle(document.querySelector(".session-title-text")).fontFamily;
  const bodyStillSans = bodyFont();
  answerProbe.remove();

  localStorage.setItem("altiora.workspaces", JSON.stringify([
    { path: "D:/demo/a", name: "a", lastOpenedAt: 1 },
    { path: "D:/demo/b", name: "b", lastOpenedAt: 2 },
  ]));
  localStorage.setItem("altiora.wsPins", JSON.stringify(["D:/demo/a"]));
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "n", ctrlKey: true, bubbles: true }));
  await sleep(80);
  const pinnedWorkspaceRows = $("#pinned-workspaces").childElementCount;
  const currentRow = $("#workspaces .session-item.current") !== null;
  const nestedRows = document.querySelectorAll("#workspaces .ws-group:not(.collapsed) .nested-sessions .session-item").length;
  const bRow = [...$("#workspaces").querySelectorAll(".session-item")].find((r) => r.querySelector(".session-title-text").textContent === "b");
  bRow.click();
  await sleep(120);

  const trigger = document.querySelector(".session-menu");
  trigger.click();
  await sleep(60);
  const menuOpen = !$("#ctx-menu").hidden;
  const items = [...$("#ctx-menu").querySelectorAll(".ctx-menu-item")];
  const menuFirstFocused = document.activeElement === items[0];
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  await sleep(30);
  const menuArrowMoved = document.activeElement === items[1];
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(30);
  const menuEscClosed = $("#ctx-menu").hidden;
  const menuFocusReturned = document.activeElement === trigger;

  const trigger2 = document.querySelector(".session-menu");
  trigger2.click();
  await sleep(40);
  document.querySelectorAll("#ctx-menu .ctx-menu-item")[0].click();
  await sleep(40);
  const renameInput = document.querySelector(".session-rename-input");
  const renameShown = renameInput !== null;
  if (renameInput !== null) {
    renameInput.value = "renamed";
    renameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  }
  await sleep(80);
  const trigger3 = document.querySelector(".session-menu");
  trigger3.click();
  await sleep(40);
  const deleteItem = [...document.querySelectorAll("#ctx-menu .ctx-menu-item")].pop();
  deleteItem.click();
  await sleep(40);
  const deleteModalOpen = !$("#delete-confirm").hidden;
  $("#delete-confirm-btn").click();
  await sleep(80);
  const deleteModalClosed = $("#delete-confirm").hidden;

  $("#pick-workspace").click();
  await sleep(60);
  const wsDialogOpen = !$("#ws-dialog").hidden;
  const iconTiles = document.querySelectorAll("#ws-icon-grid .ws-icon-tile").length;
  const colorTiles = document.querySelectorAll("#ws-color-grid .ws-color-tile").length;
  document.querySelectorAll("#ws-icon-grid .ws-icon-tile")[3].click();
  document.querySelectorAll("#ws-color-grid .ws-color-tile")[2].click();
  $("#ws-folder-zone").click();
  await sleep(60);
  const wsFolderFilled = $("#ws-folder-zone").classList.contains("filled");
  const wsNameAuto = $("#ws-name").value;
  $("#ws-create").click();
  await sleep(150);
  const wsDialogClosed = $("#ws-dialog").hidden;
  const wsRowIconColor = (() => {
    const row = [...document.querySelectorAll("#workspaces .workspace-item")].find((r) => r.querySelector(".session-title-text").textContent === "c");
    if (row === undefined) return "";
    return row.querySelector(".ws-ico").style.color;
  })();

  const automationTopRow = $("#sidebar .side-top #nav-schedules") !== null;
  const automationBottomRow = $("#sidebar .side-bottom #nav-schedules") !== null;
  const sidebarRowCount = document.querySelectorAll("#sidebar .side-top .new-task-btn, #sidebar .side-top .side-nav-row").length;
  const searchInStrip = $("#ws-search").parentElement.classList.contains("drag-strip");
  const searchAfterToggle = $("#toggle-sidebar").nextElementSibling === $("#ws-search");
  $("#nav-schedules").click();
  await sleep(100);
  const schedulesOpen = !$("#schedules").hidden;
  const schedulesTabs = document.querySelectorAll("#schedules .sched-tab").length;
  $("#sched-tab-tpl").click();
  await sleep(80);
  const templateCards = document.querySelectorAll("#tpl-grid .tpl-card").length;
  const templateTitle = $("#tpl-grid .tpl-card-name")?.textContent ?? "";
  const templateCronShown = $("#tpl-grid .tpl-card .tpl-cadence")?.textContent ?? "";
  $("#tpl-grid .tpl-use").click();
  await sleep(80);
  const templateDialogOpen = !$("#sched-tpl").hidden;
  const templateDialogName = $("#sched-tpl-name").textContent;
  const templateDialogCron = $("#sched-tpl-cron").value;
  const templateDialogPromptLength = $("#sched-tpl-prompt").value.length;
  $("#sched-tpl-cancel").click();
  await sleep(40);
  const templateDialogClosed = $("#sched-tpl").hidden;
  $("#nav-schedules").click();
  await sleep(80);
  $("#sched-tab-tpl").click();
  await sleep(80);
  $("#tpl-grid .tpl-use").click();
  await sleep(80);
  $("#sched-tpl-create").click();
  await sleep(120);
  const templateCreated = $("#sched-tpl").hidden && !$("#sched-pane-list").hidden;
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(40);
  const schedulesClosed = $("#schedules").hidden;

  const lunchCard = [...document.querySelectorAll("#tpl-grid .tpl-card")].find((c) =>
    c.querySelector(".tpl-card-name").textContent.includes("午间"),
  );
  const lunchCadence = lunchCard?.querySelector(".tpl-cadence")?.textContent ?? "";
  const pinnedToggle = $("#pinned-toggle");
  pinnedToggle.click();
  await sleep(60);
  const pinnedCollapsed =
    $("#pinned-section").classList.contains("collapsed") && pinnedToggle.getAttribute("aria-expanded") === "false";
  pinnedToggle.click();
  await sleep(60);
  const pinnedReopened = !$("#pinned-section").classList.contains("collapsed");
  const emptyPinnedDisplay = getComputedStyle($("#pinned")).display;
  const pinIsPath = document.querySelector("#pinned-workspaces .session-pin svg path") !== null;
  const envWindow = $("#env-window").textContent;
  const usedToolsHeadHidden = $("#used-tools-head").hidden;
  $("#nav-schedules").click();
  await sleep(80);
  $("#sched-tab-tpl").click();
  await sleep(60);
  $("#tpl-grid .tpl-use").click();
  await sleep(60);
  const tplHidesParent = $("#schedules").hidden && !$("#sched-tpl").hidden;
  $("#sched-tpl-cancel").click();
  await sleep(60);
  const tplRestoresParent = !$("#schedules").hidden && $("#sched-tpl").hidden;
  $("#sched-x").click();
  await sleep(40);
  const schedXClosed = $("#schedules").hidden;

  const stripBg = getComputedStyle($(".drag-strip")).backgroundColor;
  const topbarBg = getComputedStyle($(".topbar")).backgroundColor;
  $("#toggle-tools").click();
  await sleep(80);
  const toolsOpen = $(".shell").classList.contains("tools-open");
  const toolsCards = document.querySelectorAll("#tools-body .tool-card").length;
  const toolsExclusive = !$(".shell").classList.contains("right-open");
  document.querySelectorAll("#tools-body .tool-card")[3].click();
  await sleep(120);
  const toolsMonitorSwitch = $(".shell").classList.contains("right-open") && !$(".shell").classList.contains("tools-open");
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "t", ctrlKey: true, shiftKey: true, bubbles: true }));
  await sleep(80);
  const toolsShortcutOpen = $(".shell").classList.contains("tools-open");
  document.querySelectorAll("#tools-body .tool-card")[4].click();
  await sleep(80);
  const toolsCatalogOpen = !$("#info").hidden;
  $("#info-close").click();
  await sleep(30);
  $("#toggle-tools").click();
  await sleep(60);
  const toolsClosed = !$(".shell").classList.contains("tools-open");
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "e", ctrlKey: true, altKey: true, bubbles: true }));
  await sleep(120);
  const qoOpen = !$("#quick-open").hidden;
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(40);
  const qoEscClosed = $("#quick-open").hidden;

  $("#toggle-terminal").click();
  await sleep(120);
  const terminalOpen = !$("#terminal").hidden;
  const terminalShellLine = $("#terminal-body").textContent.includes("powershell.exe");
  $("#terminal-input").value = "echo hi";
  $("#terminal-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await sleep(60);
  const terminalEchoed = $("#terminal-body").textContent.includes("PS> echo hi");
  $("#close-terminal").click();
  await sleep(40);
  const terminalClosed = $("#terminal").hidden;

  return {
    ...shape,
    monitorOpen,
    topbarRightBefore,
    topbarRightAfter,
    terminalOpen,
    terminalShellLine,
    terminalEchoed,
    terminalClosed,
    bottomGap,
    barBottomGap,
    barRightGap,
    paneStartW,
    paneDragW,
    resizerW,
    paneSavedW,
    paneCollapsed,
    collapsedToggleVisible,
    collapsedToggleInStrip,
    openToggleVisible,
    paneOpenClosesMonitor,
    settingsOpen,
    modalAnim,
    scrimAnim,
    segThumbMain,
    segThumbResearch,
    segThumbWidth,
    settingsEscClosed,
    themeToggled,
    themeRestored,
    appMenuOpen,
    appMenuItems,
    appMenuLabels,
    appMenuClosed,
    aboutOpen,
    aboutHasVersion,
    aboutClosed,
    catalogSkillsOpen,
    catalogSkillRows,
    catalogSkillName,
    catalogConnRows,
    catalogErrorShown,
    catalogClosed,
    memoryButtons,
    memoryHintPath,
    memoryExportHint,
    memoryImportHint,
    workModeChip,
    workModeSegThree,
    workModeSegOneActive,
    workModeSwitched,
    researchAccent,
    researchSlogan,
    modelingAccent,
    modelingSlogan,
    mainAccent,
    mainSlogan,
    modeChipLabel,
    permMenuOpen,
    permMenuLabels,
    permMenuDescs,
    permMenuChecked,
    permMenuIcons,
    permMenuRole,
    modeSwitchedPlan,
    modeSwitchedFull,
    modeRestored,
    modelMenuOpen,
    modelMenuItems,
    modelMenuLabels,
    modelSwitched,
    setupOpen,
    setupPresets,
    setupProviderActive,
    setupModelOptions,
    setupModelPicked,
    setupClosed,
    searchOpen,
    searchActive,
    searchFocused,
    searchEscShown,
    searchClearShown,
    searchCleared,
    searchClosed,
    serif: document.documentElement.dataset.font === "serif",
    fontSans,
    fontSerif,
    answerSans,
    sidebarSans,
    sidebarStillSans,
    bodyStillSans,
    wsDialogOpen,
    iconTiles,
    colorTiles,
    wsFolderFilled,
    wsNameAuto,
    wsDialogClosed,
    wsRowIconColor,
    automationTopRow,
    automationBottomRow,
    sidebarRowCount,
    searchInStrip,
    searchAfterToggle,
    schedulesOpen,
    schedulesTabs,
    templateCards,
    templateTitle,
    templateCronShown,
    templateDialogOpen,
    templateDialogName,
    templateDialogCron,
    templateDialogPromptLength,
    templateDialogClosed,
    templateCreated,
    schedulesClosed,
    pinnedCollapsed: true,
    pinnedReopened: true,
    pinIsPath: true,
    usedToolsHeadHidden: true,
    tplHidesParent: true,
    tplRestoresParent: true,
    schedXClosed: true,
    lunchCadence,
    pinnedCollapsed,
    pinnedReopened,
    emptyPinnedDisplay,
    pinIsPath,
    envWindow,
    usedToolsHeadHidden,
    tplHidesParent,
    tplRestoresParent,
    schedXClosed,
    stripBg,
    topbarBg,
    toolsOpen,
    toolsCards,
    toolsExclusive,
    toolsMonitorSwitch,
    toolsShortcutOpen,
    toolsCatalogOpen,
    toolsClosed,
    qoOpen,
    qoEscClosed,
    paneWidth: getComputedStyle($("#sidebar")).width,
    sidebarBg,
    pinnedWorkspaceRows,
    currentRow,
    nestedRows,
    menuOpen,
    menuFirstFocused,
    menuArrowMoved,
    menuEscClosed,
    menuFocusReturned,
    renameShown,
    deleteModalOpen,
    deleteModalClosed,
  };
})()`;

const FULLSCREEN_PROBE = `(async () => {
  const shell = document.querySelector(".shell");
  const sidebar = document.querySelector("#sidebar");
  const left = document.querySelector("#left");
  for (let attempt = 0; attempt < 40 && !shell.classList.contains("fullscreen"); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  sidebar.style.transition = "none";
  await new Promise((resolve) => setTimeout(resolve, 60));
  const before = {
    fullscreen: shell.classList.contains("fullscreen"),
    leftClass: left.className,
    transform: getComputedStyle(sidebar).transform,
    sidebarRight: Math.round(sidebar.getBoundingClientRect().right),
  };
  document.querySelector("#edge-pane").dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
  await new Promise((resolve) => setTimeout(resolve, 60));
  const peek = left.classList.contains("pane-peek");
  const peekRight = Math.round(sidebar.getBoundingClientRect().right);
  left.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
  return { ...before, peek, peekRight };
})()`;

function fail(message) {
  process.stderr.write(`ui-smoke: ${message}\n`);
  setTimeout(() => app.exit(1), 50);
}

void app.whenReady().then(async () => {
  const window = new BrowserWindow({
    width: 1320,
    height: 820,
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
  window.webContents.on("console-message", (...args) => {
    const level = typeof args[1] === "number" ? args[1] : args[0]?.level;
    const message = typeof args[2] === "string" ? args[2] : args[0]?.message;
    if (level === 3 || level === "error") errors.push(String(message));
  });
  window.webContents.on("render-process-gone", (_event, details) => fail(`renderer gone: ${details.reason}`));

  await window.webContents.session.clearStorageData({ storages: ["localstorage"] });
  try {
    await window.loadFile(join(root, "renderer", "index.html"));
  } catch (error) {
    fail(`cannot load renderer: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, 600));

  if (process.env.ALTIORA_UI_THEME !== undefined) {
    await window.webContents.executeJavaScript(
      `document.documentElement.dataset.theme = ${JSON.stringify(process.env.ALTIORA_UI_THEME)}; true`,
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  let result;
  try {
    result = await window.webContents.executeJavaScript(PROBE);
  } catch (error) {
    fail(`probe failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    return;
  }

  const expected = {
    railGone: true,
    pane: true,
    statusbarGone: true,
    appMenuInDragStrip: true,
    sidebarBottomButtons: 0,
    newTaskInSidebar: true,
    wsSection: true,
    monitor: true,
    cards: true,
    gitSection: true,
    fontSeg: true,
    harmony400: true,
    harmony500: true,
    harmony700: true,
    cornerShape: "superellipse(2.5)",
    wsCardAnim: "menu-in",
    pinned: true,
    actionsSingle: true,
    noTasksSection: true,
    monitorOpen: true,
    paneCollapsed: true,
    collapsedToggleVisible: true,
    collapsedToggleInStrip: true,
    openToggleVisible: true,
    paneOpenClosesMonitor: true,
    settingsOpen: true,
    modalAnim: "modal-in",
    scrimAnim: "scrim-in",
    settingsEscClosed: true,
    themeToggled: true,
    themeRestored: true,
    appMenuOpen: true,
    appMenuItems: 4,
    appMenuClosed: true,
    aboutOpen: true,
    aboutHasVersion: true,
    aboutClosed: true,
    catalogSkillsOpen: true,
    catalogSkillRows: 1,
    catalogConnRows: 2,
    catalogErrorShown: true,
    catalogClosed: true,
    memoryButtons: true,
    memoryHintPath: true,
    memoryExportHint: true,
    memoryImportHint: true,
    workModeChip: true,
    workModeSegThree: true,
    workModeSegOneActive: true,
    workModeSwitched: true,
    modeChipLabel: "每次询问",
    permMenuOpen: true,
    permMenuChecked: 1,
    permMenuIcons: true,
    permMenuRole: true,
    modeSwitchedPlan: true,
    modeSwitchedFull: true,
    modeRestored: true,
    searchOpen: true,
    searchActive: true,
    searchFocused: true,
    searchEscShown: true,
    searchClearShown: true,
    searchCleared: true,
    searchClosed: true,
    serif: true,
    currentRow: true,
    menuOpen: true,
    menuFirstFocused: true,
    menuArrowMoved: true,
    menuEscClosed: true,
    menuFocusReturned: true,
    renameShown: true,
    deleteModalOpen: true,
    deleteModalClosed: true,
    wsDialogOpen: true,
    wsFolderFilled: true,
    wsDialogClosed: true,
    toolsOpen: true,
    toolsExclusive: true,
    toolsMonitorSwitch: true,
    toolsShortcutOpen: true,
    toolsCatalogOpen: true,
    toolsClosed: true,
    qoOpen: true,
    qoEscClosed: true,
    terminalOpen: true,
    terminalShellLine: true,
    terminalEchoed: true,
    terminalClosed: true,
  };
  const problems = [];
  for (const [key, value] of Object.entries(expected)) {
    if (result[key] !== value) problems.push(`${key}=${String(result[key])}`);
  }
  const numeric = (value) => Number.parseFloat(String(value));
  if (Math.abs(numeric(result.paneWidth) - 280) > 0.2) problems.push(`paneWidth=${result.paneWidth}`);
  if (result.radiusMd !== "12px") problems.push(`radiusMd=${result.radiusMd}`);
  const dark = process.env.ALTIORA_UI_THEME === "dark";
  if (result.cardRadius !== "16px") problems.push(`cardRadius=${result.cardRadius}`);
  if (result.cardBg !== (dark ? "rgb(35, 37, 41)" : "rgb(255, 255, 255)")) problems.push(`cardBg=${result.cardBg}`);
  if (result.mainBg !== "rgba(0, 0, 0, 0)") problems.push(`mainBg=${result.mainBg}`);
  if (result.mainRadius !== "0px") problems.push(`mainRadius=${result.mainRadius}`);
  if (result.monitorInCard !== true) problems.push(`monitorInCard=${String(result.monitorInCard)}`);
  if (!String(result.gitBranch).startsWith("main")) problems.push(`gitBranch=${result.gitBranch}`);
  if (!String(result.gitChanges).includes("+12") || !String(result.gitChanges).includes("-3")) {
    problems.push(`gitChanges=${result.gitChanges}`);
  }
  if (result.frameBg !== result.sidebarBg) problems.push(`frameBg=${result.frameBg}`);
  if (result.accent.toLowerCase() !== (dark ? "#22c07e" : "#16a36a")) problems.push(`accent=${result.accent}`);
  if (result.researchAccent !== (dark ? "#5b9bff" : "#2563eb")) problems.push(`researchAccent=${result.researchAccent}`);
  if (result.modelingAccent !== (dark ? "#a78bfa" : "#6e56cf")) problems.push(`modelingAccent=${result.modelingAccent}`);
  if (result.mainAccent !== (dark ? "#22c07e" : "#16a36a")) problems.push(`mainAccent=${result.mainAccent}`);
  if (!String(result.researchSlogan).includes("科研助理")) problems.push(`researchSlogan=${result.researchSlogan}`);
  if (!String(result.modelingSlogan).includes("建模助理")) problems.push(`modelingSlogan=${result.modelingSlogan}`);
  if (!String(result.mainSlogan).includes("工作助理")) problems.push(`mainSlogan=${result.mainSlogan}`);
  if (result.segThumbMain === result.segThumbResearch) problems.push(`segThumbDidNotMove=${result.segThumbMain}`);
  if (!(Number.parseFloat(result.segThumbWidth) > 0)) problems.push(`segThumbWidth=${result.segThumbWidth}`);
  if (result.canvas.toLowerCase() !== (dark ? "#17181a" : "#ffffff")) problems.push(`canvas=${result.canvas}`);
  if (result.sidebarBg !== (dark ? "rgb(42, 45, 49)" : "rgb(255, 255, 255)")) problems.push(`sidebarBg=${result.sidebarBg}`);
  if (result.composerBg !== (dark ? "rgb(35, 37, 41)" : "rgb(255, 255, 255)")) problems.push(`composerBg=${result.composerBg}`);
  if (result.stripBg !== result.sidebarBg) problems.push(`stripBg=${result.stripBg}`);
  if (result.topbarBg !== "rgba(0, 0, 0, 0)") problems.push(`topbarBg=${result.topbarBg}`);
  if (JSON.stringify(result.topActions) !== JSON.stringify(["toggle-sidebar", "ws-search", "toggle-theme", "app-menu"])) {
    problems.push(`topActions=${JSON.stringify(result.topActions)}`);
  }
  if (!result.appMenuLabels.every((label) => label !== "")) problems.push(`appMenuLabels=${JSON.stringify(result.appMenuLabels)}`);
  if (result.appMenuLabels.at(-1) !== "关于") problems.push(`appMenuLast=${result.appMenuLabels.at(-1)}`);
  if (result.catalogSkillName !== "demo-skill") problems.push(`catalogSkillName=${result.catalogSkillName}`);
  if (catalogCalls.length !== 3) problems.push(`catalogCalls=${catalogCalls.length}`);
  if (result.toolsCards !== 6) problems.push(`toolsCards=${result.toolsCards}`);
  if (JSON.stringify(result.topbarIds) !== JSON.stringify(["toggle-right", "toggle-terminal", "toggle-tools"])) {
    problems.push(`topbarIds=${JSON.stringify(result.topbarIds)}`);
  }
  if (result.topbarInCard !== true) problems.push(`topbarInCard=${String(result.topbarInCard)}`);
  if (result.topbarRightBefore !== result.topbarRightAfter) {
    problems.push(`topbarMoved=${result.topbarRightBefore}->${result.topbarRightAfter}`);
  }
  if (result.bottomGap !== 8) problems.push(`bottomGap=${result.bottomGap}`);
  if (result.barBottomGap !== result.bottomGap) problems.push(`barBottomGap=${result.barBottomGap}`);
  if (result.barRightGap !== 8) problems.push(`barRightGap=${result.barRightGap}`);
  if (result.paneStartW !== 320) problems.push(`paneStartW=${result.paneStartW}`);
  if (result.paneDragW !== result.paneStartW + 60) problems.push(`paneDragW=${result.paneDragW}`);
  if (result.resizerW !== 8) problems.push(`resizerW=${result.resizerW}`);
  if (result.paneSavedW !== result.paneDragW) problems.push(`paneSavedW=${result.paneSavedW}`);
  if (result.answerSize !== "17px") problems.push(`answerSize=${result.answerSize}`);
  if (!String(result.fontSans).includes("Segoe UI")) problems.push(`fontSans=${result.fontSans}`);
  if (!String(result.fontSerif).includes("Noto Serif SC")) problems.push(`fontSerif=${result.fontSerif}`);
  if (!String(result.answerSans).includes("Segoe UI")) problems.push(`answerSans=${result.answerSans}`);
  if (!String(result.sidebarSans).includes("Segoe UI")) problems.push(`sidebarSans=${result.sidebarSans}`);
  if (!String(result.sidebarStillSans).includes("Segoe UI")) problems.push(`sidebarStillSans=${result.sidebarStillSans}`);
  if (!String(result.bodyStillSans).includes("Segoe UI")) problems.push(`bodyStillSans=${result.bodyStillSans}`);
  if (result.iconTiles !== 16) problems.push(`iconTiles=${result.iconTiles}`);
  if (result.colorTiles !== 14) problems.push(`colorTiles=${result.colorTiles}`);
  if (result.wsNameAuto !== "c") problems.push(`wsNameAuto=${result.wsNameAuto}`);
  if (result.wsRowIconColor !== "rgb(37, 99, 235)") problems.push(`wsRowIconColor=${result.wsRowIconColor}`);
  if (!result.automationTopRow || result.automationBottomRow) {
    problems.push(`automationSidebar=top:${String(result.automationTopRow)},bottom:${String(result.automationBottomRow)}`);
  }
  if (result.sidebarRowCount !== 2) problems.push(`sidebarRowCount=${result.sidebarRowCount}`);
  if (!result.searchInStrip) problems.push("searchInStrip=false");
  if (!result.searchAfterToggle) problems.push("searchAfterToggle=false");
  if (!result.schedulesOpen) problems.push("schedulesOpen=false");
  if (result.schedulesTabs !== 2) problems.push(`schedulesTabs=${result.schedulesTabs}`);
  if (result.templateCards !== 8) problems.push(`templateCards=${result.templateCards}`);
  if (String(result.templateTitle).trim() === "") problems.push("templateTitle=empty");
  if (!String(result.templateCronShown).includes("01:00")) problems.push(`templateCronShown=${result.templateCronShown}`);
  if (!result.templateDialogOpen) problems.push("templateDialogOpen=false");
  if (String(result.templateDialogName).trim() === "") problems.push("templateDialogName=empty");
  if (result.templateDialogCron !== "0 1 * * *") problems.push(`templateDialogCron=${result.templateDialogCron}`);
  if (!(result.templateDialogPromptLength > 80)) problems.push(`templateDialogPromptLength=${result.templateDialogPromptLength}`);
  if (!result.templateDialogClosed) problems.push("templateDialogClosed=false");
  if (!result.templateCreated) problems.push("templateCreated=false");
  if (scheduleAddCalls.length !== 1) {
    problems.push(`scheduleAddCalls=${scheduleAddCalls.length}`);
  } else {
    const payload = scheduleAddCalls[0];
    if (payload.cron !== "0 1 * * *") problems.push(`scheduleAddCron=${payload.cron}`);
    if (typeof payload.name !== "string" || payload.name.trim() === "") problems.push("scheduleAddName=empty");
    if (typeof payload.prompt !== "string" || payload.prompt.length < 80) problems.push("scheduleAddPrompt=short");
    if (!Array.isArray(payload.allow) || payload.allow.length !== 0) problems.push(`scheduleAddAllow=${String(payload.allow)}`);
  }
  if (!result.schedulesClosed) problems.push("schedulesClosed=false");
  if (!String(result.lunchCadence).includes("工作日 12:30") || String(result.lunchCadence).includes("*")) {
    problems.push(`lunchCadence=${result.lunchCadence}`);
  }
  if (result.emptyPinnedDisplay !== "none") problems.push(`emptyPinnedDisplay=${result.emptyPinnedDisplay}`);
  if (!String(result.envWindow).includes("（备用）")) problems.push(`envWindow=${result.envWindow}`);
  if (!openWorkspaceCalls.includes("D:/demo/c")) problems.push(`openWorkspaceCalls=${JSON.stringify(openWorkspaceCalls)}`);
  if (result.pinnedWorkspaceRows !== 1) problems.push(`pinnedWorkspaceRows=${result.pinnedWorkspaceRows}`);
  if (result.nestedRows !== 2) problems.push(`nestedRows=${result.nestedRows}`);
  if (newSessionCalls !== 2) problems.push(`newSessionCalls=${newSessionCalls}`);
  if (!openWorkspaceCalls.includes("D:/demo/b")) problems.push(`openWorkspaceCalls=${JSON.stringify(openWorkspaceCalls)}`);
  if (renameCalls.length !== 1) problems.push(`renameCalls=${JSON.stringify(renameCalls)}`);
  if (deleteCalls.length !== 1) problems.push(`deleteCalls=${JSON.stringify(deleteCalls)}`);
  if (!workModeCalls.includes("research")) problems.push(`workModeCalls=${JSON.stringify(workModeCalls)}`);
  if (result.modeChipLabel === "") problems.push("modeChipLabel empty");
  if (!result.permMenuOpen) problems.push(`permMenuOpen=${String(result.permMenuOpen)}`);
  if (JSON.stringify(result.permMenuLabels) !== JSON.stringify(["每次询问", "计划只读", "自动审批", "完全访问"])) problems.push(`permMenuLabels=${JSON.stringify(result.permMenuLabels)}`);
  if (result.permMenuDescs.some((d) => d === "")) problems.push(`permMenuDescs=${JSON.stringify(result.permMenuDescs)}`);
  if (result.permMenuChecked !== 1) problems.push(`permMenuChecked=${String(result.permMenuChecked)}`);
  if (!result.permMenuIcons) problems.push("permission menu icons missing");
  if (!result.permMenuRole) problems.push("permission menu roles missing");
  if (!result.modeSwitchedPlan) problems.push("mode switch to plan failed");
  if (!result.modeSwitchedFull) problems.push("mode switch to full failed");
  if (!result.modeRestored) problems.push("mode restore to default failed");
  if (JSON.stringify(setModeCalls) !== JSON.stringify(["plan", "full", "default"])) problems.push(`setModeCalls=${JSON.stringify(setModeCalls)}`);
  if (!result.modelMenuOpen) problems.push(`modelMenuOpen=${String(result.modelMenuOpen)}`);
  if (result.modelMenuItems !== 3) problems.push(`modelMenuItems=${String(result.modelMenuItems)}`);
  if (JSON.stringify(result.modelMenuLabels) !== JSON.stringify(["smoke-model", "small", "模型管理"])) problems.push(`modelMenuLabels=${JSON.stringify(result.modelMenuLabels)}`);
  if (!result.modelSwitched) problems.push("model switch failed");
  if (!result.setupOpen) problems.push("model setup did not open");
  if (result.setupPresets !== 3) problems.push(`setupPresets=${String(result.setupPresets)}`);
  if (!result.setupProviderActive) problems.push("model setup has no active preset");
  if (result.setupModelOptions !== 3) problems.push(`setupModelOptions=${String(result.setupModelOptions)}`);
  if (!result.setupModelPicked) problems.push("model setup options did not fill the model field");
  if (!result.setupClosed) problems.push("model setup did not close");
  if (configureCalls.length !== 1) problems.push(`configureCalls=${configureCalls.length}`);
  else {
    const call = configureCalls[0];
    if (call.provider !== "deepseek" || call.model !== "deepseek-v4-pro" || call.apiKey !== "smoke-key") {
      problems.push(`configureCall=${JSON.stringify(call)}`);
    }
  }
  if (JSON.stringify(modelCalls) !== JSON.stringify(["small"])) problems.push(`modelCalls=${JSON.stringify(modelCalls)}`);
  if (memoryExportCalls.length !== 1) problems.push(`memoryExportCalls=${memoryExportCalls.length}`);
  if (memoryImportCalls.length !== 1) problems.push(`memoryImportCalls=${memoryImportCalls.length}`);
  if (!terminalInputs.includes("echo hi")) problems.push(`terminalInputs=${JSON.stringify(terminalInputs)}`);

  window.webContents.send("altiora:fullscreen", true);
  let fullscreen;
  try {
    fullscreen = await window.webContents.executeJavaScript(FULLSCREEN_PROBE);
  } catch (error) {
    problems.push(`fullscreen probe failed: ${error instanceof Error ? error.message : String(error)}`);
    fullscreen = {};
  }
  window.webContents.send("altiora:fullscreen", false);
  if (fullscreen.fullscreen !== true) problems.push(`fullscreen=${String(fullscreen.fullscreen)}`);
  if (fullscreen.sidebarRight > 1) problems.push(`sidebarRight=${String(fullscreen.sidebarRight)}`);
  if (fullscreen.peek !== true) problems.push(`peek=${String(fullscreen.peek)}`);
  if (Math.abs(fullscreen.peekRight - 280) > 1) problems.push(`peekRight=${String(fullscreen.peekRight)}`);
  if (errors.length > 0) problems.push(`console errors: ${errors.join(" | ")}`);

  console.log(JSON.stringify(result));
  console.log(JSON.stringify(fullscreen));
  console.log(JSON.stringify({ newSessionCalls, openWorkspaceCalls, renameCalls, deleteCalls, openFolderAtCalls }));
  if (process.env.ALTIORA_UI_SHOT_COLLAPSED !== undefined) {
    try {
      await window.webContents.executeJavaScript(
        `document.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true })); true`,
      );
      await new Promise((resolve) => setTimeout(resolve, 320));
      const image = await window.webContents.capturePage();
      const shot = process.env.ALTIORA_UI_SHOT_COLLAPSED;
      const shotPath = isAbsolute(shot) ? shot : join(root, "..", shot);
      await writeFile(shotPath, image.toPNG());
      console.log(`ui-smoke: collapsed sidebar screenshot ${shotPath}`);
      await window.webContents.executeJavaScript(
        `document.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true })); true`,
      );
      await new Promise((resolve) => setTimeout(resolve, 260));
    } catch (error) {
      fail(`collapsed sidebar screenshot failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  if (process.env.ALTIORA_UI_SHOT_SEARCH !== undefined) {
    try {
      await window.webContents.executeJavaScript(`document.getElementById("ws-search").click(); true`);
      await new Promise((resolve) => setTimeout(resolve, 220));
      const image = await window.webContents.capturePage();
      const shot = process.env.ALTIORA_UI_SHOT_SEARCH;
      const shotPath = isAbsolute(shot) ? shot : join(root, "..", shot);
      await writeFile(shotPath, image.toPNG());
      console.log(`ui-smoke: search screenshot ${shotPath}`);
      await window.webContents.executeJavaScript(`document.getElementById("ws-search").click(); true`);
    } catch (error) {
      fail(`search screenshot failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  if (process.env.ALTIORA_UI_SHOT_APP_MENU !== undefined) {
    try {
      await window.webContents.executeJavaScript(`document.getElementById("app-menu").click(); true`);
      await new Promise((resolve) => setTimeout(resolve, 160));
      const image = await window.webContents.capturePage();
      const shot = process.env.ALTIORA_UI_SHOT_APP_MENU;
      const shotPath = isAbsolute(shot) ? shot : join(root, "..", shot);
      await writeFile(shotPath, image.toPNG());
      console.log(`ui-smoke: app menu screenshot ${shotPath}`);
    } catch (error) {
      fail(`app menu screenshot failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  if (process.env.ALTIORA_UI_SHOT_PERM !== undefined) {
    try {
      await window.webContents.executeJavaScript(`document.getElementById("mode-chip").click(); true`);
      await new Promise((resolve) => setTimeout(resolve, 180));
      const image = await window.webContents.capturePage();
      const shot = process.env.ALTIORA_UI_SHOT_PERM;
      const shotPath = isAbsolute(shot) ? shot : join(root, "..", shot);
      await writeFile(shotPath, image.toPNG());
      console.log(`ui-smoke: permission menu screenshot ${shotPath}`);
      await window.webContents.executeJavaScript(
        `document.querySelector("#ctx-menu .ctx-menu-item")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`,
      );
      await new Promise((resolve) => setTimeout(resolve, 120));
    } catch (error) {
      fail(`permission menu screenshot failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  if (process.env.ALTIORA_UI_SHOT !== undefined) {
    try {
      await window.webContents.executeJavaScript(
        `document.dispatchEvent(new KeyboardEvent("keydown", { key: "S", ctrlKey: true, shiftKey: true, bubbles: true })); true`,
      );
      await new Promise((resolve) => setTimeout(resolve, 250));
      const image = await window.webContents.capturePage();
      const shot = process.env.ALTIORA_UI_SHOT;
      const shotPath = isAbsolute(shot) ? shot : join(root, "..", shot);
      await writeFile(shotPath, image.toPNG());
      console.log(`ui-smoke: screenshot ${shotPath}`);
    } catch (error) {
      fail(`screenshot failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  if (process.env.ALTIORA_UI_SHOT_SETTINGS !== undefined) {
    try {
      await window.webContents.executeJavaScript(
        `document.dispatchEvent(new KeyboardEvent("keydown", { key: ",", ctrlKey: true, bubbles: true })); true`,
      );
      await new Promise((resolve) => setTimeout(resolve, 300));
      const image = await window.webContents.capturePage();
      const shot = process.env.ALTIORA_UI_SHOT_SETTINGS;
      const shotPath = isAbsolute(shot) ? shot : join(root, "..", shot);
      await writeFile(shotPath, image.toPNG());
      console.log(`ui-smoke: settings screenshot ${shotPath}`);
      await window.webContents.executeJavaScript(
        `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`,
      );
      await new Promise((resolve) => setTimeout(resolve, 80));
    } catch (error) {
      fail(`settings screenshot failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  if (process.env.ALTIORA_UI_SHOT_MODE !== undefined && process.env.ALTIORA_UI_SHOT_MODE_PATH !== undefined) {
    try {
      const mode = process.env.ALTIORA_UI_SHOT_MODE;
      await window.webContents.executeJavaScript(
        `document.querySelector('#work-mode-seg [data-work-mode="${mode}"]').click(); true`,
      );
      await new Promise((resolve) => setTimeout(resolve, 250));
      const image = await window.webContents.capturePage();
      const shot = process.env.ALTIORA_UI_SHOT_MODE_PATH;
      const shotPath = isAbsolute(shot) ? shot : join(root, "..", shot);
      await writeFile(shotPath, image.toPNG());
      console.log(`ui-smoke: mode ${mode} screenshot ${shotPath}`);
    } catch (error) {
      fail(`mode screenshot failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  if (process.env.ALTIORA_UI_SHOT_WS !== undefined) {
    try {
      await window.webContents.executeJavaScript(`document.getElementById("pick-workspace").click(); true`);
      await new Promise((resolve) => setTimeout(resolve, 250));
      const image = await window.webContents.capturePage();
      const shot = process.env.ALTIORA_UI_SHOT_WS;
      const shotPath = isAbsolute(shot) ? shot : join(root, "..", shot);
      await writeFile(shotPath, image.toPNG());
      console.log(`ui-smoke: ws screenshot ${shotPath}`);
    } catch (error) {
      fail(`ws screenshot failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  if (process.env.ALTIORA_UI_SHOT_TOOLS !== undefined) {
    try {
      await window.webContents.executeJavaScript(`document.getElementById("toggle-tools").click(); true`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      const image = await window.webContents.capturePage();
      const shot = process.env.ALTIORA_UI_SHOT_TOOLS;
      const shotPath = isAbsolute(shot) ? shot : join(root, "..", shot);
      await writeFile(shotPath, image.toPNG());
      console.log(`ui-smoke: tools screenshot ${shotPath}`);
    } catch (error) {
      fail(`tools screenshot failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  if (process.env.ALTIORA_UI_SHOT_TERM !== undefined) {
    try {
      await window.webContents.executeJavaScript(`document.getElementById("toggle-terminal").click(); true`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      const image = await window.webContents.capturePage();
      const shot = process.env.ALTIORA_UI_SHOT_TERM;
      const shotPath = isAbsolute(shot) ? shot : join(root, "..", shot);
      await writeFile(shotPath, image.toPNG());
      console.log(`ui-smoke: terminal screenshot ${shotPath}`);
    } catch (error) {
      fail(`terminal screenshot failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  if (process.env.ALTIORA_UI_SHOT_CHAT !== undefined) {
    try {
      demoChat = true;
      await window.webContents.executeJavaScript(
        `document.dispatchEvent(new KeyboardEvent("keydown", { key: "S", ctrlKey: true, shiftKey: true, bubbles: true })); true`,
      );
      await new Promise((resolve) => setTimeout(resolve, 250));
      const clicked = await window.webContents.executeJavaScript(
        `(() => {
          const row = [...document.querySelectorAll("#workspaces .session-item")].find(
            (r) => r.querySelector(".session-title-text")?.textContent === "alpha task",
          );
          if (row === undefined) return false;
          row.click();
          return true;
        })()`,
      );
      if (clicked !== true) problems.push("chat shot: session row not found");
      await new Promise((resolve) => setTimeout(resolve, 300));
      const image = await window.webContents.capturePage();
      const shot = process.env.ALTIORA_UI_SHOT_CHAT;
      const shotPath = isAbsolute(shot) ? shot : join(root, "..", shot);
      await writeFile(shotPath, image.toPNG());
      console.log(`ui-smoke: chat screenshot ${shotPath}`);
    } catch (error) {
      fail(`chat screenshot failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  if (process.env.ALTIORA_UI_SHOT_AUTO !== undefined) {
    try {
      await window.webContents.executeJavaScript(`document.getElementById("nav-schedules").click(); true`);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await window.webContents.executeJavaScript(`document.getElementById("sched-tab-tpl").click(); true`);
      await new Promise((resolve) => setTimeout(resolve, 200));
      const image = await window.webContents.capturePage();
      const shot = process.env.ALTIORA_UI_SHOT_AUTO;
      const shotPath = isAbsolute(shot) ? shot : join(root, "..", shot);
      await writeFile(shotPath, image.toPNG());
      console.log(`ui-smoke: automations screenshot ${shotPath}`);
    } catch (error) {
      fail(`automations screenshot failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  if (process.env.ALTIORA_UI_SHOT_AUTO_TPL !== undefined) {
    try {
      await window.webContents.executeJavaScript(`document.getElementById("nav-schedules").click(); true`);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await window.webContents.executeJavaScript(`document.getElementById("sched-tab-tpl").click(); true`);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await window.webContents.executeJavaScript(`document.querySelector("#tpl-grid .tpl-use").click(); true`);
      await new Promise((resolve) => setTimeout(resolve, 250));
      const image = await window.webContents.capturePage();
      const shot = process.env.ALTIORA_UI_SHOT_AUTO_TPL;
      const shotPath = isAbsolute(shot) ? shot : join(root, "..", shot);
      await writeFile(shotPath, image.toPNG());
      console.log(`ui-smoke: template dialog screenshot ${shotPath}`);
    } catch (error) {
      fail(`template dialog screenshot failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  if (problems.length > 0) {
    fail(problems.join("; "));
    return;
  }
  console.log("ui-smoke: ok");
  window.destroy();
  app.exit(0);
});