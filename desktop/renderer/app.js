import { STRINGS } from "./i18n.js";
import { AUTOMATION_TEMPLATES } from "./automation-templates.js";
import { closeMenu, isMenuOpen, openMenu } from "./ctx-menu.js";
import { bindCard, hideCard } from "./ws-card.js";
import { clearSessionsCache, customizeWorkspace, initWorkspaces, renderWorkspaces, upsertWorkspace, workspaceMeta, WS_COLORS, WS_ICONS } from "./workspaces.js";

const api = window.altiora;
const $ = (s) => document.querySelector(s);

const shellEl = $(".shell");
const leftEl = $("#left");
const edgePaneEl = $("#edge-pane");
const toggleSidebarEl = $("#toggle-sidebar");
const toggleThemeEl = $("#toggle-theme");
const appMenuEl = $("#app-menu");
const toggleRightEl = $("#toggle-right");
const rightbarEl = $("#rightbar");
const toolsbarEl = $("#toolsbar");
const paneResizerEl = $("#pane-resizer");
const terminalEl = $("#terminal");
const terminalBodyEl = $("#terminal-body");
const terminalFormEl = $("#terminal-form");
const terminalInputEl = $("#terminal-input");
const terminalPathEl = $("#terminal-path");
const toggleTerminalEl = $("#toggle-terminal");
const closeTerminalEl = $("#close-terminal");
const treeEl = $("#tree");
const resultFilesEl = $("#result-files");
const planBodyEl = $("#plan-body");
const skillChipsEl = $("#skill-chips");
const agentsBodyEl = $("#agents-body");
const openFolderEl = $("#open-folder");
const filesToggleEl = $("#files-toggle");
const envModelEl = $("#env-model");
const envWindowEl = $("#env-window");
const envPermissionEl = $("#env-permission");
const envWorkspaceEl = $("#env-workspace");
const gitBranchEl = $("#git-branch");
const gitChangesEl = $("#git-changes");
const previewEl = $("#preview");
const previewPathEl = $("#preview-path");
const previewBodyEl = $("#preview-body");
const previewCloseEl = $("#preview-close");
const messagesEl = $("#messages");
const composerEl = $("#composer");
const composerWsEl = $("#composer-ws");
const composerWsNameEl = $("#composer-ws-name");
const promptEl = $("#prompt");
const sendEl = $("#send");
const abortEl = $("#abort");
const pinnedEl = $("#pinned");
const pinnedSectionEl = $("#pinned-section");
const newSessionEl = $("#new-session");
const pickWorkspaceEl = $("#pick-workspace");
const wsSearchEl = $("#ws-search");
const wsSearchBoxEl = $("#ws-search-box");
const wsSearchInputEl = $("#ws-search-input");
const wsSearchClearEl = $("#ws-search-clear");
const wsSearchEscEl = $("#ws-search-esc");
const wsSortEl = $("#ws-sort");
let sessionFilter = "";
let sessionSort = "recent";
const sessionTitleEl = $("#session-title");
const workspacesToggleEl = $("#workspaces-toggle");
const workspacesSectionEl = $("#workspaces-section");
const workspacesProjectEl = $("#workspaces-project");
const pinnedWorkspacesEl = $("#pinned-workspaces");
const deleteConfirmEl = $("#delete-confirm");
const deleteBodyEl = $("#delete-body");
const deleteCancelEl = $("#delete-cancel");
const deleteConfirmBtnEl = $("#delete-confirm-btn");
let appVersion = "";
const modeChipEl = $("#mode-chip");
const modeChipLabelEl = $("#mode-chip-label");
const modelChipEl = $("#model-chip");
const modalEl = $("#modal");
const modalTitleEl = $("#modal-title");
const modalBodyEl = $("#modal-body");
const approveEl = $("#approve");
const denyEl = $("#deny");
const infoEl = $("#info");
const infoTitleEl = $("#info-title");
const infoBodyEl = $("#info-body");
const infoCloseEl = $("#info-close");
const setupEl = $("#model-setup");
const setupPresetsEl = $("#setup-presets");
const setupModelEl = $("#setup-model");
const setupModelOptionsEl = $("#setup-model-options");
const setupKeyEl = $("#setup-key");
const setupBaseEl = $("#setup-base");
const setupHintEl = $("#setup-hint");
const setupErrorEl = $("#setup-error");
const setupSaveEl = $("#setup-save");
const setupCancelEl = $("#setup-cancel");
const settingsModelEl = $("#settings-model");
const settingsEl = $("#settings");
const settingsCloseEl = $("#settings-close");
const memoryExportEl = $("#memory-export");
const memoryImportEl = $("#memory-import");
const memoryHintEl = $("#memory-hint");
let memoryFilePath = "";
const langTabs = Array.from(document.querySelectorAll("#lang-seg .mode-tab"));
const themeSegTabs = Array.from(document.querySelectorAll("#theme-seg .mode-tab"));
const fontSegTabs = Array.from(document.querySelectorAll("#font-seg .mode-tab"));

const actions = {
  newSession: () => newSessionEl.click(),
  searchSessions: () => wsSearchEl.click(),
  togglePane: () => setSidebar(shellEl.classList.contains("sidebar-collapsed")),
  toggleMonitor: () => setRightPanel(!shellEl.classList.contains("right-open")),
  openSettings: () => {
    applyI18n();
    memoryHintEl.textContent = memoryFilePath;
    settingsEl.hidden = false;
    settingsCloseEl.focus();
  },
};

let busy = false;
let modelChoices = [];
let modelValue = "";
let modelProvider = "";
let modelBaseUrl = "";
let setupPresetsList = [];
let setupProvider = "";
let currentSessionId = "";
let currentWorkspacePath = "";
let currentMode = "default";
let pendingConfirm = null;
let run = null;
let stepAssistant = null;
let stepReasoning = null;
let runTimerId = 0;
let treeLoaded = false;
let currentPlan = null;
let lastTodos = null;
const agents = new Map();
const subagentCards = new Map();
const toolRows = new Map();
const pendingWrites = new Map();
const resultFiles = new Map();
const usedTools = new Set();
const thinkBlocks = new Set();
const answerBlocks = new Set();

const SIDEBAR_KEY = "altiora.sidebar";
const RIGHT_KEY = "altiora.rightPanel";
const THEME_KEY = "altiora.theme";
const LANG_KEY = "altiora.lang";
const FONT_KEY = "altiora.font";
const PINS_KEY = "altiora.pins";

function pinnedIds() {
  try {
    const raw = JSON.parse(localStorage.getItem(PINS_KEY) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.filter((id) => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}
function togglePin(id) {
  const pins = pinnedIds();
  if (pins.has(id)) pins.delete(id);
  else pins.add(id);
  localStorage.setItem(PINS_KEY, JSON.stringify([...pins]));
  void refreshSessions();
}

/* ---------- i18n ---------- */
let lang = localStorage.getItem(LANG_KEY) === "en" ? "en" : "zh";

function t(key, vars) {
  let s = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
  if (vars !== undefined) {
    for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  }
  return s;
}

function applyI18n() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll("[data-i18n-title]")) el.title = t(el.dataset.i18nTitle);
  for (const el of document.querySelectorAll("[data-i18n-aria]")) el.setAttribute("aria-label", t(el.dataset.i18nAria));
  for (const el of document.querySelectorAll("[data-i18n-placeholder]")) el.placeholder = t(el.dataset.i18nPlaceholder);
  applyModeUI(currentMode);
  for (const tab of langTabs) tab.classList.toggle("active", tab.dataset.lang === lang);
  const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  for (const tab of themeSegTabs) tab.classList.toggle("active", tab.dataset.themeChoice === theme);
  const font = document.documentElement.dataset.font === "serif" ? "serif" : "sans";
  for (const tab of fontSegTabs) tab.classList.toggle("active", tab.dataset.fontChoice === font);
  if (!wsDialogEl.hidden) syncWsDialog();
  renderTools();
  renderAgents();
  renderPlanView();
  if (!schedPaneTplEl.hidden) renderTemplates();
  if (!schedTplEl.hidden) syncTemplateDialog();
  for (const b of thinkBlocks) {
    if (b.details.open && b.text === "") b.label.textContent = t("think.thinking");
    else if (b.details.open) b.label.textContent = t("think.thinkingChars", { n: b.text.length.toLocaleString() });
    else b.label.textContent = t("think.thoughtChars", { n: b.text.length.toLocaleString() });
  }
  for (const a of answerBlocks) renderMarkdown(a.text, a.body);
}

function setLang(next) {
  lang = next === "en" ? "en" : "zh";
  localStorage.setItem(LANG_KEY, lang);
  applyI18n();
  void refreshState();
  void refreshSessions();
  if (treeLoaded) void loadTree();
}

/* ---------- theme + font ---------- */
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  void api.setTitlebarTheme(theme);
  for (const tab of themeSegTabs) tab.classList.toggle("active", tab.dataset.themeChoice === theme);
}
function applyFont(font) {
  const choice = font === "serif" ? "serif" : "sans";
  document.documentElement.dataset.font = choice;
  localStorage.setItem(FONT_KEY, choice);
  for (const tab of fontSegTabs) tab.classList.toggle("active", tab.dataset.fontChoice === choice);
}
applyTheme(localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light");
applyFont(localStorage.getItem(FONT_KEY) === "sans" ? "sans" : "serif");
toggleThemeEl.addEventListener("click", () => {
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
});
appMenuEl.addEventListener("click", () => {
  openMenu(appMenuEl, [
    { label: t("info.skills.title"), onSelect: () => void openCatalog("skills") },
    { label: t("info.connections.title"), onSelect: () => void openCatalog("connections") },
    { gap: true },
    { label: t("settings.title"), onSelect: () => actions.openSettings() },
    { gap: true },
    { label: t("app.about"), onSelect: () => showInfo(t("app.about"), [t("app.about.name"), t("app.about.version", { version: appVersion === "" ? "-" : appVersion }), t("app.about.desc")]) },
  ]);
});

/* ---------- settings ---------- */
settingsCloseEl.addEventListener("click", () => { settingsEl.hidden = true; });
settingsEl.addEventListener("click", (e) => { if (e.target === settingsEl) settingsEl.hidden = true; });
for (const tab of langTabs) tab.addEventListener("click", () => setLang(tab.dataset.lang));
for (const tab of themeSegTabs) tab.addEventListener("click", () => applyTheme(tab.dataset.themeChoice));
for (const tab of fontSegTabs) tab.addEventListener("click", () => applyFont(tab.dataset.fontChoice));
memoryExportEl.addEventListener("click", async () => {
  const r = await api.memoryExport();
  if (r.canceled) return;
  memoryHintEl.textContent = r.ok ? t("memory.exported", { path: r.path }) : r.message === "no global memory yet" ? t("memory.none") : r.message;
});
memoryImportEl.addEventListener("click", async () => {
  const r = await api.memoryImport();
  if (r.canceled) return;
  memoryHintEl.textContent = r.ok ? t("memory.imported", { bytes: r.bytes, backup: r.backupPath ?? "-" }) : r.message;
});

/* ---------- panels ---------- */
let peekTimer = 0;
function setSidebar(open) {
  if (open) setRightPanel(false);
  shellEl.classList.toggle("sidebar-collapsed", !open);
  const key = open ? "pane.hide" : "pane.show";
  toggleSidebarEl.dataset.i18nTitle = key;
  toggleSidebarEl.dataset.i18nAria = key;
  toggleSidebarEl.title = t(key);
  toggleSidebarEl.setAttribute("aria-label", toggleSidebarEl.title);
  toggleSidebarEl.setAttribute("aria-expanded", String(open));
  localStorage.setItem(SIDEBAR_KEY, open ? "open" : "collapsed");
  if (!open) setSearchOpen(false);
  if (open) clearPeek();
}
function setRightPanel(open) {
  if (open) {
    setToolsOpen(false);
    void loadTree();
  }
  shellEl.classList.toggle("right-open", open);
  toggleRightEl.classList.toggle("active", open);
  toggleRightEl.setAttribute("aria-expanded", String(open));
  const key = open ? "monitor.hide" : "monitor.show";
  toggleRightEl.title = t(key);
  toggleRightEl.setAttribute("aria-label", t(key));
  localStorage.setItem(RIGHT_KEY, open ? "open" : "closed");
}

/* ---------- tools panel ---------- */
const toggleToolsEl = $("#toggle-tools");
const toolsBodyEl = $("#tools-body");
const quickOpenEl = $("#quick-open");
const qoInputEl = $("#qo-input");
const qoListEl = $("#qo-list");
const qoCloseEl = $("#qo-close");
const TOOLS_KEY = "altiora.tools";
const TOOL_ICONS = {
  openFile: "M2 4.5h4l1.5 1.5H14v7H2z M8 7.5v3M6.5 9h3",
  folder: "M2 4.5h4l1.5 1.5H14v7H2z",
  newTask: "M8 3v10M3 8h10",
  monitor: "M1.7 2.7h12.6v10.6H1.7z M9.8 2.7v10.6",
  skills: "M8 1.8l1.8 4 4.4.5-3.3 3 1 4.4L8 11.4l-3.9 2.3 1-4.4-3.3-3 4.4-.5z",
  connections: "M8 2.4a5.6 5.6 0 100 11.2 5.6 5.6 0 000-11.2z M8 6a2 2 0 100 4 2 2 0 000-4z",
};
const TOOLS = [
  { key: "openFile", kbd: "Ctrl+Alt+E", run: () => void openQuickOpen() },
  { key: "folder", run: () => void api.openFolderAt(currentWorkspacePath) },
  { key: "newTask", kbd: "Ctrl+N", run: () => void doNewSession() },
  { key: "monitor", kbd: "Ctrl+Shift+S", run: () => { setToolsOpen(false); setRightPanel(true); } },
  { key: "skills", run: () => void openCatalog("skills") },
  { key: "connections", run: () => void openCatalog("connections") },
];
function renderTools() {
  toolsBodyEl.replaceChildren();
  for (const tool of TOOLS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tool-card";
    const ico = document.createElement("span");
    ico.className = "tool-card-ico";
    ico.setAttribute("aria-hidden", "true");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("fill", "none");
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", TOOL_ICONS[tool.key]);
    p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "1.3");
    p.setAttribute("stroke-linecap", "round");
    p.setAttribute("stroke-linejoin", "round");
    svg.append(p);
    ico.append(svg);
    const text = document.createElement("span");
    text.className = "tool-card-text";
    const ti = document.createElement("span");
    ti.className = "tool-card-title";
    ti.textContent = t(`tools.${tool.key}`);
    const sub = document.createElement("span");
    sub.className = "tool-card-sub";
    sub.textContent = t(`tools.${tool.key}.sub`);
    text.append(ti, sub);
    b.append(ico, text);
    if (tool.kbd !== undefined) {
      const k = document.createElement("span");
      k.className = "tool-kbd";
      k.textContent = tool.kbd;
      b.append(k);
    }
    b.addEventListener("click", tool.run);
    toolsBodyEl.append(b);
  }
}
function setToolsOpen(open) {
  if (open) setRightPanel(false);
  shellEl.classList.toggle("tools-open", open);
  toggleToolsEl.classList.toggle("active", open);
  toggleToolsEl.setAttribute("aria-expanded", String(open));
  const key = open ? "tools.hide" : "tools.show";
  toggleToolsEl.title = t(key);
  toggleToolsEl.setAttribute("aria-label", t(key));
  localStorage.setItem(TOOLS_KEY, open ? "open" : "closed");
}
toggleToolsEl.addEventListener("click", () => setToolsOpen(!shellEl.classList.contains("tools-open")));

