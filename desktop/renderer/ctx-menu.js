const menuEl = document.getElementById("ctx-menu");
let state = null;

export function isMenuOpen() {
  return state !== null;
}

export function closeMenu(refocus = true) {
  if (state === null) return;
  const { trigger, row } = state;
  state = null;
  menuEl.hidden = true;
  menuEl.replaceChildren();
  row?.classList.remove("menu-open");
  if (refocus) trigger.focus();
}

export function openMenu(trigger, items, opts = {}) {
  closeMenu(false);
  const row = trigger.closest(".session-item");
  row?.classList.add("menu-open");
  menuEl.classList.toggle("wide", opts.wide === true);
  menuEl.replaceChildren();
  const buttons = [];
  for (const item of items) {
    if (item.gap === true) {
      const gap = document.createElement("div");
      gap.className = "ctx-menu-gap";
      menuEl.append(gap);
      continue;
    }
    const b = document.createElement("button");
    b.type = "button";
    b.className = `ctx-menu-item${item.danger === true ? " danger" : ""}`;
    if (item.icon !== undefined) {
      b.classList.add("with-ico");
      const ico = document.createElement("span");
      ico.className = "ctx-menu-ico";
      ico.setAttribute("aria-hidden", "true");
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("width", "16");
      svg.setAttribute("height", "16");
      svg.setAttribute("viewBox", "0 0 16 16");
      svg.setAttribute("fill", "none");
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", item.icon);
      p.setAttribute("stroke", "currentColor");
      p.setAttribute("stroke-width", "1.3");
      p.setAttribute("stroke-linecap", "round");
      p.setAttribute("stroke-linejoin", "round");
      svg.append(p);
      ico.append(svg);
      b.append(ico);
    }
    if (item.desc !== undefined) {
      b.classList.add("col");
      const text = document.createElement("span");
      text.className = "ctx-menu-text";
      const label = document.createElement("span");
      label.className = "ctx-menu-label";
      label.textContent = item.label;
      const desc = document.createElement("span");
      desc.className = "ctx-menu-desc";
      desc.textContent = item.desc;
      text.append(label, desc);
      b.append(text);
    } else {
      b.textContent = item.label;
    }
    if (item.radio === true) {
      b.setAttribute("role", "menuitemradio");
      b.setAttribute("aria-checked", String(item.checked === true));
      if (item.checked === true) {
        b.classList.add("checked");
        const check = document.createElement("span");
        check.className = "ctx-menu-check";
        check.setAttribute("aria-hidden", "true");
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("width", "12");
        svg.setAttribute("height", "12");
        svg.setAttribute("viewBox", "0 0 16 16");
        svg.setAttribute("fill", "none");
        const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
        p.setAttribute("d", "M3 8.5l3.2 3.2L13 4.5");
        p.setAttribute("stroke", "currentColor");
        p.setAttribute("stroke-width", "1.8");
        p.setAttribute("stroke-linecap", "round");
        p.setAttribute("stroke-linejoin", "round");
        svg.append(p);
        check.append(svg);
        b.append(check);
      }
    } else {
      b.setAttribute("role", "menuitem");
    }
    b.addEventListener("click", () => {
      closeMenu(false);
      item.onSelect();
    });
    menuEl.append(b);
    buttons.push(b);
  }
  menuEl.hidden = false;
  const rect = trigger.getBoundingClientRect();
  const w = menuEl.offsetWidth;
  const h = menuEl.offsetHeight;
  let left = rect.left;
  let top = rect.bottom + 4;
  if (left + w > window.innerWidth - 8) left = window.innerWidth - 8 - w;
  if (left < 8) left = 8;
  if (top + h > window.innerHeight - 8) top = rect.top - 4 - h;
  if (top < 8) top = 8;
  menuEl.style.left = `${left}px`;
  menuEl.style.top = `${top}px`;
  state = { trigger, row, buttons };
  buttons[0]?.focus();
}

menuEl.addEventListener("keydown", (e) => {
  if (state === null) return;
  const { buttons } = state;
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    closeMenu(true);
    return;
  }
  if (e.key === "Tab") {
    closeMenu(false);
    return;
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  e.preventDefault();
  const index = buttons.indexOf(document.activeElement);
  const next =
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? buttons.length - 1
        : (index + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
  buttons[next]?.focus();
});

document.addEventListener("mousedown", (e) => {
  if (state === null) return;
  if (menuEl.contains(e.target) || state.trigger.contains(e.target)) return;
  closeMenu(false);
});