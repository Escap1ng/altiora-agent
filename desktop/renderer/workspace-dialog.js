import { customizeWorkspace, upsertWorkspace, workspaceMeta, WS_COLORS, WS_ICONS } from "./workspaces.js";

export function initWorkspaceDialog({ api, t, switchToWorkspace, refreshSessions }) {
  const $ = (s) => document.querySelector(s);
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

  return {
    open: openWsDialog,
    close: closeWsDialog,
    isOpen: () => !wsDialogEl.hidden,
    sync() { if (!wsDialogEl.hidden) syncWsDialog(); },
  };
}