/* ---------- resizable side panel ---------- */

const PANE_W_KEY = "altiora.paneWidth";
const PANE_MIN_W = 240;
const PANE_MAX_W = 560;

function paneMaxW() {
  return Math.min(PANE_MAX_W, Math.round(window.innerWidth * 0.6));
}
function clampPaneW(width) {
  return Math.max(PANE_MIN_W, Math.min(paneMaxW(), Math.round(width)));
}
function setPaneW(width) {
  shellEl.style.setProperty("--pane-w", `${clampPaneW(width)}px`);
}
const storedPaneW = Number.parseFloat(localStorage.getItem(PANE_W_KEY) ?? "");
if (Number.isFinite(storedPaneW)) setPaneW(storedPaneW);

let resizePane = null;
let resizeStartX = 0;
let resizeStartW = 0;
let resizeW = 0;

function resizablePaneEl() {
  if (shellEl.classList.contains("right-open")) return rightbarEl;
  if (shellEl.classList.contains("tools-open")) return toolsbarEl;
  return null;
}
function onPaneResizeMove(event) {
  if (resizePane === null) return;
  resizeW = clampPaneW(resizeStartW + resizeStartX - event.clientX);
  shellEl.style.setProperty("--pane-w", `${resizeW}px`);
}
function onPaneResizeEnd() {
  if (resizePane === null) return;
  resizePane = null;
  shellEl.classList.remove("resizing");
  window.removeEventListener("pointermove", onPaneResizeMove);
  window.removeEventListener("pointerup", onPaneResizeEnd);
  window.removeEventListener("pointercancel", onPaneResizeEnd);
  localStorage.setItem(PANE_W_KEY, String(resizeW));
}
paneResizerEl.addEventListener("pointerdown", (event) => {
  const pane = resizablePaneEl();
  if (pane === null || event.button !== 0) return;
  event.preventDefault();
  resizePane = pane;
  resizeStartX = event.clientX;
  resizeStartW = pane.getBoundingClientRect().width;
  resizeW = Math.round(resizeStartW);
  shellEl.classList.add("resizing");
  try {
    paneResizerEl.setPointerCapture(event.pointerId);
  } catch {
    // synthetic pointers in tests cannot be captured
  }
  window.addEventListener("pointermove", onPaneResizeMove);
  window.addEventListener("pointerup", onPaneResizeEnd);
  window.addEventListener("pointercancel", onPaneResizeEnd);
});

/* ---------- bottom terminal ---------- */

let terminalRunning = false;

function appendTerminal(text, cls) {
  if (text === "") return;
  const span = document.createElement("span");
  if (cls !== undefined) span.className = cls;
  span.textContent = text;
  terminalBodyEl.append(span);
  while (terminalBodyEl.textContent.length > 160000 && terminalBodyEl.firstChild !== null) {
    terminalBodyEl.firstChild.remove();
  }
  terminalBodyEl.scrollTop = terminalBodyEl.scrollHeight;
}

async function startTerminal() {
  terminalBodyEl.replaceChildren();
  terminalRunning = false;
  const result = await api.terminalStart(currentWorkspacePath === "" ? undefined : currentWorkspacePath);
  if (result?.ok !== true) {
    appendTerminal(`${t("terminal.startFailed")}\n`, "terminal-note");
    terminalInputEl.disabled = true;
    return;
  }
  terminalRunning = true;
  terminalInputEl.disabled = false;
  terminalPathEl.textContent = result.cwd;
  appendTerminal(`${result.shell} - ${result.cwd}\n`, "terminal-note");
  terminalInputEl.focus();
}

function setTerminalOpen(open) {
  terminalEl.hidden = !open;
  toggleTerminalEl.classList.toggle("active", open);
  toggleTerminalEl.setAttribute("aria-expanded", String(open));
  const key = open ? "terminal.hide" : "terminal.show";
  toggleTerminalEl.title = t(key);
  toggleTerminalEl.setAttribute("aria-label", t(key));
  if (!open) return;
  if (!terminalRunning) void startTerminal();
  else terminalInputEl.focus();
}

api.onTerminalData((chunk) => appendTerminal(chunk));
api.onTerminalExit((code) => {
  terminalRunning = false;
  terminalInputEl.disabled = true;
  appendTerminal(`\n[${t("terminal.exited")}${typeof code === "number" ? ` (${code})` : ""}]\n`, "terminal-note");
});
toggleTerminalEl.addEventListener("click", () => setTerminalOpen(terminalEl.hidden));
closeTerminalEl.addEventListener("click", () => setTerminalOpen(false));
terminalFormEl.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!terminalRunning) return;
  const line = terminalInputEl.value;
  if (line.trim() === "") return;
  appendTerminal(`PS> ${line}\n`, "terminal-echo");
  terminalInputEl.value = "";
  void api.terminalInput(line);
});
terminalInputEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    terminalFormEl.requestSubmit();
  }
});

let qoFiles = [];
async function openQuickOpen() {
  quickOpenEl.hidden = false;
  qoInputEl.value = "";
  qoListEl.replaceChildren();
  qoInputEl.focus();
  qoFiles = [];
  const skip = new Set(["node_modules", ".git", "dist", "core-dist", ".tmp-shot"]);
  const queue = [""];
  while (queue.length > 0 && qoFiles.length < 400) {
    const dir = queue.shift();
    const r = await api.listDir(dir);
    if (!r.ok) continue;
    for (const e of r.entries) {
      if (e.type === "dir") {
        if (!skip.has(e.name)) queue.push(e.path);
      } else {
        qoFiles.push(e.path);
      }
      if (qoFiles.length >= 400) break;
    }
  }
  renderQoList();
}
function renderQoList() {
  const f = qoInputEl.value.trim().toLowerCase();
  const hits = qoFiles.filter((p) => p.toLowerCase().includes(f)).slice(0, 80);
  qoListEl.replaceChildren();
  if (hits.length === 0) {
    const n = document.createElement("div");
    n.className = "qo-empty";
    n.textContent = t("tools.qoEmpty");
    qoListEl.append(n);
    return;
  }
  for (const p of hits) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "qo-row";
    b.textContent = p;
    b.title = p;
    b.addEventListener("click", () => { quickOpenEl.hidden = true; void openPreview(p); });
    qoListEl.append(b);
  }
}
function closeQuickOpen() { quickOpenEl.hidden = true; }
qoCloseEl.addEventListener("click", closeQuickOpen);
quickOpenEl.addEventListener("click", (e) => { if (e.target === quickOpenEl) closeQuickOpen(); });
qoInputEl.addEventListener("input", renderQoList);

setSidebar(localStorage.getItem(SIDEBAR_KEY) !== "collapsed");
if (localStorage.getItem(RIGHT_KEY) === "open") setRightPanel(true);
if (localStorage.getItem(TOOLS_KEY) === "open" && !shellEl.classList.contains("right-open")) setToolsOpen(true);

/* ---------- fullscreen edge reveal ---------- */
function clearPeek() {
  window.clearTimeout(peekTimer);
  leftEl.classList.remove("pane-peek");
}
function revealPane() {
  window.clearTimeout(peekTimer);
  leftEl.classList.add("pane-peek");
}
function schedulePeekHide() {
  window.clearTimeout(peekTimer);
  peekTimer = window.setTimeout(clearPeek, 350);
}
edgePaneEl.addEventListener("mouseenter", revealPane);
leftEl.addEventListener("mouseenter", () => window.clearTimeout(peekTimer));
leftEl.addEventListener("mouseleave", schedulePeekHide);
document.addEventListener("mousedown", (e) => {
  if (shellEl.classList.contains("fullscreen") && !leftEl.contains(e.target)) clearPeek();
});
api.onFullscreen((on) => {
  shellEl.classList.toggle("fullscreen", on);
  if (!on) clearPeek();
});

