import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { checkpointRoot } from "./checkpoints.ts";
import { openSession, sessionPath } from "./log.ts";
import { parseRecords } from "./records.ts";

export interface SessionSummary {
  id: string;
  path: string;
  cwd: string;
  model: string;
  title: string;
  updatedAt: number;
  records: number;
}

export function sessionTitle(records: readonly { t: string; input?: unknown }[]): string {
  for (const record of records) {
    if (record.t !== "turn/start" || typeof record.input !== "string") continue;
    const line = (record.input.trim().split("\n")[0] ?? "").trim();
    if (line === "") continue;
    return line.length > 60 ? `${line.slice(0, 57)}...` : line;
  }
  return "";
}

export function listSessions(directory: string): SessionSummary[] {
  if (!existsSync(directory)) return [];
  const summaries: SessionSummary[] = [];
  for (const name of readdirSync(directory)) {
    if (!name.endsWith(".jsonl")) continue;
    const id = name.slice(0, -".jsonl".length);
    const path = join(directory, name);
    const records = parseRecords(readFileSync(path, "utf8"));
    const start = records.find((record) => record.t === "session/start");
    let title = sessionTitle(records);
    for (const record of records) {
      if (record.t === "session/rename") title = record.title;
    }
    summaries.push({
      id,
      path,
      cwd: start !== undefined && start.t === "session/start" ? start.cwd : "",
      model: start !== undefined && start.t === "session/start" ? start.model : "",
      title,
      updatedAt: statSync(path).mtimeMs,
      records: records.length,
    });
  }
  return summaries.sort((left, right) => right.updatedAt - left.updatedAt);
}

export function latestSession(directory: string): SessionSummary | undefined {
  return listSessions(directory)[0];
}

export function resolveSessionPath(directory: string, id: string): string {
  return sessionPath(directory, id);
}

export function renameSession(directory: string, id: string, title: string): void {
  const trimmed = title.trim();
  if (trimmed === "") throw new Error("session title must be a non-empty string");
  if (trimmed.length > 60) throw new Error(`session title exceeds 60 characters: ${trimmed.length}`);
  openSession(directory, id).append({ t: "session/rename", title: trimmed });
}

export function deleteSession(directory: string, id: string): void {
  const path = sessionPath(directory, id);
  rmSync(path, { force: true });
  rmSync(checkpointRoot(directory, id), { recursive: true, force: true });
  if (!existsSync(directory)) return;
  const prefix = `${id}.agent-`;
  for (const name of readdirSync(directory)) {
    if (name.startsWith(prefix) && name.endsWith(".jsonl")) rmSync(join(directory, name), { force: true });
  }
}
