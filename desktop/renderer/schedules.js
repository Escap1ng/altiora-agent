import { AUTOMATION_TEMPLATES } from "./automation-templates.js";
import { parseAllowList } from "./logic.js";

export function initSchedules(deps) {
  const schedulesEl = document.querySelector("#schedules");
  const schedListEl = document.querySelector("#sched-list");
  const schedCloseEl = document.querySelector("#sched-close");
  const schedXEl = document.querySelector("#sched-x");
  const schedAddEl = document.querySelector("#sched-add");
  const schedNameEl = document.querySelector("#sched-name");
  const schedCronEl = document.querySelector("#sched-cron");
  const schedPromptEl = document.querySelector("#sched-prompt");
  const schedAllowEl = document.querySelector("#sched-allow");
  const schedTabListEl = document.querySelector("#sched-tab-list");
  const schedTabTplEl = document.querySelector("#sched-tab-tpl");
  const schedPaneListEl = document.querySelector("#sched-pane-list");
  const schedPaneTplEl = document.querySelector("#sched-pane-tpl");
  const tplGridEl = document.querySelector("#tpl-grid");
  const schedTplEl = document.querySelector("#sched-tpl");
  const schedTplNameEl = document.querySelector("#sched-tpl-name");
  const schedTplDescEl = document.querySelector("#sched-tpl-desc");
  const schedTplPromptEl = document.querySelector("#sched-tpl-prompt");
  const schedTplCronEl = document.querySelector("#sched-tpl-cron");
  const schedTplAllowEl = document.querySelector("#sched-tpl-allow");
  const schedTplCadenceEl = document.querySelector("#sched-tpl-cadence");
  const schedTplCwdEl = document.querySelector("#sched-tpl-cwd");
  const schedTplCloseEl = document.querySelector("#sched-tpl-close");
  const schedTplCancelEl = document.querySelector("#sched-tpl-cancel");
  const schedTplCreateEl = document.querySelector("#sched-tpl-create");

  let activeTemplate = null;

  function setTab(tab) {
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
      name.textContent = deps.t(`tpl.${tpl.key}.name`);
      const desc = document.createElement("p");
      desc.className = "tpl-card-desc";
      desc.textContent = deps.t(`tpl.${tpl.key}.desc`);
      const foot = document.createElement("div");
      foot.className = "tpl-card-foot";
      const cadence = document.createElement("span");
      cadence.className = "tpl-cadence";
      cadence.append(
        clockIcon(),
        document.createTextNode(deps.t("tpl.cadencePrefix") + deps.t(`tpl.${tpl.key}.cadence`)),
      );
      const use = document.createElement("button");
      use.type = "button";
      use.className = "tpl-use";
      use.textContent = deps.t("tpl.use");
      use.addEventListener("click", () => openTemplateDialog(tpl));
      foot.append(cadence, use);
      card.append(name, desc, foot);
      tplGridEl.append(card);
    }
  }

  function syncTemplateDialog() {
    if (activeTemplate === null) return;
    schedTplNameEl.textContent = deps.t(`tpl.${activeTemplate.key}.name`);
    schedTplDescEl.textContent = deps.t(`tpl.${activeTemplate.key}.desc`);
    schedTplCadenceEl.textContent = deps.t("tpl.recommended", {
      cadence: deps.t(`tpl.${activeTemplate.key}.cadence`),
    });
    const name = deps.workspacePath().replace(/[\\/]+$/, "").split(/[\\/]/).pop();
    schedTplCwdEl.textContent = deps.t("tpl.cwd", {
      name: name === undefined || name === "" ? deps.t("composer.noWorkspace") : name,
    });
  }

  function openTemplateDialog(tpl) {
    activeTemplate = tpl;
    schedTplPromptEl.value = deps.t(`tpl.${tpl.key}.prompt`);
    schedTplCronEl.value = tpl.cron;
    schedTplAllowEl.value = tpl.allow.join(", ");
    syncTemplateDialog();
    schedulesEl.hidden = true;
    schedTplEl.hidden = false;
    schedTplCloseEl.focus();
  }

  function closeTemplateDialog() {
    schedTplEl.hidden = true;
    schedulesEl.hidden = false;
    activeTemplate = null;
  }

  function fmtTime(ms) {
    return new Date(ms).toLocaleString(deps.locale());
  }

  async function renderSchedules() {
    const entries = await deps.api.schedules();
    schedListEl.replaceChildren();
    if (!Array.isArray(entries) || entries.length === 0) {
      const muted = document.createElement("div");
      muted.className = "panel-muted";
      muted.textContent = deps.t("sched.empty");
      schedListEl.append(muted);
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
      const next = entry.nextRunAt ? deps.t("sched.next", { time: fmtTime(entry.nextRunAt) }) : "";
      const last = entry.lastRunAt
        ? deps.t("sched.last", { time: fmtTime(entry.lastRunAt), status: entry.lastStatus ?? "" })
        : "";
      meta.textContent = `${entry.cron}  ${next}  ${last}`;
      info.append(name, meta);
      const actions = document.createElement("div");
      actions.className = "sched-actions";
      const run = document.createElement("button");
      run.type = "button";
      run.textContent = deps.t("sched.run");
      run.addEventListener("click", async () => {
        run.textContent = deps.t("sched.running");
        run.disabled = true;
        await deps.api.runSchedule(entry.id);
        await renderSchedules();
      });
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.textContent = entry.enabled ? deps.t("sched.disable") : deps.t("sched.enable");
      toggle.addEventListener("click", async () => {
        await deps.api.toggleSchedule(entry.id, !entry.enabled);
        await renderSchedules();
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = deps.t("sched.remove");
      remove.addEventListener("click", async () => {
        await deps.api.removeSchedule(entry.id);
        await renderSchedules();
      });
      actions.append(run, toggle, remove);
      row.append(info, actions);
      schedListEl.append(row);
    }
  }

  document.querySelector("#nav-schedules").addEventListener("click", () => {
    setTab("list");
    schedulesEl.hidden = false;
    void renderSchedules();
    schedCloseEl.focus();
  });
  schedCloseEl.addEventListener("click", () => {
    schedulesEl.hidden = true;
  });
  schedXEl.addEventListener("click", () => {
    schedulesEl.hidden = true;
  });
  schedulesEl.addEventListener("click", (event) => {
    if (event.target === schedulesEl) schedulesEl.hidden = true;
  });
  schedTabListEl.addEventListener("click", () => setTab("list"));
  schedTabTplEl.addEventListener("click", () => setTab("templates"));
  schedTplCloseEl.addEventListener("click", closeTemplateDialog);
  schedTplCancelEl.addEventListener("click", closeTemplateDialog);
  schedTplEl.addEventListener("click", (event) => {
    if (event.target === schedTplEl) closeTemplateDialog();
  });
  schedTplCreateEl.addEventListener("click", async () => {
    if (activeTemplate === null) return;
    schedTplCreateEl.disabled = true;
    const result = await deps.api.addSchedule({
      name: deps.t(`tpl.${activeTemplate.key}.name`),
      cron: schedTplCronEl.value,
      prompt: schedTplPromptEl.value,
      allow: parseAllowList(schedTplAllowEl.value),
    });
    schedTplCreateEl.disabled = false;
    if (!result.ok) {
      deps.notify(result.message, "error");
      return;
    }
    closeTemplateDialog();
    setTab("list");
    await renderSchedules();
  });
  schedAddEl.addEventListener("click", async () => {
    const result = await deps.api.addSchedule({
      name: schedNameEl.value,
      cron: schedCronEl.value,
      prompt: schedPromptEl.value,
      allow: parseAllowList(schedAllowEl.value),
    });
    if (result.ok) {
      schedNameEl.value = "";
      schedCronEl.value = "";
      schedPromptEl.value = "";
      schedAllowEl.value = "";
      await renderSchedules();
    } else {
      deps.notify(result.message, "error");
    }
  });

  return {
    applyI18n() {
      if (!schedPaneTplEl.hidden) renderTemplates();
      if (!schedTplEl.hidden) syncTemplateDialog();
    },
    isTemplateDialogOpen: () => !schedTplEl.hidden,
    closeTemplateDialog,
    isOpen: () => !schedulesEl.hidden,
    close: () => {
      schedulesEl.hidden = true;
    },
  };
}