toggleSidebarEl.addEventListener("click", () => setSidebar(shellEl.classList.contains("sidebar-collapsed")));
toggleRightEl.addEventListener("click", () => setRightPanel(!shellEl.classList.contains("right-open")));

let folderAnimTimer = 0;
function bindSectionToggle(btn, section, project) {
  btn.addEventListener("click", () => {
    const collapsed = section.classList.toggle("collapsed");
    btn.setAttribute("aria-expanded", String(!collapsed));
    window.clearTimeout(folderAnimTimer);
    project.classList.remove("just-opened");
    if (!collapsed) {
      void project.offsetHeight;
      project.classList.add("just-opened");
      folderAnimTimer = window.setTimeout(() => project.classList.remove("just-opened"), 520);
    }
  });
}
bindSectionToggle(workspacesToggleEl, workspacesSectionEl, workspacesProjectEl);
function syncSearchControls() {
  const has = wsSearchInputEl.value !== "";
  wsSearchClearEl.hidden = !has;
  wsSearchEscEl.hidden = has;
}
function setSearchOpen(open) {
  wsSearchBoxEl.hidden = !open;
  wsSearchEl.classList.toggle("active", open);
  if (open) {
    syncSearchControls();
    wsSearchInputEl.focus();
    wsSearchInputEl.select();
    return;
  }
  sessionFilter = "";
  wsSearchInputEl.value = "";
  syncSearchControls();
  void refreshSessions();
}
wsSearchEl.addEventListener("click", () => {
  if (shellEl.classList.contains("sidebar-collapsed")) {
    setSidebar(true);
    setSearchOpen(true);
    return;
  }
  setSearchOpen(wsSearchBoxEl.hidden);
});
wsSearchInputEl.addEventListener("input", () => {
  sessionFilter = wsSearchInputEl.value.trim();
  syncSearchControls();
  void refreshSessions();
});
wsSearchInputEl.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  e.preventDefault();
  e.stopPropagation();
  setSearchOpen(false);
});
wsSearchClearEl.addEventListener("click", () => {
  wsSearchInputEl.value = "";
  sessionFilter = "";
  syncSearchControls();
  wsSearchInputEl.focus();
  void refreshSessions();
});
wsSortEl.addEventListener("click", (e) => {
  e.stopPropagation();
  sessionSort = sessionSort === "recent" ? "name" : "recent";
  void refreshSessions();
});

filesToggleEl.addEventListener("click", () => {
  const c = filesToggleEl.parentElement.classList.toggle("collapsed");
  filesToggleEl.setAttribute("aria-expanded", String(!c));
});
openFolderEl.addEventListener("click", () => void api.openFolder(""));

/* ---------- file type icons ---------- */
const EXT_COLORS = {
  png: "#38bdf8", jpg: "#38bdf8", jpeg: "#38bdf8", gif: "#38bdf8", webp: "#38bdf8", svg: "#38bdf8",
  md: "#8b5cf6", markdown: "#8b5cf6",
  ts: "#3178c6", js: "#eab308", mjs: "#eab308", cjs: "#eab308", tsx: "#3178c6", jsx: "#eab308",
  json: "#f59e0b", css: "#2f6bff", html: "#f97316",
  py: "#22c55e", rs: "#f97316", go: "#06b6d4",
};
function svgPathIcon(d) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "15");
  svg.setAttribute("height", "15");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", d);
  p.setAttribute("stroke", "currentColor");
  p.setAttribute("stroke-width", "1.3");
  p.setAttribute("stroke-linecap", "round");
  p.setAttribute("stroke-linejoin", "round");
  svg.append(p);
  return svg;
}
function fileIcon(name) {
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  const ico = document.createElement("span");
  ico.className = "file-ico";
  ico.style.color = EXT_COLORS[ext] ?? "#9aa0a6";
  ico.append(svgPathIcon("M4.2 2.6h4.6l3 3v7.8H4.2zM8.6 2.6v3h3"));
  return ico;
}

/* ---------- result files ---------- */
function addResultFile(path) {
  if (typeof path !== "string" || path === "" || resultFiles.has(path)) return;
  resultFiles.set(path, true);
  renderResultFiles();
}
function renderResultFiles() {
  resultFilesEl.replaceChildren();
  if (resultFiles.size === 0) {
    const m = document.createElement("div");
    m.className = "panel-muted";
    m.textContent = t("files.none");
    resultFilesEl.append(m);
    return;
  }
  for (const path of resultFiles.keys()) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "file-row";
    const name = document.createElement("span");
    name.className = "file-name";
    name.textContent = path;
    row.append(fileIcon(path), name);
    row.addEventListener("click", () => void openPreview(path));
    resultFilesEl.append(row);
  }
}
function resetResultFiles() {
  resultFiles.clear();
  renderResultFiles();
}

/* ---------- plan + agents ---------- */
const TLS = ["pending", "in_progress", "completed", "failed", "blocked"];

function planRow(status, label, note) {
  const item = document.createElement("div");
  item.className = `plan-item ${TLS.includes(status) ? status : "pending"}`;
  const marker = document.createElement("span");
  marker.className = "task-marker";
  const ico = document.createElement("span");
  ico.className = "plan-ico";
  ico.setAttribute("aria-hidden", "true");
  ico.append(marker);
  const text = document.createElement("span");
  text.className = "task-text";
  if (note === undefined) {
    text.textContent = label;
  } else {
    const title = document.createElement("div");
    title.className = "plan-step-title";
    title.textContent = label;
    const sub = document.createElement("div");
    sub.className = "plan-step-note";
    sub.textContent = note;
    text.append(title, sub);
  }
  item.append(ico, text);
  return item;
}

function renderPlanView() {
  planBodyEl.replaceChildren();
  if (currentPlan !== null) {
    const goal = document.createElement("div");
    goal.className = "plan-goal";
    goal.textContent = currentPlan.goal;
    const list = document.createElement("div");
    list.className = "plan-list";
    for (const step of currentPlan.steps) {
      const status = step.status === "done" ? "completed" : step.status;
      list.append(planRow(status, `${step.id}. ${step.title}`, step.instructions));
    }
    planBodyEl.append(goal, list);
    return;
  }
  const todos = typeof lastTodos === "object" && lastTodos !== null ? lastTodos.todos : undefined;
  const list = Array.isArray(todos) ? todos : [];
  if (list.length === 0) {
    const muted = document.createElement("div");
    muted.className = "panel-muted";
    muted.textContent = t("plan.empty");
    planBodyEl.append(muted);
    return;
  }
  const planList = document.createElement("div");
  planList.className = "plan-list";
  for (const todo of list) {
    if (typeof todo !== "object" || todo === null) continue;
    planList.append(planRow(todo.status ?? "pending", String(todo.content ?? "")));
  }
  planBodyEl.append(planList);
}

function renderTodos(input) {
  lastTodos = input;
  renderPlanView();
}

function resetPlan() {
  currentPlan = null;
  lastTodos = null;
  renderPlanView();
}

function agentStatus(status, stopReason) {
  if (status === "running") return t("agent.running");
  if (status === "completed") return t("agent.completed");
  return t("agent.stopped", { reason: stopReason ?? status });
}

function renderAgents() {
  agentsBodyEl.replaceChildren();
  if (agents.size === 0) {
    const muted = document.createElement("div");
    muted.className = "panel-muted";
    muted.textContent = t("agents.none");
    agentsBodyEl.append(muted);
    return;
  }
  for (const agent of agents.values()) {
    const item = document.createElement("div");
    item.className = `agent-item ${agent.status}`;
    const ico = document.createElement("span");
    ico.className = "row-ico";
    ico.setAttribute("aria-hidden", "true");
    ico.append(svgPathIcon("M3.2 5h9.6a1.6 1.6 0 0 1 1.6 1.6v4.8a1.6 1.6 0 0 1-1.6 1.6H3.2a1.6 1.6 0 0 1-1.6-1.6V6.6A1.6 1.6 0 0 1 3.2 5ZM8 2.6v2.4M5.6 8.6v.8M10.4 8.6v.8"));
    const main = document.createElement("div");
    main.className = "agent-main";
    const line = document.createElement("div");
    line.className = "agent-line";
    const type = document.createElement("span");
    type.className = "agent-type";
    type.textContent = agent.type;
    const status = document.createElement("span");
    status.className = "agent-status";
    status.textContent = agentStatus(agent.status, agent.stopReason);
    line.append(type, status);
    const desc = document.createElement("div");
    desc.className = "agent-desc";
    desc.textContent = agent.description;
    desc.title = agent.description;
    main.append(line, desc);
    item.append(ico, main);
    agentsBodyEl.append(item);
  }
}

function resetAgents() {
  agents.clear();
  subagentCards.clear();
  renderAgents();
}

/* ---------- skills chips ---------- */
function addUsedTool(name) {
  if (usedTools.has(name)) return;
  usedTools.add(name);
  const chip = document.createElement("span");
  chip.className = "skill-chip";
  chip.textContent = name;
  skillChipsEl.append(chip);
}
function resetUsedTools() {
  usedTools.clear();
  skillChipsEl.replaceChildren();
}

/* ---------- file tree ---------- */
function treeNote(text) {
  const n = document.createElement("div");
  n.className = "tree-note";
  n.textContent = text;
  return n;
}
async function loadTree() {
  treeLoaded = true;
  treeEl.replaceChildren(treeNote(t("tree.loading")));
  const result = await api.listDir("");
  treeEl.replaceChildren();
  if (!result.ok) return treeEl.append(treeNote(result.message));
  if (result.entries.length === 0) return treeEl.append(treeNote(t("tree.emptyWorkspace")));
  renderEntries(treeEl, result.entries, 0);
}
function renderEntries(container, entries, depth) {
  for (const entry of entries) {
    const item = document.createElement("div");
    const row = document.createElement("button");
    row.type = "button";
    row.className = `tree-row ${entry.type}`;
    row.style.paddingLeft = `${6 + depth * 12}px`;
    const marker = document.createElement("span");
    marker.className = entry.type === "dir" ? "chevron" : "file-dot";
    if (entry.type === "dir") marker.textContent = "▸";
    const label = document.createElement("span");
    label.className = "tree-label";
    label.textContent = entry.name;
    row.append(marker, label);
    const children = document.createElement("div");
    children.hidden = true;
    item.append(row, children);
    container.append(item);
    if (entry.type === "file") {
      row.addEventListener("click", () => void openPreview(entry.path));
      continue;
    }
    row.addEventListener("click", async () => {
      if (children.dataset.loaded !== "1") {
        const r = await api.listDir(entry.path);
        children.replaceChildren();
        if (!r.ok) children.append(treeNote(r.message));
        else if (r.entries.length === 0) children.append(treeNote(t("tree.empty")));
        else renderEntries(children, r.entries, depth + 1);
        children.dataset.loaded = "1";
      }
      children.hidden = !children.hidden;
      marker.textContent = children.hidden ? "▸" : "▾";
    });
  }
}
async function openPreview(path) {
  const r = await api.readFile(path);
  previewPathEl.textContent = path;
  previewBodyEl.textContent = r.ok ? r.content : r.message;
  previewEl.hidden = false;
  previewCloseEl.focus();
}
function closePreview() { previewEl.hidden = true; }
previewCloseEl.addEventListener("click", closePreview);
previewEl.addEventListener("click", (e) => { if (e.target === previewEl) closePreview(); });

