import { menuDots, pinMark, svgPathIcon } from "./icons.js";

const WS_KEY = "altiora.workspaces";
const WS_PINS_KEY = "altiora.wsPins";
const IS_WINDOWS = navigator.userAgent.includes("Windows");
const MAX_ENTRIES = 30;

export const WS_ICONS = [
  "M1.8 3.6h4.1l1.4 1.5h6.9v7.3H1.8z",
  "M2.5 3.5h11v8h-11z M6 13.5h4 M8 11.5v2",
  "M5.5 5L2.5 8l3 3 M10.5 5l3 3-3 3",
  "M6.5 2h3 M7.5 2v4l-4 6.5a1.4 1.4 0 001.2 2h6.6a1.4 1.4 0 001.2-2L8.5 6V2",
  "M3 2.5h4a2 2 0 012 2v9a2 2 0 00-2-2H3z M13 2.5H9a2 2 0 00-2 2v9a2 2 0 012-2h4z",
  "M8 2a4 4 0 014 4v3l1.5 2.5H2.5L4 9v-3a4 4 0 014-4z M6.5 13.5a1.5 1.5 0 003 0",
  "M8 2.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11z M2.5 8h11 M8 2.5c2 2.2 2 8.8 0 11 M8 2.5c-2 2.2-2 8.8 0 11",
  "M8 2l5.5 3v6L8 14l-5.5-3V5z M8 8l5.5-3 M8 8L2.5 5 M8 8v6",
  "M3 13.5V9 M6.5 13.5V5.5 M10 13.5V8 M13.5 13.5V3.5",
  "M2.5 13l.8-3 7-7 2.2 2.2-7 7z M10.3 3.8l1.4-1.4 2.2 2.2-1.4 1.4",
  "M2.5 3h8v5a4 4 0 01-8 0z M10.5 4h1.5a1.8 1.8 0 010 3.6h-1.5 M4 13h6",
  "M8 5.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z M8 2v1.5 M8 12.5V14 M2 8h1.5 M12.5 8H14 M3.8 3.8l1 1 M11.2 11.2l1 1 M12.2 3.8l-1 1 M4.8 11.2l-1 1",
  "M8 13.5S2.5 10 2.5 6.2A2.7 2.7 0 018 4.6a2.7 2.7 0 015.5 1.6C13.5 10 8 13.5 8 13.5z",
  "M8 2l1.8 4 4.4.5-3.3 3 1 4.4L8 11.4l-3.9 2.3 1-4.4-3.3-3 4.4-.5z",
  "M13.5 9A5.5 5.5 0 016.9 2.5 5.5 5.5 0 1013.5 9z",
  "M9 2L4 9h3.5L7 14l5-7H8.5z",
];

export const WS_COLORS = [
  "#16a36a", "#3f9e6e", "#2563eb", "#f0a13a", "#e5484d", "#e0447c", "#6e56cf",
  "#eab308", "#ea580c", "#12a594", "#3b82f6", "#8b8d98", "#1f2937", "#a78bfa",
];

function hash(s) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

export function workspaceMeta(path) {
  const e = load().find((x) => normPath(x.path) === normPath(path));
  const h = hash(normPath(path));
  const icon = Number.isInteger(e?.icon) && e.icon >= 0 && e.icon < WS_ICONS.length ? e.icon : h % WS_ICONS.length;
  const color = Number.isInteger(e?.color) && e.color >= 0 && e.color < WS_COLORS.length ? e.color : (h >>> 3) % WS_COLORS.length;
  return { name: e?.name ?? basename(path), icon, color };
}

export function customizeWorkspace(path, meta) {
  const entries = load();
  const e = entries.find((x) => normPath(x.path) === normPath(path));
  if (e === undefined) return;
  if (typeof meta.name === "string" && meta.name.trim() !== "") e.name = meta.name.trim();
  if (Number.isInteger(meta.icon) && meta.icon >= 0 && meta.icon < WS_ICONS.length) e.icon = meta.icon;
  if (Number.isInteger(meta.color) && meta.color >= 0 && meta.color < WS_COLORS.length) e.color = meta.color;
  save(entries);
}

let deps = null;
let pinnedWorkspacesEl = null;
let workspacesEl = null;

export function initWorkspaces(d) {
  deps = d;
  pinnedWorkspacesEl = document.getElementById("pinned-workspaces");
  workspacesEl = document.getElementById("workspaces");
}

export function normPath(p) {
  const unified = p.replace(/\\/g, "/");
  return IS_WINDOWS ? unified.toLowerCase() : unified;
}

