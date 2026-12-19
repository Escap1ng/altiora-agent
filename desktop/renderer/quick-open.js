export function initQuickOpen({ api, t, onPick }) {
  const $ = (s) => document.querySelector(s);
  const quickOpenEl = $("#quick-open");
  const qoInputEl = $("#qo-input");
  const qoListEl = $("#qo-list");
  const qoCloseEl = $("#qo-close");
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
      b.addEventListener("click", () => { quickOpenEl.hidden = true; void onPick(p); });
      qoListEl.append(b);
    }
  }
  function closeQuickOpen() { quickOpenEl.hidden = true; }
  qoCloseEl.addEventListener("click", closeQuickOpen);
  quickOpenEl.addEventListener("click", (e) => { if (e.target === quickOpenEl) closeQuickOpen(); });
  qoInputEl.addEventListener("input", renderQoList);

  return {
    open: openQuickOpen,
    close: closeQuickOpen,
    isOpen: () => !quickOpenEl.hidden,
  };
}