/* ---------- stream ---------- */
function stream() {
  let el = messagesEl.querySelector(".stream");
  if (el === null) {
    messagesEl.querySelector(".empty")?.remove();
    el = document.createElement("div");
    el.className = "stream";
    messagesEl.append(el);
  }
  return el;
}
function scrollDown() { messagesEl.scrollTop = messagesEl.scrollHeight; }
function setHome(on) {
  const was = shellEl.classList.contains("home");
  if (was && !on) {
    const first = composerEl.getBoundingClientRect().top;
    shellEl.classList.remove("home");
    const last = composerEl.getBoundingClientRect().top;
    const dy = first - last;
    if (dy !== 0) {
      composerEl.style.transition = "none";
      composerEl.style.transform = `translateY(${dy}px)`;
      void composerEl.offsetHeight;
      composerEl.style.transition = "transform 320ms cubic-bezier(0.22, 0.8, 0.36, 1)";
      composerEl.style.transform = "";
      window.setTimeout(() => { composerEl.style.transition = ""; }, 360);
    }
  } else {
    shellEl.classList.toggle("home", on);
  }
}
function restoreEmpty() {
  messagesEl.replaceChildren();
  const empty = document.createElement("div");
  empty.className = "empty";
  const hero = document.createElement("div"); hero.className = "home-hero";
  const mark = document.createElement("span"); mark.className = "home-mark"; mark.setAttribute("aria-hidden", "true");
  mark.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="7" fill="url(#homeGradDyn)"/><path d="M13.1 17.2l3.8-5.8 3.9 5.8z" fill="#fff"/><path d="M4.2 17.2l6-10.3 6 10.3z" fill="#fff"/><defs><linearGradient id="homeGradDyn" x1="12" y1="0" x2="12" y2="24" gradientUnits="userSpaceOnUse"><stop stop-color="#16a36a"/><stop offset="1" stop-color="#0d7a4d"/></linearGradient></defs></svg>';
  const slogan = document.createElement("h1"); slogan.className = "home-slogan"; slogan.textContent = t("home.slogan");
  hero.append(mark, slogan);
  const sub = document.createElement("p"); sub.className = "home-sub"; sub.textContent = t("home.sub");
  empty.append(hero, sub);
  messagesEl.append(empty);
  setHome(true);
}
function addUser(text) {
  const b = document.createElement("div"); b.className = "msg user"; b.textContent = text;
  stream().append(b); scrollDown();
}
function addNotice(text, kind = "") {
  const n = document.createElement("div"); n.className = `notice ${kind}`.trim();
  n.textContent = text; n.title = text; stream().append(n); scrollDown();
}

/* ---------- markdown ---------- */
function inlineMarkdown(text, parent) {
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > last) parent.append(document.createTextNode(text.slice(last, m.index)));
    const tk = m[0];
    if (tk.startsWith("`")) { const c = document.createElement("code"); c.textContent = tk.slice(1, -1); parent.append(c); }
    else if (tk.startsWith("**")) { const s = document.createElement("strong"); s.textContent = tk.slice(2, -2); parent.append(s); }
    else if (tk.startsWith("*")) { const s = document.createElement("em"); s.textContent = tk.slice(1, -1); parent.append(s); }
    else { const a = document.createElement("a"); a.textContent = tk.slice(1, tk.indexOf("]")); a.title = tk.slice(tk.indexOf("(") + 1, -1); parent.append(a); }
    last = m.index + tk.length;
  }
  if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
}
function renderMarkdown(text, container) {
  container.replaceChildren();
  const lines = text.split("\n");
  let para = [], list = null, code = null;
  const flushP = () => { if (para.length) { const p = document.createElement("p"); inlineMarkdown(para.join(" "), p); container.append(p); para = []; } };
  const flushL = () => { if (list) container.append(list); list = null; };
  for (const line of lines) {
    if (code !== null) {
      if (line.startsWith("```")) code = null;
      else code.textContent += `${line}\n`;
      continue;
    }
    if (line.startsWith("```")) {
      flushP(); flushL();
      const pre = document.createElement("pre"); const inner = document.createElement("code");
      pre.append(inner); container.append(pre); code = inner; continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) { flushP(); flushL(); const el = document.createElement(`h${h[1].length}`); inlineMarkdown(h[2], el); container.append(el); continue; }
    const b = /^\s*[-*]\s+(.*)$/.exec(line);
    const n = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (b || n) {
      flushP();
      if (list === null || list.tagName !== (b ? "UL" : "OL")) { flushL(); list = document.createElement(b ? "ul" : "ol"); }
      const li = document.createElement("li"); inlineMarkdown((b ?? n)[1], li); list.append(li); continue;
    }
    if (line.trim() === "") { flushP(); flushL(); continue; }
    flushL(); para.push(line);
  }
  flushP(); flushL();
}

/* ---------- run timeline ---------- */
function formatDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60), s = total % 60;
  return m > 0 ? t("dur.ms", { m, s }) : t("dur.s", { s });
}
function startRun() {
  const root = document.createElement("div"); root.className = "run";
  const head = document.createElement("button"); head.type = "button"; head.className = "run-head";
  const spinner = document.createElement("span"); spinner.className = "spinner";
  const label = document.createElement("span"); label.className = "run-label"; label.textContent = t("run.running");
  const timer = document.createElement("span"); timer.className = "run-timer"; timer.textContent = formatDuration(0);
  const chev = document.createElement("span"); chev.className = "chev"; chev.textContent = "▾";
  head.append(spinner, label, timer, chev);
  const body = document.createElement("div"); body.className = "run-body";
  root.append(head, body); stream().append(root);
  const startedAt = Date.now();
  runTimerId = window.setInterval(() => { timer.textContent = formatDuration(Date.now() - startedAt); }, 1000);
  head.addEventListener("click", () => root.classList.toggle("collapsed"));
  run = { root, head, body, label, timer, startedAt };
  stepAssistant = null; stepReasoning = null; scrollDown();
}
function endRun(text, failed) {
  if (run === null) return;
  window.clearInterval(runTimerId);
  run.head.classList.add("done");
  run.label.textContent = text;
  run.timer.textContent = formatDuration(Date.now() - run.startedAt);
  if (failed) run.label.style.color = "var(--danger)";
  collapseReasoning(stepReasoning);
  run = null; stepAssistant = null; stepReasoning = null;
}
function runBody() { if (run === null) startRun(); return run.body; }
function addReasoningBlock(open) {
  const d = document.createElement("details"); d.className = "think";
  const s = document.createElement("summary");
  const chev = document.createElement("span"); chev.className = "chev"; chev.textContent = "▸";
  const label = document.createElement("span"); label.textContent = t("think.thinking");
  s.append(chev, label);
  const body = document.createElement("div"); body.className = "think-body";
  d.append(s, body); runBody().append(d);
  const block = { details: d, label, body, text: "", touched: false };
  thinkBlocks.add(block);
  s.addEventListener("click", () => { block.touched = true; });
  d.open = open; scrollDown();
  return block;
}
function setReasoningText(block, text) {
  block.text = text; block.body.textContent = text;
  block.label.textContent = t("think.thinkingChars", { n: text.length.toLocaleString() });
  if (block.details.open) block.body.scrollTop = block.body.scrollHeight;
}
function collapseReasoning(block) {
  if (block !== null && !block.touched) {
    block.details.open = false;
    block.label.textContent = t("think.thoughtChars", { n: block.text.length.toLocaleString() });
  }
}
function currentAssistant() {
  if (stepAssistant === null) {
    const body = document.createElement("div"); body.className = "answer";
    runBody().append(body); stepAssistant = { body, text: "" };
    answerBlocks.add(stepAssistant);
  }
  return stepAssistant;
}
function summarizeInput(input) {
  if (typeof input === "object" && input !== null) {
    for (const k of ["path", "command", "pattern", "query", "url"]) {
      const v = input[k];
      if (typeof v === "string" && v !== "") return v;
    }
  }
  return "";
}
const WRITE_TOOLS = new Set(["write", "edit", "apply_patch"]);
function addToolRow(name, input) {
  const d = document.createElement("details"); d.className = "tool-row running";
  const s = document.createElement("summary");
  const dot = document.createElement("span"); dot.className = "tool-dot";
  const chev = document.createElement("span"); chev.className = "chev"; chev.textContent = "▸";
  const label = document.createElement("span"); label.className = "tool-label";
  const verbKey = `verb.${name}`;
  const verb = document.createElement("b"); verb.textContent = STRINGS[lang][verbKey] ?? STRINGS.en[verbKey] ?? name;
  const rest = summarizeInput(input);
  label.append(verb);
  if (rest !== "") label.append(document.createTextNode(` ${rest}`));
  s.append(dot, label, chev);
  const output = document.createElement("div"); output.className = "tool-output"; output.textContent = t("tool.running");
  d.append(s, output); runBody().append(d); scrollDown();
  return { details: d, output, label };
}

function addSubagentCard(event) {
  const d = document.createElement("details"); d.className = "subagent-row running";
  const s = document.createElement("summary");
  const dot = document.createElement("span"); dot.className = "tool-dot";
  const label = document.createElement("span"); label.className = "tool-label";
  const type = document.createElement("b"); type.textContent = event.subagentType;
  label.append(type, document.createTextNode(` ${event.description}`));
  const status = document.createElement("span"); status.className = "agent-status";
  status.textContent = t("agent.running");
  s.append(dot, label, status);
  const output = document.createElement("div"); output.className = "tool-output";
  output.textContent = t("tool.running");
  d.append(s, output);
  runBody().append(d);
  subagentCards.set(event.id, { details: d, status, output, lines: [] });
  scrollDown();
}

