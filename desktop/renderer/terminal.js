export function initTerminal({ api, t, getWorkspacePath }) {
  const $ = (s) => document.querySelector(s);
  const terminalEl = $("#terminal");
  const terminalBodyEl = $("#terminal-body");
  const terminalFormEl = $("#terminal-form");
  const terminalInputEl = $("#terminal-input");
  const terminalPathEl = $("#terminal-path");
  const toggleTerminalEl = $("#toggle-terminal");
  const closeTerminalEl = $("#close-terminal");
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
    const workspacePath = getWorkspacePath();
    const result = await api.terminalStart(workspacePath === "" ? undefined : workspacePath);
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

  return {
    isOpen: () => !terminalEl.hidden,
    setOpen: setTerminalOpen,
    toggle: () => setTerminalOpen(terminalEl.hidden),
  };
}