function basename(p) {
  const parts = p.replace(/\\/g, "/").split("/");
  return parts[parts.length - 1] || p;
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(WS_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (e) =>
        typeof e === "object" &&
        e !== null &&
        typeof e.path === "string" &&
        typeof e.name === "string" &&
        typeof e.lastOpenedAt === "number",
    );
  } catch {
    return [];
  }
}

function save(entries) {
  localStorage.setItem(WS_KEY, JSON.stringify(entries));
}

function pins() {
  try {
    const raw = JSON.parse(localStorage.getItem(WS_PINS_KEY) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.filter((p) => typeof p === "string") : []);
  } catch {
    return new Set();
  }
}

function savePins(set) {
  localStorage.setItem(WS_PINS_KEY, JSON.stringify([...set]));
}

function isPinned(path) {
  return [...pins()].some((p) => normPath(p) === normPath(path));
}

export function upsertWorkspace(path, meta) {
  const prev = load().find((e) => normPath(e.path) === normPath(path));
  const entries = load().filter((e) => normPath(e.path) !== normPath(path));
  const entry = { path, name: basename(path), lastOpenedAt: Date.now() };
  if (prev !== undefined) {
    entry.name = prev.name;
    if (prev.icon !== undefined) entry.icon = prev.icon;
    if (prev.color !== undefined) entry.color = prev.color;
  }
  if (meta !== undefined) {
    if (typeof meta.name === "string" && meta.name.trim() !== "") entry.name = meta.name.trim();
    if (Number.isInteger(meta.icon)) entry.icon = meta.icon;
    if (Number.isInteger(meta.color)) entry.color = meta.color;
  }
  entries.push(entry);
  const pinned = pins();
  while (entries.length > MAX_ENTRIES) {
    const index = entries.findIndex((e) => !pinned.has(e.path));
    if (index === -1) break;
    entries.splice(index, 1);
  }
  save(entries);
}

export function toggleWsPin(path) {
  const set = pins();
  const hit = [...set].find((p) => normPath(p) === normPath(path));
  if (hit !== undefined) set.delete(hit);
  else set.add(path);
  savePins(set);
}

export function removeWorkspace(path) {
  save(load().filter((e) => normPath(e.path) !== normPath(path)));
  const set = pins();
  for (const p of [...set]) {
    if (normPath(p) === normPath(path)) set.delete(p);
  }
  savePins(set);
}

const collapsed = new Set();
const initialized = new Set();
const sessionsCache = new Map();

export function clearSessionsCache() {
  sessionsCache.clear();
}

export function renderWorkspaces() {
  if (deps === null) return;
  const current = deps.currentPath();
  if (current !== "") collapsed.delete(normPath(current));
  const entries = load();
  if (current !== "" && !entries.some((e) => normPath(e.path) === normPath(current))) {
    entries.push({ path: current, name: basename(current), lastOpenedAt: Date.now() });
  }
  pinnedWorkspacesEl.replaceChildren();
  workspacesEl.replaceChildren();
  const pinnedRows = [];
  const restRows = [];
  for (const e of entries) {
    const key = normPath(e.path);
    const isCurrent = current !== "" && key === normPath(current);
    if (!initialized.has(key)) {
      initialized.add(key);
      if (!isCurrent) collapsed.add(key);
    }
    (isPinned(e.path) ? pinnedRows : restRows).push(workspaceGroup(e));
  }
  for (const r of pinnedRows) pinnedWorkspacesEl.append(r);
  if (restRows.length === 0) {
    const note = document.createElement("div");
    note.className = "session-empty";
    note.textContent = deps.t("ws.noWorkspaces");
    workspacesEl.append(note);
  }
  for (const r of restRows) workspacesEl.append(r);
}

function workspaceGroup(e) {
  const group = document.createElement("div");
  group.className = "ws-group";
  const isCurrent = deps.currentPath() !== "" && normPath(e.path) === normPath(deps.currentPath());
  if (collapsed.has(normPath(e.path))) group.classList.add("collapsed");
  const row = workspaceRow(e, group, isCurrent);
  const wrap = document.createElement("div");
  wrap.className = "nested-wrap";
  const nested = document.createElement("div");
  nested.className = "sessions nested-sessions";
  wrap.append(nested);
  group.append(row, wrap);
  fillNested(e, nested, isCurrent);
  return group;
}