/* ---------- events ---------- */
function handleEvent(event) {
  if (event.type === "step-start") { stepAssistant = null; stepReasoning = null; return; }
  if (event.type === "reasoning-delta") {
    if (stepReasoning === null) stepReasoning = addReasoningBlock(true);
    setReasoningText(stepReasoning, stepReasoning.text + event.text); scrollDown(); return;
  }
  if (event.type === "text-delta") {
    collapseReasoning(stepReasoning);
    const a = currentAssistant(); a.text += event.text; renderMarkdown(a.text, a.body); scrollDown(); return;
  }
  if (event.type === "tool-call") {
    collapseReasoning(stepReasoning);
    addUsedTool(event.name);
    if (event.name === "todo_write") renderTodos(event.input);
    if (WRITE_TOOLS.has(event.name)) {
      const p = typeof event.input === "object" && event.input !== null ? event.input.path : undefined;
      if (typeof p === "string") pendingWrites.set(event.id, p);
    }
    toolRows.set(event.id, addToolRow(event.name, event.input));
    return;
  }
  if (event.type === "tool-result") {
    const writePath = pendingWrites.get(event.id);
    if (writePath !== undefined) {
      pendingWrites.delete(event.id);
      if (!event.denied && !event.isError) addResultFile(writePath);
    }
    const row = toolRows.get(event.id);
    const first = event.output.split("\n")[0] ?? "";
    const target = row ?? addToolRow(event.name, null);
    target.details.classList.remove("running");
    target.details.classList.add(event.denied ? "denied" : event.isError ? "error" : "ok");
    target.output.textContent = event.output === "" ? t("tool.noOutput") : event.output;
    if (event.denied) target.label.append(document.createTextNode(` · ${t("tool.denied")}`));
    else if (first !== "" && event.isError) target.label.append(document.createTextNode(` · ${first.slice(0, 80)}`));
    if (typeof event.durationMs === "number") {
      target.label.append(document.createTextNode(` · ${(event.durationMs / 1000).toFixed(1)}s`));
    }
    scheduleGitRefresh();
    return;
  }
  if (event.type === "step-end") { collapseReasoning(stepReasoning); return; }
  if (event.type === "context-mask") {
    addNotice(t("notice.masked", { n: event.maskedCount, before: event.tokensBefore, after: event.tokensAfter }));
    return;
  }
  if (event.type === "compaction") { addNotice(t("notice.compaction", { before: event.tokensBefore, after: event.tokensAfter })); return; }
  if (event.type === "subagent-start") {
    agents.set(event.id, { id: event.id, type: event.subagentType, description: event.description, status: "running" });
    renderAgents();
    addSubagentCard(event);
    addNotice(t("notice.subagent", { type: event.subagentType }));
    return;
  }
  if (event.type === "subagent-end") {
    const agent = agents.get(event.id);
    if (agent !== undefined) {
      agent.status = event.stopReason;
      agent.stopReason = event.stopReason;
      renderAgents();
    }
    const card = subagentCards.get(event.id);
    if (card !== undefined) {
      card.details.classList.remove("running");
      card.details.classList.add(event.stopReason === "completed" ? "ok" : "error");
      card.status.textContent = agentStatus("stopped", event.stopReason);
      if (event.stopReason === "completed") card.status.textContent = t("agent.completed");
    }
    return;
  }
  if (event.type === "plan") {
    currentPlan = event.plan;
    renderPlanView();
    addNotice(t("notice.plan", { n: event.plan.steps.length, goal: event.plan.goal }));
    return;
  }
  if (event.type === "plan-step") {
    if (currentPlan !== null) {
      for (const step of currentPlan.steps) {
        if (step.id === event.stepId) step.status = event.status;
      }
      renderPlanView();
    }
  }
}
function handleFinish(payload) {
  const failed = payload.stopReason !== "completed";
  endRun(failed ? t("run.stopped", { reason: payload.stopReason }) : t("run.completed"), failed);
  setBusy(false);
  if (shellEl.classList.contains("right-open")) void loadTree();
  void refreshState();
  void refreshSessions();
  void refreshGit();
}
function handleError(payload) {
  endRun(t("run.failed"), true); setBusy(false);
  if (payload.message !== "request aborted") addNotice(payload.message, "error");
  void refreshSessions();
}

/* ---------- approvals ---------- */
function closeConfirm(approved) {
  if (pendingConfirm === null) return;
  const req = pendingConfirm; pendingConfirm = null; modalEl.hidden = true;
  void api.respond(req.id, approved);
  addNotice(t(approved ? "notice.allowed" : "notice.denied", { tool: req.tool }), approved ? "" : "error");
}
function localizeReason(raw) {
  if (typeof raw !== "string" || raw === "") return raw;
  const unattended = "; unattended mode turns ask into deny";
  const autoRisk = "; auto mode asks for risky operations";
  let text = raw;
  let suffix = "";
  if (text.endsWith(unattended)) { text = text.slice(0, -unattended.length); suffix = "; " + t("reason.unattended"); }
  else if (text.endsWith(autoRisk)) { text = text.slice(0, -autoRisk.length); suffix = "; " + t("reason.auto"); }
  let head;
  if (text === "no matching rule") head = t("reason.noRule");
  else if (text === "read-only tool") head = t("reason.readOnly");
  else if (text === "plan mode blocks writes") head = t("reason.planBlocks");
  else if (text.endsWith(" mode")) head = t("reason.mode", { mode: text.slice(0, -5) });
  else {
    const rule = /^(allow|ask|deny) by rule (.+)$/.exec(text);
    head = rule ? t("reason.byRule", { effect: t(`effect.${rule[1]}`), rule: rule[2] }) : text;
  }
  return head + suffix;
}
function showConfirm(req) {
  pendingConfirm = req;
  modalTitleEl.textContent = t("allowTool", { tool: req.tool });
  modalBodyEl.replaceChildren();
  if (req.resources.length > 0) {
    const ul = document.createElement("ul");
    for (const r of req.resources) { const li = document.createElement("li"); li.textContent = r; ul.append(li); }
    modalBodyEl.append(ul);
  }
  const reason = document.createElement("div"); reason.className = "modal-reason"; reason.textContent = localizeReason(req.reason);
  modalBodyEl.append(reason);
  modalEl.hidden = false; approveEl.focus();
}
approveEl.addEventListener("click", () => closeConfirm(true));
denyEl.addEventListener("click", () => closeConfirm(false));

/* ---------- info ---------- */
function showInfo(title, lines) {
  infoTitleEl.textContent = title; infoBodyEl.replaceChildren();
  for (const l of lines) { const p = document.createElement("p"); p.textContent = l; infoBodyEl.append(p); }
  infoEl.hidden = false; infoCloseEl.focus();
}
function renderSetupPresets() {
  setupPresetsEl.replaceChildren();
  for (const preset of setupPresetsList) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `setup-preset${preset.id === setupProvider ? " active" : ""}`;
    const name = document.createElement("span");
    name.className = "setup-preset-name";
    name.textContent = preset.displayName;
    const meta = document.createElement("span");
    meta.className = "setup-preset-meta";
    meta.textContent = preset.requiresApiKey ? preset.apiKeyEnv : t("setup.optionalKey");
    button.append(name, meta);
    button.addEventListener("click", () => {
      setupProvider = preset.id;
      renderSetupPresets();
      updateSetupHint();
    });
    setupPresetsEl.append(button);
  }
}
function renderSetupModelOptions() {
  setupModelOptionsEl.replaceChildren();
  const preset = setupPresetsList.find((entry) => entry.id === setupProvider);
  const models = preset === undefined || !Array.isArray(preset.models) ? [] : preset.models;
  const selected = setupModelEl.value.trim();
  for (const model of models) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `setup-model-option${selected === model ? " active" : ""}`;
    button.textContent = model;
    button.addEventListener("click", () => {
      setupModelEl.value = model;
      renderSetupModelOptions();
    });
    setupModelOptionsEl.append(button);
  }
}
function updateSetupHint() {
  const preset = setupPresetsList.find((entry) => entry.id === setupProvider);
  if (preset === undefined) {
    setupHintEl.textContent = "";
    setupModelOptionsEl.replaceChildren();
    return;
  }
  const key = preset.requiresApiKey ? preset.apiKeyEnv : t("setup.optionalKey");
  setupHintEl.textContent = t("setup.hint", { kind: preset.kind, baseUrl: preset.baseUrl, key });
  const models = Array.isArray(preset.models) ? preset.models : [];
  setupModelEl.placeholder = models.length > 0 ? models[0] : t("setup.modelPlaceholder");
  renderSetupModelOptions();
}
async function openModelSetup() {
  if (busy) { addNotice(t("model.switchBusy"), "warn"); return; }
  const r = await api.modelPresets();
  if (r.ok !== true) { addNotice(r.message ?? "cannot load model presets", "error"); return; }
  setupPresetsList = Array.isArray(r.presets) ? r.presets : [];
  if (setupPresetsList.length === 0) return;
  setupProvider = setupPresetsList.some((preset) => preset.id === modelProvider)
    ? modelProvider
    : setupPresetsList[0].id;
  setupModelEl.value = modelValue;
  setupKeyEl.value = "";
  const preset = setupPresetsList.find((entry) => entry.id === setupProvider);
  const presetBase = preset === undefined ? "" : preset.baseUrl.replace(/\/+$/, "");
  setupBaseEl.value =
    modelBaseUrl !== "" && modelBaseUrl.replace(/\/+$/, "") !== presetBase ? modelBaseUrl : "";
  setupErrorEl.textContent = "";
  renderSetupPresets();
  updateSetupHint();
  setupEl.hidden = false;
  setupModelEl.focus();
}
function closeModelSetup() { setupEl.hidden = true; }
setupCancelEl.addEventListener("click", closeModelSetup);
setupModelEl.addEventListener("input", renderSetupModelOptions);
setupEl.addEventListener("click", (e) => { if (e.target === setupEl) closeModelSetup(); });
settingsModelEl.addEventListener("click", () => { settingsEl.hidden = true; void openModelSetup(); });
setupSaveEl.addEventListener("click", async () => {
  setupErrorEl.textContent = "";
  const model = setupModelEl.value.trim();
  if (model === "") { setupErrorEl.textContent = t("setup.errModel"); setupModelEl.focus(); return; }
  setupSaveEl.disabled = true;
  const r = await api.configureModel({
    provider: setupProvider,
    model,
    baseUrl: setupBaseEl.value.trim(),
    apiKey: setupKeyEl.value,
  });
  setupSaveEl.disabled = false;
  if (r.ok !== true) { setupErrorEl.textContent = r.message ?? t("setup.failed"); return; }
  setupNoticeShown = true;
  closeModelSetup();
  await refreshState();
  promptEl.disabled = false;
  sendEl.disabled = false;
  addNotice(t("setup.applied", { model: r.state.model }));
});
function catalogRow(kind, entry) {
  const row = document.createElement("div"); row.className = "catalog-row";
  const head = document.createElement("div"); head.className = "catalog-head";
  const name = document.createElement("span"); name.className = "catalog-name"; name.textContent = entry.name;
  const badge = document.createElement("span"); badge.className = "catalog-badge";
  badge.textContent = kind === "skills"
    ? t(`catalog.source.${entry.source}`)
    : t(entry.enabled ? "catalog.connections.enabled" : "catalog.connections.disabled");
  head.append(name, badge);
  row.append(head);
  if (kind === "skills") {
    const desc = document.createElement("div"); desc.className = "catalog-desc"; desc.textContent = entry.description;
    row.append(desc);
  }
  const meta = document.createElement("div"); meta.className = "catalog-meta";
  meta.textContent = kind === "skills"
    ? entry.path
    : `${entry.command} · ${t("catalog.connections.tools", { n: String(entry.toolCount) })}`;
  row.append(meta);
  if (entry.error !== undefined) {
    const error = document.createElement("div"); error.className = "catalog-error";
    error.textContent = t("catalog.connections.error", { message: entry.error });
    row.append(error);
  }
  return row;
}
async function openCatalog(kind) {
  const r = await api.catalog();
  if (r.ok !== true) { addNotice(r.message, "error"); return; }
  infoTitleEl.textContent = t(kind === "skills" ? "info.skills.title" : "info.connections.title");
  infoBodyEl.replaceChildren();
  const entries = kind === "skills" ? r.skills : r.connections;
  if (entries.length === 0) {
    const p = document.createElement("p");
    p.textContent = t(kind === "skills" ? "catalog.skills.empty" : "catalog.connections.empty");
    infoBodyEl.append(p);
  } else {
    const list = document.createElement("div"); list.className = "catalog-list";
    for (const entry of entries) list.append(catalogRow(kind, entry));
    infoBodyEl.append(list);
  }
  infoEl.hidden = false; infoCloseEl.focus();
}
infoCloseEl.addEventListener("click", () => { infoEl.hidden = true; });
infoEl.addEventListener("click", (e) => { if (e.target === infoEl) infoEl.hidden = true; });

