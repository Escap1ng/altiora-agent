import { execFile } from "node:child_process";
import { promisify } from "node:util";

const runFile = promisify(execFile);
const TIMEOUT_MS = 2500;

export interface ParsedStatus {
  branch: string;
  detached: boolean;
  ahead: number;
  behind: number;
  files: number;
  untracked: number;
}

export type GitStatus =
  | { repo: false }
  | {
      repo: true;
      branch: string;
      detached: boolean;
      files: number;
      untracked: number;
      insertions: number;
      deletions: number;
      ahead: number;
      behind: number;
    };

export function parseNumstat(input: string): { insertions: number; deletions: number } {
  let insertions = 0;
  let deletions = 0;
  for (const line of input.split("\n")) {
    if (line.trim() === "") continue;
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    const add = Number.parseInt(parts[0] ?? "", 10);
    const del = Number.parseInt(parts[1] ?? "", 10);
    if (Number.isInteger(add)) insertions += add;
    if (Number.isInteger(del)) deletions += del;
  }
  return { insertions, deletions };
}

export function parsePorcelain(input: string): ParsedStatus {
  const lines = input.split("\n").filter((line) => line !== "");
  let branch = "";
  let detached = false;
  let ahead = 0;
  let behind = 0;
  let files = 0;
  let untracked = 0;
  for (const line of lines) {
    if (line.startsWith("## ")) {
      const header = line.slice(3);
      if (header.startsWith("No commits yet on ")) {
        branch = header.slice("No commits yet on ".length);
      } else if (header.startsWith("HEAD (no branch)")) {
        branch = "detached";
        detached = true;
      } else {
        branch = header.split("...")[0]?.split(" ")[0] ?? header;
      }
      const aheadMatch = /ahead (\d+)/.exec(header);
      if (aheadMatch !== null) ahead = Number(aheadMatch[1] ?? 0);
      const behindMatch = /behind (\d+)/.exec(header);
      if (behindMatch !== null) behind = Number(behindMatch[1] ?? 0);
      continue;
    }
    files += 1;
    if (line.startsWith("??")) untracked += 1;
  }
  return { branch, detached, ahead, behind, files, untracked };
}

async function git(cwd: string, args: string[]): Promise<string | undefined> {
  try {
    const { stdout } = await runFile("git", ["-C", cwd, ...args], {
      timeout: TIMEOUT_MS,
      maxBuffer: 1_000_000,
      windowsHide: true,
    });
    return stdout;
  } catch {
    return undefined;
  }
}

export async function readGitStatus(cwd: string): Promise<GitStatus> {
  const inside = await git(cwd, ["rev-parse", "--is-inside-work-tree"]);
  if (inside === undefined || inside.trim() !== "true") return { repo: false };
  const porcelain = await git(cwd, ["status", "--porcelain=v1", "--branch"]);
  if (porcelain === undefined) return { repo: false };
  const parsed = parsePorcelain(porcelain);
  const unstaged = parseNumstat((await git(cwd, ["diff", "--numstat"])) ?? "");
  const staged = parseNumstat((await git(cwd, ["diff", "--cached", "--numstat"])) ?? "");
  return {
    repo: true,
    branch: parsed.branch === "" ? "detached" : parsed.branch,
    detached: parsed.detached,
    files: parsed.files,
    untracked: parsed.untracked,
    insertions: unstaged.insertions + staged.insertions,
    deletions: unstaged.deletions + staged.deletions,
    ahead: parsed.ahead,
    behind: parsed.behind,
  };
}