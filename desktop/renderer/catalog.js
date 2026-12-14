export function createCatalog(api, t, notify, panel) {
  function row(kind, entry) {
    const element = document.createElement("div");
    element.className = "catalog-row";
    const head = document.createElement("div");
    head.className = "catalog-head";
    const name = document.createElement("span");
    name.className = "catalog-name";
    name.textContent = entry.name;
    const badge = document.createElement("span");
    badge.className = "catalog-badge";
    badge.textContent =
      kind === "skills"
        ? t(`catalog.source.${entry.source}`)
        : t(entry.enabled ? "catalog.connections.enabled" : "catalog.connections.disabled");
    head.append(name, badge);
    element.append(head);
    if (kind === "skills") {
      const desc = document.createElement("div");
      desc.className = "catalog-desc";
      desc.textContent = entry.description;
      element.append(desc);
    }
    const meta = document.createElement("div");
    meta.className = "catalog-meta";
    meta.textContent =
      kind === "skills"
        ? entry.path
        : `${entry.command} · ${t("catalog.connections.tools", { n: String(entry.toolCount) })}`;
    element.append(meta);
    if (entry.error !== undefined) {
      const error = document.createElement("div");
      error.className = "catalog-error";
      error.textContent = t("catalog.connections.error", { message: entry.error });
      element.append(error);
    }
    return element;
  }

  async function open(kind) {
    const result = await api.catalog();
    if (result.ok !== true) {
      notify(result.message, "error");
      return;
    }
    panel.titleEl.textContent = t(kind === "skills" ? "info.skills.title" : "info.connections.title");
    panel.bodyEl.replaceChildren();
    const entries = kind === "skills" ? result.skills : result.connections;
    if (entries.length === 0) {
      const p = document.createElement("p");
      p.textContent = t(kind === "skills" ? "catalog.skills.empty" : "catalog.connections.empty");
      panel.bodyEl.append(p);
    } else {
      const list = document.createElement("div");
      list.className = "catalog-list";
      for (const entry of entries) list.append(row(kind, entry));
      panel.bodyEl.append(list);
    }
    panel.rootEl.hidden = false;
    panel.closeEl.focus();
  }

  return { open, row };
}