/* ---------- schedules ---------- */
const schedulesEl = $("#schedules");
const schedListEl = $("#sched-list");
const schedCloseEl = $("#sched-close");
const schedAddEl = $("#sched-add");
const schedNameEl = $("#sched-name");
const schedCronEl = $("#sched-cron");
const schedPromptEl = $("#sched-prompt");
const schedAllowEl = $("#sched-allow");
const schedTabListEl = $("#sched-tab-list");
const schedTabTplEl = $("#sched-tab-tpl");
const schedPaneListEl = $("#sched-pane-list");
const schedPaneTplEl = $("#sched-pane-tpl");
const tplGridEl = $("#tpl-grid");
const schedTplEl = $("#sched-tpl");
const schedTplNameEl = $("#sched-tpl-name");
const schedTplDescEl = $("#sched-tpl-desc");
const schedTplPromptEl = $("#sched-tpl-prompt");
const schedTplCronEl = $("#sched-tpl-cron");
const schedTplAllowEl = $("#sched-tpl-allow");
const schedTplCadenceEl = $("#sched-tpl-cadence");
const schedTplCwdEl = $("#sched-tpl-cwd");
const schedTplCloseEl = $("#sched-tpl-close");
const schedTplCancelEl = $("#sched-tpl-cancel");
const schedTplCreateEl = $("#sched-tpl-create");

function setSchedulesTab(tab) {
  const tpl = tab === "templates";
  schedTabListEl.classList.toggle("active", !tpl);
  schedTabTplEl.classList.toggle("active", tpl);
  schedTabListEl.setAttribute("aria-selected", String(!tpl));
  schedTabTplEl.setAttribute("aria-selected", String(tpl));
  schedPaneListEl.hidden = tpl;
  schedPaneTplEl.hidden = !tpl;
  if (tpl) renderTemplates();
}

function clockIcon() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "11");
  svg.setAttribute("height", "11");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", "M8 2.6a5.4 5.4 0 100 10.8A5.4 5.4 0 008 2.6z M8 5.2V8l1.9 1.1");
  p.setAttribute("stroke", "currentColor");
  p.setAttribute("stroke-width", "1.3");
  p.setAttribute("stroke-linecap", "round");
  p.setAttribute("stroke-linejoin", "round");
  svg.append(p);
  return svg;
}

function renderTemplates() {
  tplGridEl.replaceChildren();
  for (const tpl of AUTOMATION_TEMPLATES) {
    const card = document.createElement("div");
    card.className = "tpl-card";
    const name = document.createElement("div");
    name.className = "tpl-card-name";
    name.textContent = t(`tpl.${tpl.key}.name`);
    const desc = document.createElement("p");
    desc.className = "tpl-card-desc";
    desc.textContent = t(`tpl.${tpl.key}.desc`);
    const foot = document.createElement("div");
    foot.className = "tpl-card-foot";
    const cadence = document.createElement("span");
    cadence.className = "tpl-cadence";
    cadence.append(clockIcon(), document.createTextNode(t("tpl.cadencePrefix") + t(`tpl.${tpl.key}.cadence`)));
    const use = document.createElement("button");
    use.type = "button";
    use.className = "tpl-use";
    use.textContent = t("tpl.use");
    use.addEventListener("click", () => openTemplateDialog(tpl));
    foot.append(cadence, use);
    card.append(name, desc, foot);
    tplGridEl.append(card);
  }
}

let activeTemplate = null;
function syncTemplateDialog() {
  if (activeTemplate === null) return;
  schedTplNameEl.textContent = t(`tpl.${activeTemplate.key}.name`);
  schedTplDescEl.textContent = t(`tpl.${activeTemplate.key}.desc`);
  schedTplCadenceEl.textContent = t("tpl.recommended", { cadence: t(`tpl.${activeTemplate.key}.cadence`) });
  const name = currentWorkspacePath.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  schedTplCwdEl.textContent = t("tpl.cwd", { name: name === undefined || name === "" ? t("composer.noWorkspace") : name });
}
function openTemplateDialog(tpl) {
  activeTemplate = tpl;
  schedTplPromptEl.value = t(`tpl.${tpl.key}.prompt`);
  schedTplCronEl.value = tpl.cron;
  schedTplAllowEl.value = tpl.allow.join(", ");
  syncTemplateDialog();
  schedTplEl.hidden = false;
  schedTplCloseEl.focus();
}
function closeTemplateDialog() {
  schedTplEl.hidden = true;
  activeTemplate = null;
}

function fmtTime(ms) {
  return new Date(ms).toLocaleString(lang === "zh" ? "zh-CN" : "en-US");
}
async function renderSchedules() {
  const entries = await api.schedules();
  schedListEl.replaceChildren();
  if (!Array.isArray(entries) || entries.length === 0) {
    const m = document.createElement("div");
    m.className = "panel-muted";
    m.textContent = t("sched.empty");
    schedListEl.append(m);
    return;
  }
  for (const entry of entries) {
    const row = document.createElement("div");
    row.className = `sched-row${entry.enabled ? "" : " off"}`;
    const info = document.createElement("div");
    info.className = "sched-info";
    const name = document.createElement("div");
    name.className = "sched-name";
    name.textContent = entry.name;
    const meta = document.createElement("div");
    meta.className = "sched-meta";
    const next = entry.nextRunAt ? t("sched.next", { time: fmtTime(entry.nextRunAt) }) : "";
    const last = entry.lastRunAt ? t("sched.last", { time: fmtTime(entry.lastRunAt), status: entry.lastStatus ?? "" }) : "";
    meta.textContent = `${entry.cron}  ${next}  ${last}`;
    info.append(name, meta);
    const actions = document.createElement("div");
    actions.className = "sched-actions";
    const run = document.createElement("button");
    run.type = "button";
    run.textContent = t("sched.run");
    run.addEventListener("click", async () => {
      run.textContent = t("sched.running");
      run.disabled = true;
      await api.runSchedule(entry.id);
      await renderSchedules();
    });
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.textContent = entry.enabled ? t("sched.disable") : t("sched.enable");
    toggle.addEventListener("click", async () => {
      await api.toggleSchedule(entry.id, !entry.enabled);
      await renderSchedules();
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = t("sched.remove");
    remove.addEventListener("click", async () => {
      await api.removeSchedule(entry.id);
      await renderSchedules();
    });
    actions.append(run, toggle, remove);
    row.append(info, actions);
    schedListEl.append(row);
  }
}
$("#nav-schedules").addEventListener("click", () => {
  setSchedulesTab("list");
  schedulesEl.hidden = false;
  void renderSchedules();
  schedCloseEl.focus();
});
schedCloseEl.addEventListener("click", () => { schedulesEl.hidden = true; });
schedulesEl.addEventListener("click", (e) => { if (e.target === schedulesEl) schedulesEl.hidden = true; });
schedTabListEl.addEventListener("click", () => setSchedulesTab("list"));
schedTabTplEl.addEventListener("click", () => setSchedulesTab("templates"));
schedTplCloseEl.addEventListener("click", closeTemplateDialog);
schedTplCancelEl.addEventListener("click", closeTemplateDialog);
schedTplEl.addEventListener("click", (e) => { if (e.target === schedTplEl) closeTemplateDialog(); });
schedTplCreateEl.addEventListener("click", async () => {
  if (activeTemplate === null) return;
  const allow = schedTplAllowEl.value.split(",").map((v) => v.trim()).filter((v) => v !== "");
  schedTplCreateEl.disabled = true;
  const result = await api.addSchedule({
    name: t(`tpl.${activeTemplate.key}.name`),
    cron: schedTplCronEl.value,
    prompt: schedTplPromptEl.value,
    allow,
  });
  schedTplCreateEl.disabled = false;
  if (!result.ok) {
    addNotice(result.message, "error");
    return;
  }
  closeTemplateDialog();
  setSchedulesTab("list");
  await renderSchedules();
});
schedAddEl.addEventListener("click", async () => {
  const allow = schedAllowEl.value.split(",").map((v) => v.trim()).filter((v) => v !== "");
  const result = await api.addSchedule({
    name: schedNameEl.value,
    cron: schedCronEl.value,
    prompt: schedPromptEl.value,
    allow,
  });
  if (result.ok) {
    schedNameEl.value = "";
    schedCronEl.value = "";
    schedPromptEl.value = "";
    schedAllowEl.value = "";
    await renderSchedules();
  } else {
    addNotice(result.message, "error");
  }
});

/* ---------- sessions ---------- */
function shortId(id) { return id.length > 12 ? id.slice(0, 12) : id; }
function sessionRow(s, pinned, homePath = "") {
  const b = document.createElement("div"); b.className = "session-item"; b.tabIndex = 0;
  b.setAttribute("role", "button");
  if (s.id === currentSessionId) b.classList.add("active");
  if (pinned) b.classList.add("pinned");
  const ti = document.createElement("span"); ti.className = "session-title-text";
  ti.textContent = s.title || t("session.fallback", { id: shortId(s.id) });
  const pin = document.createElement("span"); pin.className = "session-pin";
  pin.setAttribute("role", "button");
  pin.setAttribute("tabindex", "0");
  pin.title = t(pinned ? "ws.unpin" : "ws.pin");
  pin.textContent = "●";
  pin.addEventListener("click", (e) => { e.stopPropagation(); togglePin(s.id); });
  pin.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); togglePin(s.id); }
  });
  const actions = document.createElement("span"); actions.className = "row-actions";
  const menuBtn = document.createElement("button");
  menuBtn.type = "button";
  menuBtn.className = "row-action session-menu";
  menuBtn.title = t("menu");
  menuBtn.setAttribute("aria-label", menuBtn.title);
  menuBtn.textContent = "…";
  menuBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    openMenu(menuBtn, [
      { label: t("session.rename"), onSelect: () => startRename(s, ti) },
      { label: t(pinned ? "ws.unpin" : "ws.pin"), onSelect: () => togglePin(s.id) },
      { gap: true },
      { label: t("session.delete"), danger: true, onSelect: () => askDelete(s) },
    ]);
  });
  actions.append(menuBtn);
  b.append(ti, actions, pin);
  b.addEventListener("click", () => void openSessionIn(homePath, s.id));
  b.addEventListener("keydown", (e) => {
    if (e.target !== b) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void openSessionIn(homePath, s.id); }
  });
  return b;
}

function startRename(s, ti) {
  const input = document.createElement("input");
  input.type = "text";
  input.className = "session-rename-input";
  input.value = s.title || "";
  input.placeholder = t("session.renamePlaceholder");
  ti.replaceWith(input);
  input.focus();
  input.select();
  let saving = false;
  const finish = () => { input.replaceWith(ti); };
  input.addEventListener("keydown", async (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    if (saving) return;
    const value = input.value.trim();
    if (value === "") { finish(); return; }
    saving = true;
    const r = await api.renameSession(s.id, value);
    saving = false;
    if (!r.ok) { addNotice(r.message, "error"); finish(); return; }
    await refreshSessions();
  });
  input.addEventListener("blur", finish);
}

let pendingDelete = null;
function askDelete(s) {
  pendingDelete = s;
  deleteBodyEl.textContent = t("delete.body", { title: s.title || t("session.fallback", { id: shortId(s.id) }) });
  deleteConfirmEl.hidden = false;
  deleteCancelEl.focus();
}
function closeDeleteConfirm() {
  pendingDelete = null;
  deleteConfirmEl.hidden = true;
}
deleteCancelEl.addEventListener("click", closeDeleteConfirm);
deleteConfirmEl.addEventListener("click", (e) => { if (e.target === deleteConfirmEl) closeDeleteConfirm(); });
deleteConfirmBtnEl.addEventListener("click", async () => {
  const s = pendingDelete;
  closeDeleteConfirm();
  if (s === null) return;
  const r = await api.deleteSession(s.id);
  if (!r.ok) { addNotice(r.message, "error"); return; }
  if (pinnedIds().has(s.id)) togglePin(s.id);
  else await refreshSessions();
});

