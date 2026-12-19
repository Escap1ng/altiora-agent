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

export function fileIcon(name) {
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  const ico = document.createElement("span");
  ico.className = "file-ico";
  ico.style.color = EXT_COLORS[ext] ?? "#9aa0a6";
  ico.append(svgPathIcon("M4.2 2.6h4.6l3 3v7.8H4.2zM8.6 2.6v3h3"));
  return ico;
}