function fillNested(e, nested, isCurrent) {
  nested.replaceChildren();
  let list;
  if (isCurrent) {
    list = deps.currentSessions();
  } else {
    if (!collapsed.has(normPath(e.path)) && !sessionsCache.has(normPath(e.path))) {
      void deps.api.workspaceSessions(e.path).then((r) => {
        sessionsCache.set(normPath(e.path), r.ok ? r.sessions : []);
        if (nested.isConnected) fillNested(e, nested, false);
      });
      return;
    }
    list = sessionsCache.get(normPath(e.path)) ?? [];
  }
  if (list.length === 0) {
    const note = document.createElement("div");
    note.className = "session-empty";
    note.textContent = deps.t("ws.none");
    nested.append(note);
    return;
  }
  for (const s of list) nested.append(deps.sessionRow(s, deps.isSessionPinned(s.id), e.path));
}

function toggleExpand(e, group) {
  const key = normPath(e.path);
  if (collapsed.has(key)) collapsed.delete(key);
  else collapsed.add(key);
  group.classList.toggle("collapsed", collapsed.has(key));
  const nested = group.querySelector(".nested-sessions");
  if (!collapsed.has(key) && nested !== null) {
    fillNested(e, nested, deps.currentPath() !== "" && key === normPath(deps.currentPath()));
  }
}

function workspaceRow(e, group, isCurrent) {
  const b = document.createElement("div");
  b.className = "session-item workspace-item";
  b.tabIndex = 0;
  b.setAttribute("role", "button");
  b.setAttribute("aria-expanded", String(!group.classList.contains("collapsed")));
  if (isCurrent) b.classList.add("current");
  const pinned = isPinned(e.path);
  if (pinned) b.classList.add("pinned");

  const meta = workspaceMeta(e.path);
  const ico = document.createElement("span");
  ico.className = "ws-ico";
  ico.style.color = WS_COLORS[meta.color];
  ico.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", WS_ICONS[meta.icon]);
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.3");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  ico.append(svg);
  const ti = document.createElement("span");
  ti.className = "session-title-text";
  ti.textContent = meta.name;
  ti.title = e.path;

  const actions = document.createElement("span");
  actions.className = "row-actions";
  const newBtn = document.createElement("button");
  newBtn.type = "button";
  newBtn.className = "row-action ws-new";
  newBtn.title = deps.t("workspace.newTask");
  newBtn.setAttribute("aria-label", newBtn.title);
  newBtn.append(svgPathIcon("M8 3v10M3 8h10"));
  newBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    void deps.newInWorkspace(e.path);
  });
  const menuBtn = document.createElement("button");
  menuBtn.type = "button";
  menuBtn.className = "row-action ws-menu";
  menuBtn.title = deps.t("menu");
  menuBtn.setAttribute("aria-label", menuBtn.title);
  menuBtn.append(menuDots());
  menuBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    openWorkspaceMenu(menuBtn, e, isCurrent);
  });
  actions.append(newBtn, menuBtn);
  b.append(ico, ti, actions);
  if (pinned) {
    const mark = document.createElement("span");
    mark.className = "session-pin";
    mark.append(pinMark(true));
    b.append(mark);
  }

  const activate = () => {
    if (isCurrent) {
      toggleExpand(e, group);
      b.setAttribute("aria-expanded", String(!group.classList.contains("collapsed")));
      return;
    }
    void deps.switchTo(e.path);
  };
  b.addEventListener("click", activate);
  b.addEventListener("keydown", (ev) => {
    if (ev.target !== b) return;
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      activate();
    }
  });
  deps.bindCard(b, {
    t: deps.t,
    fetch: async () => {
      const r = await deps.api.workspaceInfo(e.path);
      return { name: e.name, path: e.path, count: r.ok ? r.count : 0, pinned: isPinned(e.path) };
    },
    onPin: () => {
      toggleWsPin(e.path);
      deps.refresh();
    },
  });
  return b;
}

function openWorkspaceMenu(trigger, e, isCurrent) {
  const items = [
    {
      label: deps.t(isPinned(e.path) ? "workspace.unpin" : "workspace.pin"),
      onSelect: () => {
        toggleWsPin(e.path);
        deps.refresh();
      },
    },
    { label: deps.t("workspace.openFolder"), onSelect: () => void deps.api.openFolderAt(e.path) },
    { label: deps.t("workspace.customize"), onSelect: () => deps.openWsDialog(e.path) },
  ];
  if (!isCurrent) {
    items.push(
      { gap: true },
      {
        label: deps.t("workspace.remove"),
        danger: true,
        onSelect: () => {
          removeWorkspace(e.path);
          deps.refresh();
        },
      },
    );
  }
  deps.openMenu(trigger, items);
}