let lastCurrentList = [];
let setupNoticeShown = false;
async function refreshSessions() {
  const sessions = await api.sessions();
  pinnedEl.replaceChildren();

  const pins = pinnedIds();
  let list = sessions;
  if (sessionFilter !== "") {
    const f = sessionFilter.toLowerCase();
    list = list.filter((s) => (s.title || "").toLowerCase().includes(f));
  }
  if (sessionSort === "name") {
    list = [...list].sort((a, b) => (a.title || "").localeCompare(b.title || ""));
  } else {
    list = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
  }
  lastCurrentList = list;

  const pinnedList = list.filter((s) => pins.has(s.id));
  for (const s of pinnedList) pinnedEl.append(sessionRow(s, true));
  renderWorkspaces();
  pinnedSectionEl.hidden = pinnedEl.childElementCount === 0 && pinnedWorkspacesEl.childElementCount === 0;
}
async function openSessionIn(homePath, id) {
  if (busy) return;
  if (homePath !== "" && homePath !== currentWorkspacePath) {
    const r = await api.openWorkspace(homePath);
    if (!applyWorkspaceResult(r)) return;
    await refreshState();
  }
  await openSession(id);
}
function clearTimeline() {
  for (const b of thinkBlocks) b.details.remove();
  thinkBlocks.clear();
  for (const a of answerBlocks) a.body.remove();
  answerBlocks.clear();
}
function renderHistory(history) {
  clearTimeline();
  resetResultFiles();
  resetUsedTools();
  currentPlan = null;
  resetAgents();
  if (history.length === 0) { restoreEmpty(); renderPlanView(); return; }
  setHome(false);
  messagesEl.replaceChildren();
  const toolResults = new Map();
  const writeCalls = new Map();
  const toolUses = new Map();
  let lastTodos = null;
  for (const m of history) {
    if (m.role === "tool") toolResults.set(m.toolCallId, m);
    if (m.role === "assistant") {
      for (const p of m.content) {
        if (p.type !== "tool_use") continue;
        toolUses.set(p.id, p);
        if (p.name === "todo_write") lastTodos = p.input;
        if (WRITE_TOOLS.has(p.name)) {
          const path = typeof p.input === "object" && p.input !== null ? p.input.path : undefined;
          if (typeof path === "string") writeCalls.set(p.id, path);
        }
      }
    }
  }
  renderTodos(lastTodos);
  for (const m of history) {
    if (m.role === "user") { addUser(m.content); continue; }
    if (m.role === "assistant") {
      if (run === null) startRun();
      if (typeof m.reasoning === "string" && m.reasoning !== "") {
        const b = addReasoningBlock(false); setReasoningText(b, m.reasoning);
        b.label.textContent = t("think.thoughtChars", { n: m.reasoning.length.toLocaleString() });
      }
      for (const p of m.content) {
        if (p.type !== "tool_use") continue;
        addUsedTool(p.name);
        if (writeCalls.has(p.id)) {
          const result = toolResults.get(p.id);
          if (result !== undefined && !result.isError) addResultFile(writeCalls.get(p.id));
        }
      }
      const text = m.content.filter((p) => p.type === "text").map((p) => p.text).join("");
      if (text !== "") { const a = currentAssistant(); a.text = text; renderMarkdown(text, a.body); }
      stepAssistant = null; stepReasoning = null; continue;
    }
    if (m.role === "tool") {
      const use = toolUses.get(m.toolCallId);
      const row = addToolRow(use?.name ?? "tool", use?.input ?? null);
      row.details.classList.remove("running");
      row.details.classList.add(m.isError ? "error" : "ok");
      row.output.textContent = m.output; continue;
    }
    const summary = m.content.length > 160 ? `${m.content.slice(0, 160)}...` : m.content;
    addNotice(summary);
  }
  endRun(t("run.completed"), false); scrollDown();
}
async function openSession(id) {
  if (busy) return;
  const r = await api.openSession(id);
  if (!r.ok) { addNotice(r.message, "error"); return; }
  currentSessionId = r.sessionId;
  sessionTitleEl.textContent = typeof r.title === "string" && r.title !== "" ? r.title : t("session.new");
  toolRows.clear(); renderHistory(r.history);
  clearPeek();
  await refreshSessions();
}

/* ---------- mode ---------- */
function applyModeUI(mode) {
  currentMode = mode;
  modeChipLabelEl.textContent = t(`mode.${mode}`);
  modeChipEl.classList.remove("mode-default", "mode-plan", "mode-unattended", "mode-auto", "mode-full");
  modeChipEl.classList.add(`mode-${mode}`);
}
async function setMode(mode) {
  const r = await api.setMode(mode);
  if (r.ok) applyModeUI(mode);
  else addNotice(r.message, "error");
}
const MODE_ITEMS = [
  {
    mode: "default",
    icon: "M8 2.2l4.8 1.9v4.1c0 2.8-2 4.8-4.8 5.6-2.8-.8-4.8-2.8-4.8-5.6V4.1z M6 8.1l1.3 1.3 2.8-2.9",
  },
  {
    mode: "plan",
    icon: "M4 2.6h5.2L12.4 5.8v7.6H4z M9.2 2.6v3.2h3.2 M6 8.2h4.2 M6 10.6h3",
  },
  {
    mode: "auto",
    icon: "M9 2.4a6.6 6.6 0 1 0 0 13.2 6.6 6.6 0 0 0 0-13.2z M6 9.2l2 2 4-4.2",
  },
  {
    mode: "full",
    icon: "M9 2.4a6.6 6.6 0 1 0 0 13.2 6.6 6.6 0 0 0 0-13.2z M9 5.6v4.2 M9 12.2v.4",
  },
];
modeChipEl.addEventListener("click", () => {
  openMenu(modeChipEl, MODE_ITEMS.map(({ mode, icon }) => ({
    label: t(`mode.${mode}`),
    desc: t(`mode.${mode}.desc`),
    icon,
    danger: mode === "full",
    radio: true,
    checked: currentMode === mode,
    onSelect: () => void setMode(mode),
  })), { wide: true });
});

/* ---------- work mode ---------- */
const WORK_MODES = ["main", "research", "modeling"];
const WORK_MODE_KEY = "altiora.workMode";
let currentWorkMode = "main";
const workModeButtons = [...document.querySelectorAll("#work-mode-seg [data-work-mode]")];
const envWorkModeEl = $("#env-workmode");
function applyWorkModeUI(mode) {
  currentWorkMode = mode;
  const label = t(`workMode.${mode}`);
  for (const b of workModeButtons) {
    const on = b.dataset.workMode === mode;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  }
  envWorkModeEl.textContent = label;
}
async function setWorkMode(mode) {
  const r = await api.setWorkMode(mode);
  if (!r.ok) { addNotice(r.message, "error"); return; }
  localStorage.setItem(WORK_MODE_KEY, mode);
  applyWorkModeUI(mode);
}
for (const b of workModeButtons) {
  b.addEventListener("click", () => void setWorkMode(b.dataset.workMode));
}

/* ---------- state ---------- */
let gitRefreshTimer = 0;
function scheduleGitRefresh() {
  window.clearTimeout(gitRefreshTimer);
  gitRefreshTimer = window.setTimeout(() => void refreshGit(), 700);
}
async function refreshGit() {
  if (typeof api.gitStatus !== "function") return;
  let r;
  try {
    r = await api.gitStatus();
  } catch {
    r = undefined;
  }
  const status = r !== undefined && r.ok === true ? r.status : undefined;
  if (status === undefined || status.repo !== true) {
    gitBranchEl.textContent = t("git.noRepo");
    gitBranchEl.classList.add("muted");
    gitBranchEl.title = "";
    gitChangesEl.textContent = "—";
    gitChangesEl.classList.add("muted");
    return;
  }
  gitBranchEl.classList.remove("muted");
  gitBranchEl.replaceChildren(document.createTextNode(status.branch));
  gitBranchEl.title = status.detached ? "detached HEAD" : status.branch;
  const arrows = [];
  if (status.ahead > 0) arrows.push(`↑${status.ahead}`);
  if (status.behind > 0) arrows.push(`↓${status.behind}`);
  if (arrows.length > 0) {
    const track = document.createElement("span");
    track.className = "git-track";
    track.textContent = arrows.join(" ");
    gitBranchEl.append(track);
  }
  gitChangesEl.replaceChildren();
  if (status.files === 0) {
    gitChangesEl.textContent = t("git.clean");
    gitChangesEl.classList.add("muted");
    return;
  }
  gitChangesEl.classList.remove("muted");
  const add = document.createElement("span");
  add.className = "git-add";
  add.textContent = `+${status.insertions}`;
  const del = document.createElement("span");
  del.className = "git-del";
  del.textContent = `-${status.deletions}`;
  const files = document.createElement("span");
  files.className = "git-files";
  files.textContent = t("git.files", { n: status.files });
  gitChangesEl.append(add, del, files);
}
function setBusy(v) {
  busy = v;
  sendEl.hidden = v; abortEl.hidden = !v; promptEl.disabled = v;
}
async function refreshState() {
  const r = await api.state();
  if (!r.ok) {
    setBusy(false); promptEl.disabled = true; sendEl.disabled = true;
    if (r.message !== "starting") addNotice(r.message, "error");
    return;
  }
  const s = r.state;
  currentSessionId = s.sessionId;
  currentWorkspacePath = s.workspace;
  memoryFilePath = s.memoryFile ?? "";
  upsertWorkspace(s.workspace);
  sessionTitleEl.textContent =
    typeof s.sessionTitle === "string" && s.sessionTitle !== ""
      ? s.sessionTitle
      : t("session.new");
  appVersion = s.version;
  modelChoices = Array.isArray(s.models) ? s.models : [];
  modelValue = typeof s.model === "string" ? s.model : "";
  modelProvider = typeof s.provider === "string" ? s.provider : "";
  modelBaseUrl = typeof s.baseUrl === "string" ? s.baseUrl : "";
  modelChipEl.textContent = modelValue === "" ? t("model.unset") : modelValue;
  modelChipEl.title = t("model.title", { n: s.contextWindow.toLocaleString(), source: s.contextWindowSource });
  envModelEl.textContent = modelValue === "" ? t("model.unset") : modelValue;
  envModelEl.title = modelValue;
  envWindowEl.textContent = `${s.contextWindow.toLocaleString()} (${s.contextWindowSource})`;
  if (modelValue === "") {
    promptEl.disabled = true; sendEl.disabled = true;
    if (!setupNoticeShown) {
      setupNoticeShown = true;
      void openModelSetup();
    }
  }
  envModelEl.title = s.model;
  envWindowEl.textContent = `${s.contextWindow.toLocaleString()} (${s.contextWindowSource})`;
  envPermissionEl.textContent = t(`mode.${s.permissionMode}`);
  const storedWorkMode = localStorage.getItem(WORK_MODE_KEY);
  const effectiveWorkMode = WORK_MODES.includes(storedWorkMode) && storedWorkMode !== s.workMode ? storedWorkMode : s.workMode;
  if (effectiveWorkMode !== s.workMode) {
    const r = await api.setWorkMode(effectiveWorkMode);
    applyWorkModeUI(r.ok ? effectiveWorkMode : s.workMode);
  } else {
    applyWorkModeUI(effectiveWorkMode);
  }
  envWorkspaceEl.textContent = s.workspace;
  envWorkspaceEl.title = s.workspace;
  const workspaceName = s.workspace.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  composerWsNameEl.textContent = workspaceName === undefined || workspaceName === "" ? t("composer.noWorkspace") : workspaceName;
  composerWsEl.title = s.workspace;
  applyModeUI(s.permissionMode);
  promptEl.disabled = false; sendEl.disabled = false;
  void refreshGit();
  await refreshSessions();
}
api.onReady((p) => {
  if (p !== null && typeof p === "object" && "error" in p) {
    addNotice(p.error, "error"); promptEl.disabled = true; sendEl.disabled = true; return;
  }
  void refreshState();
});
api.onEvent(handleEvent);
api.onFinish(handleFinish);
api.onError(handleError);
api.onConfirm(showConfirm);

