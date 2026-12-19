export function inlineMarkdown(text, parent) {
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > last) parent.append(document.createTextNode(text.slice(last, m.index)));
    const tk = m[0];
    if (tk.startsWith("`")) { const c = document.createElement("code"); c.textContent = tk.slice(1, -1); parent.append(c); }
    else if (tk.startsWith("**")) { const s = document.createElement("strong"); s.textContent = tk.slice(2, -2); parent.append(s); }
    else if (tk.startsWith("*")) { const s = document.createElement("em"); s.textContent = tk.slice(1, -1); parent.append(s); }
    else { const a = document.createElement("a"); a.textContent = tk.slice(1, tk.indexOf("]")); a.title = tk.slice(tk.indexOf("(") + 1, -1); parent.append(a); }
    last = m.index + tk.length;
  }
  if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
}

export function renderMarkdown(text, container) {
  container.replaceChildren();
  const lines = text.split("\n");
  let para = [], list = null, code = null;
  const flushP = () => { if (para.length) { const p = document.createElement("p"); inlineMarkdown(para.join(" "), p); container.append(p); para = []; } };
  const flushL = () => { if (list) container.append(list); list = null; };
  for (const line of lines) {
    if (code !== null) {
      if (line.startsWith("```")) code = null;
      else code.textContent += `${line}\n`;
      continue;
    }
    if (line.startsWith("```")) {
      flushP(); flushL();
      const pre = document.createElement("pre"); const inner = document.createElement("code");
      pre.append(inner); container.append(pre); code = inner; continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) { flushP(); flushL(); const el = document.createElement(`h${h[1].length}`); inlineMarkdown(h[2], el); container.append(el); continue; }
    const b = /^\s*[-*]\s+(.*)$/.exec(line);
    const n = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (b || n) {
      flushP();
      if (list === null || list.tagName !== (b ? "UL" : "OL")) { flushL(); list = document.createElement(b ? "ul" : "ol"); }
      const li = document.createElement("li"); inlineMarkdown((b ?? n)[1], li); list.append(li); continue;
    }
    if (line.trim() === "") { flushP(); flushL(); continue; }
    flushL(); para.push(line);
  }
  flushP(); flushL();
}
