const EXT_COLORS = {
  png: "#38bdf8", jpg: "#38bdf8", jpeg: "#38bdf8", gif: "#38bdf8", webp: "#38bdf8", svg: "#38bdf8",
  md: "#8b5cf6", markdown: "#8b5cf6",
  ts: "#3178c6", js: "#eab308", mjs: "#eab308", cjs: "#eab308", tsx: "#3178c6", jsx: "#eab308",
  json: "#f59e0b", css: "#2f6bff", html: "#f97316",
  py: "#22c55e", rs: "#f97316", go: "#06b6d4",
};

export function svgPathIcon(d) {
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

export function menuDots() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  for (const cx of ["3.5", "8", "12.5"]) {
    const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    dot.setAttribute("cx", cx);
    dot.setAttribute("cy", "8");
    dot.setAttribute("r", "1.15");
    dot.setAttribute("fill", "currentColor");
    svg.append(dot);
  }
  return svg;
}

export function pinMark(filled) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "9");
  svg.setAttribute("height", "9");
  svg.setAttribute("viewBox", "0 0 10 10");
  svg.setAttribute("aria-hidden", "true");
  const body = document.createElementNS("http://www.w3.org/2000/svg", "path");
  body.setAttribute(
    "d",
    "M3.75 4.48a.83.83 0 0 1-.46.75l-.74.38a.83.83 0 0 0-.46.75v.31a.42.42 0 0 0 .42.42h5a.42.42 0 0 0 .42-.42v-.31a.83.83 0 0 0-.46-.75l-.74-.38a.83.83 0 0 1-.46-.75V2.5h.42a.83.83 0 0 0 0-1.67H3.33a.83.83 0 0 0 0 1.67h.42z",
  );
  if (filled) {
    body.setAttribute("fill", "currentColor");
  } else {
    body.setAttribute("fill", "none");
    body.setAttribute("stroke", "currentColor");
    body.setAttribute("stroke-width", "1.1");
    body.setAttribute("stroke-linejoin", "round");
  }
  const needle = document.createElementNS("http://www.w3.org/2000/svg", "path");
  needle.setAttribute("d", "M5 7.1v2.1");
  needle.setAttribute("stroke", "currentColor");
  needle.setAttribute("stroke-width", "1.2");
  needle.setAttribute("stroke-linecap", "round");
  svg.append(body, needle);
  return svg;
}

export function chevronSvg(direction = "down", size = 10) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", direction === "right" ? "M6 4l4 4-4 4" : "M4 6l4 4 4-4");
  p.setAttribute("stroke", "currentColor");
  p.setAttribute("stroke-width", "1.6");
  p.setAttribute("stroke-linecap", "round");
  p.setAttribute("stroke-linejoin", "round");
  svg.append(p);
  return svg;
}

export function fileIcon(name) {
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  const ico = document.createElement("span");
  ico.className = "file-ico";
  ico.style.color = EXT_COLORS[ext] ?? "#9aa0a6";
  ico.append(svgPathIcon("M4.2 2.6h4.6l3 3v7.8H4.2zM8.6 2.6v3h3"));
  return ico;
}