/* ---------- composer ---------- */
function autosize() {
  promptEl.style.height = "auto";
  promptEl.style.height = `${Math.min(promptEl.scrollHeight, 176)}px`;
}
promptEl.addEventListener("input", autosize);
composerEl.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = promptEl.value.trim();
  if (text === "" || busy) return;
  promptEl.value = ""; autosize();
  setHome(false);
  addUser(text); toolRows.clear(); startRun(); setBusy(true); resetAgents();
  const r = await api.run(text);
  if (!r.ok && r.message !== "a turn is already running" && r.message !== "request aborted") addNotice(r.message, "error");
  setBusy(false);
});
abortEl.addEventListener("click", () => { addNotice(t("notice.stopping")); void api.abort(); });
async function doNewSession() {
  if (busy) return;
  const r = await api.newSession();
  if (!r.ok) { addNotice(r.message, "error"); return; }
  currentSessionId = r.sessionId;
  sessionTitleEl.textContent = t("session.new");
  toolRows.clear(); clearTimeline(); resetResultFiles(); resetUsedTools(); resetPlan(); resetAgents(); restoreEmpty();
  await refreshSessions();
}
newSessionEl.addEventListener("click", () => void doNewSession());
function applyWorkspaceResult(r) {
  if (r.canceled) return false;
  if (!r.ok) { addNotice(r.message, "error"); return false; }
  closeMenu(false);
  hideCard();
  clearSessionsCache();
  currentSessionId = r.state.sessionId;
  currentWorkspacePath = r.state.workspace;
  toolRows.clear(); clearTimeline(); resetResultFiles(); resetUsedTools(); resetPlan(); resetAgents(); restoreEmpty();
  treeLoaded = false;
  return true;
}
async function afterWorkspaceSwitch() {
  await refreshState();
  if (shellEl.classList.contains("right-open")) await loadTree();
}
async function pickWorkspace() {
  openWsDialog(null);
}
async function switchToWorkspace(path) {
  if (busy) return;
  const r = await api.openWorkspace(path);
  if (applyWorkspaceResult(r)) await afterWorkspaceSwitch();
}
async function newInWorkspace(path) {
  if (busy) return;
  if (path !== currentWorkspacePath) {
    const r = await api.openWorkspace(path);
    if (!applyWorkspaceResult(r)) return;
    await refreshState();
  }
  await doNewSession();
}
/* ---------- workspace dialog ---------- */
const wsDialogEl = $("#ws-dialog");
const wsDialogTitleEl = $("#ws-dialog-title");
const wsFolderZoneEl = $("#ws-folder-zone");
const wsFolderTextEl = $("#ws-folder-text");
const wsNameEl = $("#ws-name");
const wsIconGridEl = $("#ws-icon-grid");
const wsColorGridEl = $("#ws-color-grid");
const wsCreateEl = $("#ws-create");
const wsCancelEl = $("#ws-cancel");
const wsCloseEl = $("#ws-close");
let wsDialogPath = null;
let wsDialogFolder = "";
let wsDialogIcon = 0;
let wsDialogColor = 0;

function renderWsPickers() {
  wsIconGridEl.replaceChildren();
  WS_ICONS.forEach((d, i) => {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "ws-icon-tile" + (i === wsDialogIcon ? " selected" : "");
    tile.setAttribute("aria-label", `${t("wsDialog.icon")} ${i + 1}`);
    tile.setAttribute("aria-pressed", String(i === wsDialogIcon));
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "15");
    svg.setAttribute("height", "15");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("fill", "none");
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", d);
    p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "1.3");
    p.setAttribute("stroke-linecap", "round");
    p.setAttribute("stroke-linejoin", "round");
    svg.append(p);
    tile.append(svg);
    tile.addEventListener("click", () => { wsDialogIcon = i; renderWsPickers(); });
    wsIconGridEl.append(tile);
  });
  wsColorGridEl.replaceChildren();
  WS_COLORS.forEach((c, i) => {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "ws-color-tile" + (i === wsDialogColor ? " selected" : "");
    tile.setAttribute("aria-label", `${t("wsDialog.color")} ${i + 1}`);
    tile.setAttribute("aria-pressed", String(i === wsDialogColor));
    const dot = document.createElement("span");
    dot.className = "ws-color-dot";
    dot.style.background = c;
    tile.append(dot);
    tile.addEventListener("click", () => { wsDialogColor = i; renderWsPickers(); });
    wsColorGridEl.append(tile);
  });
}
function syncWsDialog() {
  const editing = wsDialogPath !== null;
  wsDialogTitleEl.textContent = t(editing ? "wsDialog.editTitle" : "wsDialog.title");
  wsFolderZoneEl.classList.toggle("filled", wsDialogFolder !== "");
  wsFolderTextEl.textContent = wsDialogFolder === "" ? t("wsDialog.folderPick") : wsDialogFolder;
  wsCreateEl.textContent = t(editing ? "wsDialog.save" : "wsDialog.create");
  wsCreateEl.disabled = wsDialogFolder === "";
}
function openWsDialog(path) {
  wsDialogPath = path;
  if (path === null) {
    wsDialogFolder = "";
    wsDialogIcon = 0;
    wsDialogColor = 0;
    wsNameEl.value = "";
  } else {
    const meta = workspaceMeta(path);
    wsDialogFolder = path;
    wsDialogIcon = meta.icon;
    wsDialogColor = meta.color;
    wsNameEl.value = meta.name;
  }
  renderWsPickers();
  syncWsDialog();
  wsDialogEl.hidden = false;
  (path === null ? wsFolderZoneEl : wsNameEl).focus();
}
function closeWsDialog() { wsDialogEl.hidden = true; }
wsCancelEl.addEventListener("click", closeWsDialog);
wsCloseEl.addEventListener("click", closeWsDialog);
wsDialogEl.addEventListener("click", (e) => { if (e.target === wsDialogEl) closeWsDialog(); });
wsFolderZoneEl.addEventListener("click", async () => {
  if (wsDialogPath !== null) return;
  const r = await api.pickFolder();
  if (r.canceled === true || r.ok !== true) return;
  wsDialogFolder = r.path;
  if (wsNameEl.value.trim() === "") {
    wsNameEl.value = r.path.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? r.path;
  }
  syncWsDialog();
  wsNameEl.focus();
});
wsCreateEl.addEventListener("click", async () => {
  const name = wsNameEl.value.trim();
  const meta = { icon: wsDialogIcon, color: wsDialogColor, ...(name === "" ? {} : { name }) };
  if (wsDialogPath !== null) {
    customizeWorkspace(wsDialogPath, meta);
    closeWsDialog();
    await refreshSessions();
    return;
  }
  if (wsDialogFolder === "") return;
  upsertWorkspace(wsDialogFolder, meta);
  closeWsDialog();
  await switchToWorkspace(wsDialogFolder);
});

pickWorkspaceEl.addEventListener("click", (e) => { e.stopPropagation(); void pickWorkspace(); });
async function switchModel(target) {
  const r = await api.setModel(target);
  if (r.ok !== true) {
    addNotice(r.message ?? t("model.switchFailed"), "error");
    return;
  }
  await refreshState();
}

modelChipEl.addEventListener("click", () => {
  if (busy) {
    addNotice(t("model.switchBusy"), "warn");
    return;
  }
  const items = modelChoices.map((choice) => ({
    label: choice.name === "main" ? choice.model : choice.name,
    desc: `${choice.model} · ${choice.provider} · ${choice.contextWindow === "auto" ? "auto" : choice.contextWindow.toLocaleString()}`,
    radio: true,
    checked: choice.active === true,
    onSelect: () => void switchModel(choice.name),
  }));
  if (items.length > 0) items.push({ gap: true });
  items.push({
    label: t("setup.manage"),
    icon: "M8 5.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z M8 2.2v1.4 M8 12.4v1.4 M2.2 8h1.4 M12.4 8h1.4 M3.9 3.9l1 1 M11.1 11.1l1 1 M12.1 3.9l-1 1 M4.9 11.1l-1 1",
    onSelect: () => void openModelSetup(),
  });
  openMenu(modelChipEl, items, { wide: true });
});

promptEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); composerEl.requestSubmit(); }
});
document.addEventListener("keydown", (e) => {
  const key = e.key.toLowerCase();
  if (e.ctrlKey && !e.shiftKey && key === "n") {
    e.preventDefault();
    actions.newSession();
    return;
  }
  if (e.ctrlKey && !e.shiftKey && key === "k") {
    e.preventDefault();
    actions.searchSessions();
    return;
  }
  if (e.ctrlKey && !e.shiftKey && key === "b") {
    e.preventDefault();
    actions.togglePane();
    return;
  }
  if (e.ctrlKey && !e.shiftKey && key === ",") {
    e.preventDefault();
    actions.openSettings();
    return;
  }
  if (e.ctrlKey && e.shiftKey && key === "s") {
    e.preventDefault();
    actions.toggleMonitor();
    return;
  }
  if (e.ctrlKey && e.shiftKey && key === "t") {
    e.preventDefault();
    setToolsOpen(!shellEl.classList.contains("tools-open"));
    return;
  }
  if (e.ctrlKey && e.shiftKey && key === "j") {
    e.preventDefault();
    setTerminalOpen(terminalEl.hidden);
    return;
  }
  if (e.ctrlKey && e.altKey && key === "e") {
    e.preventDefault();
    void openQuickOpen();
    return;
  }
  if (e.key === "Escape") {
    if (isMenuOpen()) { e.preventDefault(); closeMenu(); return; }
    if (!setupEl.hidden) { e.preventDefault(); closeModelSetup(); return; }
    if (!deleteConfirmEl.hidden) { e.preventDefault(); closeDeleteConfirm(); return; }
    if (!wsDialogEl.hidden) { e.preventDefault(); closeWsDialog(); return; }
    if (!quickOpenEl.hidden) { e.preventDefault(); closeQuickOpen(); return; }
    if (!schedTplEl.hidden) { e.preventDefault(); closeTemplateDialog(); return; }
  }
  if (!modalEl.hidden) {
    if (e.key === "Escape") { e.preventDefault(); closeConfirm(false); }
    else if (e.key === "Enter" && document.activeElement !== denyEl) { e.preventDefault(); closeConfirm(true); }
    return;
  }
  if (!previewEl.hidden && e.key === "Escape") { e.preventDefault(); closePreview(); return; }
  if (!settingsEl.hidden && e.key === "Escape") { e.preventDefault(); settingsEl.hidden = true; return; }
  if (!schedulesEl.hidden && e.key === "Escape") { e.preventDefault(); schedulesEl.hidden = true; return; }
  if (!infoEl.hidden && e.key === "Escape") { e.preventDefault(); infoEl.hidden = true; return; }
  if (shellEl.classList.contains("right-open") && e.key === "Escape") { e.preventDefault(); setRightPanel(false); return; }
});

initWorkspaces({
  t,
  api,
  currentPath: () => currentWorkspacePath,
  currentSessions: () => lastCurrentList,
  sessionRow,
  isSessionPinned: (id) => pinnedIds().has(id),
  switchTo: switchToWorkspace,
  newInWorkspace,
  openWsDialog,
  refresh: refreshSessions,
  openMenu,
  bindCard,
});
setHome(true);
applyI18n();
void refreshState();