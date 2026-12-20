import { pinMark } from "./icons.js";

const cardEl = document.getElementById("ws-card");
let showTimer = 0;
let hideTimer = 0;
let activeRow = null;

export function hideCard() {
  window.clearTimeout(showTimer);
  window.clearTimeout(hideTimer);
  activeRow = null;
  cardEl.hidden = true;
  cardEl.replaceChildren();
}

function scheduleHide() {
  window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    if (activeRow !== null) hideCard();
  }, 80);
}

cardEl.addEventListener("mouseenter", () => window.clearTimeout(hideTimer));
cardEl.addEventListener("mouseleave", scheduleHide);

export function bindCard(row, deps) {
  row.addEventListener("mouseenter", () => {
    window.clearTimeout(hideTimer);
    window.clearTimeout(showTimer);
    showTimer = window.setTimeout(async () => {
      const data = await deps.fetch();
      if (data === null || activeRow !== null) return;
      render(row, data, deps);
    }, 450);
  });
  row.addEventListener("mouseleave", () => {
    window.clearTimeout(showTimer);
    scheduleHide();
  });
  row.addEventListener("click", hideCard);
}

function render(row, data, deps) {
  activeRow = row;
  cardEl.replaceChildren();
  const head = document.createElement("div");
  head.className = "ws-card-head";
  const name = document.createElement("span");
  name.className = "ws-card-name";
  name.textContent = data.name;
  const pin = document.createElement("button");
  pin.type = "button";
  pin.className = "row-action";
  pin.title = deps.t(data.pinned ? "workspace.unpin" : "workspace.pin");
  pin.setAttribute("aria-label", pin.title);
  pin.append(pinMark(data.pinned));
  pin.addEventListener("click", (e) => {
    e.stopPropagation();
    deps.onPin();
    hideCard();
  });
  head.append(name, pin);
  const meta = document.createElement("div");
  meta.className = "ws-card-meta";
  meta.textContent = deps.t("workspace.sessions", { n: data.count });
  const path = document.createElement("div");
  path.className = "ws-card-path";
  path.textContent = data.path;
  cardEl.append(head, meta, path);
  cardEl.hidden = false;
  const rect = row.getBoundingClientRect();
  const w = cardEl.offsetWidth;
  const h = cardEl.offsetHeight;
  let left = rect.right + 6;
  if (left + w > window.innerWidth - 8) left = rect.left - 6 - w;
  if (left < 8) left = 8;
  let top = rect.top;
  if (top + h > window.innerHeight - 8) top = window.innerHeight - 8 - h;
  if (top < 8) top = 8;
  cardEl.style.left = `${left}px`;
  cardEl.style.top = `${top}px`;
}