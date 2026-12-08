import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { isInside } from "../tools/path-guard.ts";

const FILE_NAME = "AGENTS.md";
const MAX_DEPTH = 4;
const DEFAULT_BUDGET = 48000;

export interface MemoryOptions {
  cwd: string;
  platform?: NodeJS.Platform;
  globalFile?: string;
  maxChars?: number;
}

export interface MemoryFileReport {
  path: string;
  chars: number;
  truncated: boolean;
}

export interface MemoryResult {
  text: string;
  files: MemoryFileReport[];
  chars: number;
  truncated: boolean;
}

function readText(path: string): string | undefined {
  try {
    if (!statSync(path).isFile()) return undefined;
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

export function findRepoRoot(cwd: string): string {
  let current = resolve(cwd);
  for (;;) {
    if (existsSync(join(current, ".git"))) return current;
    const parent = dirname(current);
    if (parent === current) return resolve(cwd);
    current = parent;
  }
}

export function discoverMemoryFiles(cwd: string, repoRoot: string): string[] {
  const files: string[] = [];
  let current = resolve(cwd);
  for (;;) {
    const candidate = join(current, FILE_NAME);
    if (existsSync(candidate)) files.push(candidate);
    if (current === repoRoot) break;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return files.reverse();
}

export function expandImports(
  text: string,
  file: string,
  root: string,
  depth: number,
  platform: NodeJS.Platform,
  visited?: ReadonlySet<string>,
): string {
  if (depth >= MAX_DEPTH) return text;
  const seen = visited ?? new Set<string>();
  return text
    .split("\n")
    .map((line) => {
      const match = /^@(.+)$/.exec(line.trim());
      if (match === null) return line;
      const target = resolve(dirname(file), match[1]!);
      if (!isInside(root, target, platform)) {
        return `[skipped import outside the repository: ${match[1]}]`;
      }
      const key = platform === "win32" ? target.toLowerCase() : target;
      if (seen.has(key)) return `[skipped import cycle: ${match[1]}]`;
      const imported = readText(target);
      if (imported === undefined) return `[missing import: ${match[1]}]`;
      const next = new Set(seen);
      next.add(key);
      return expandImports(imported, target, root, depth + 1, platform, next);
    })
    .join("\n");
}

interface Section {
  label: string;
  path: string;
  text: string;
}

export function loadMemory(options: MemoryOptions): MemoryResult {
  const platform = options.platform ?? process.platform;
  const repoRoot = findRepoRoot(options.cwd);
  const budget = options.maxChars ?? DEFAULT_BUDGET;
  const keyOf = (path: string) => (platform === "win32" ? resolve(path).toLowerCase() : resolve(path));
  const sections: Section[] = [];
  const used = new Set<string>();

  const collect = (label: string, path: string): void => {
    const key = keyOf(path);
    if (used.has(key)) return;
    const raw = readText(path);
    if (raw === undefined || raw.trim() === "") return;
    used.add(key);
    const expanded = expandImports(raw, path, repoRoot, 0, platform, new Set([key]));
    sections.push({ label, path, text: `## ${label}\n\n${expanded}` });
  };

  if (options.globalFile !== undefined) collect("global", options.globalFile);
  for (const file of discoverMemoryFiles(options.cwd, repoRoot)) {
    collect(relative(repoRoot, file).replace(/\\/g, "/"), file);
  }

  const reports: MemoryFileReport[] = sections.map((s) => ({ path: s.path, chars: s.text.length, truncated: false }));
  const totalOf = () => sections.reduce((n, s) => n + s.text.length, 0);
  let total = totalOf();
  if (total > budget) {
    const order = sections.map((_, i) => i).sort((a, b) => sections[b]!.text.length - sections[a]!.text.length);
    let progress = true;
    while (total > budget && progress) {
      progress = false;
      for (const i of order) {
        if (total <= budget) break;
        const section = sections[i]!;
        const orig = section.text.length;
        const overflow = total - budget;
        const guess = Math.max(0, orig - overflow);
        const cutGuess = section.text.lastIndexOf("\n", guess);
        const keptGuess = cutGuess === -1 ? 0 : cutGuess;
        const markerLen = `\n[memory truncated: ${section.label} ${orig}->${keptGuess} chars]`.length;
        const want = Math.max(0, orig - overflow - markerLen);
        const cut = section.text.lastIndexOf("\n", want);
        const kept = section.text.slice(0, cut === -1 ? 0 : cut);
        const marker = `\n[memory truncated: ${section.label} ${orig}->${kept.length} chars]`;
        if (kept.length + marker.length >= orig) continue;
        section.text = kept + marker;
        reports[i]!.chars = section.text.length;
        reports[i]!.truncated = true;
        total = totalOf();
        progress = true;
      }
    }
  }

  const text = sections.map((s) => s.text).join("\n\n");
  return { text, files: reports, chars: text.length, truncated: reports.some((r) => r.truncated) };
}