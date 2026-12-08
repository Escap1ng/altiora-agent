import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, posix, win32 } from "node:path";
import { isInside } from "../tools/path-guard.ts";
import { parseRecords, serializeRecord, type Rec } from "./records.ts";
import { sessionPath, sidecarSessionId } from "./log.ts";

export const DEFAULT_MAX_CHECKPOINTS = 50;

export interface CheckpointOptions {
  directory: string;
  sessionId: string;
  workspace: string;
  platform: NodeJS.Platform;
  maxCheckpoints?: number;
}

export interface CheckpointEntry {
  path: string;
  existed: boolean;
  stored?: string;
}

export interface CheckpointManifest {
  v: 1;
  seq: number;
  ts: number;
  sessionId: string;
  callId: string;
  tool: string;
  step: number;
  workspace: string;
  entries: CheckpointEntry[];
}

export interface RewindResult {
  seq: number;
  restored: string[];
  removed: string[];
  droppedRecords: number;
  droppedCheckpoints: number;
}

function pathsFor(platform: NodeJS.Platform) {
  return platform === "win32" ? win32 : posix;
}

export function checkpointRoot(directory: string, sessionId: string): string {
  return join(directory, `${sessionId}.checkpoints`);
}

function checkpointDir(root: string, seq: number): string {
  return join(root, String(seq).padStart(6, "0"));
}

async function checkpointSeqs(root: string): Promise<number[]> {
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return [];
  }
  return names
    .filter((name) => /^\d{6}$/.test(name))
    .map((name) => Number(name))
    .sort((left, right) => left - right);
}

async function readManifest(root: string, seq: number): Promise<CheckpointManifest | undefined> {
  try {
    const raw = await readFile(join(checkpointDir(root, seq), "manifest.json"), "utf8");
    const parsed = JSON.parse(raw) as CheckpointManifest;
    return parsed.v === 1 ? parsed : undefined;
  } catch {
    return undefined;
  }
}

async function prune(root: string, max: number): Promise<void> {
  const seqs = await checkpointSeqs(root);
  for (const seq of seqs.slice(0, Math.max(0, seqs.length - max))) {
    await rm(checkpointDir(root, seq), { recursive: true, force: true });
  }
}

export async function snapshotResources(
  resources: readonly string[],
  info: { callId: string; tool: string; step: number },
  options: CheckpointOptions,
): Promise<CheckpointManifest> {
  const paths = pathsFor(options.platform);
  const root = checkpointRoot(options.directory, options.sessionId);
  await mkdir(root, { recursive: true });
  const existing = await checkpointSeqs(root);
  const seq = (existing.at(-1) ?? 0) + 1;
  const dir = checkpointDir(root, seq);
  const filesDir = join(dir, "files");
  await mkdir(filesDir, { recursive: true });

  const entries: CheckpointEntry[] = [];
  const seen = new Set<string>();
  for (const resource of resources) {
    const key = options.platform === "win32" ? resource.toLowerCase() : resource;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!paths.isAbsolute(resource) || !isInside(options.workspace, resource, options.platform)) continue;
    let info2;
    try {
      info2 = await stat(resource);
    } catch {
      entries.push({ path: resource, existed: false });
      continue;
    }
    if (!info2.isFile()) continue;
    const stored = join("files", String(entries.length));
    await copyFile(resource, join(dir, stored));
    entries.push({ path: resource, existed: true, stored });
  }

  const manifest: CheckpointManifest = {
    v: 1,
    seq,
    ts: Date.now(),
    sessionId: options.sessionId,
    callId: info.callId,
    tool: info.tool,
    step: info.step,
    workspace: options.workspace,
    entries,
  };
  await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest), "utf8");
  await prune(root, options.maxCheckpoints ?? DEFAULT_MAX_CHECKPOINTS);
  return manifest;
}

async function restoreEntry(dir: string, entry: CheckpointEntry): Promise<"restored" | "removed"> {
  if (entry.existed) {
    if (entry.stored === undefined) throw new Error(`checkpoint missing stored copy for ${entry.path}`);
    const source = join(dir, entry.stored);
    await mkdir(dirname(entry.path), { recursive: true });
    await copyFile(source, entry.path);
    return "restored";
  }
  try {
    const info = await stat(entry.path);
    if (info.isFile()) await rm(entry.path, { force: true });
  } catch {
    // absent already
  }
  return "removed";
}

function truncateLog(
  raw: string,
  manifest: CheckpointManifest,
): { text: string; dropped: number; droppedRecords: Rec[] } {
  const records = parseRecords(raw);
  const wanted = [
    (record: Rec) => record.t === "tool/call" && record.callId === manifest.callId,
    (record: Rec) => record.t === "checkpoint" && record.callId === manifest.callId && record.seq === manifest.seq,
  ];
  for (const match of wanted) {
    const index = records.findIndex(match);
    if (index < 0) continue;
    const kept = records.slice(0, index);
    return {
      text: kept.map((record) => serializeRecord(record)).join(""),
      dropped: records.length - kept.length,
      droppedRecords: records.slice(index),
    };
  }
  throw new Error(`checkpoint anchor not found in session log: ${manifest.callId}`);
}

export async function rewindSession(options: {
  directory: string;
  sessionId: string;
  to?: number | undefined;
}): Promise<RewindResult> {
  const root = checkpointRoot(options.directory, options.sessionId);
  const seqs = await checkpointSeqs(root);
  if (seqs.length === 0) throw new Error(`no checkpoints for session ${options.sessionId}`);
  const seq = options.to ?? seqs.at(-1)!;
  const manifest = await readManifest(root, seq);
  if (manifest === undefined) throw new Error(`checkpoint not found: ${seq}`);

  const dir = checkpointDir(root, seq);
  const restored: string[] = [];
  const removed: string[] = [];
  for (const entry of manifest.entries) {
    if (!isInside(manifest.workspace, entry.path, process.platform)) {
      throw new Error(`checkpoint path escapes its workspace: ${entry.path}`);
    }
    const outcome = await restoreEntry(dir, entry);
    (outcome === "restored" ? restored : removed).push(entry.path);
  }

  const logFile = sessionPath(options.directory, options.sessionId);
  const raw = await readFile(logFile, "utf8");
  const { text, dropped, droppedRecords } = truncateLog(raw, manifest);
  await writeFile(`${logFile}.tmp`, text, "utf8");
  await rename(`${logFile}.tmp`, logFile);

  for (const record of droppedRecords) {
    if (record.t !== "tool/call" || record.name !== "task") continue;
    await rm(sessionPath(options.directory, sidecarSessionId(options.sessionId, record.callId)), {
      force: true,
    });
  }

  const droppedCheckpoints = seqs.filter((value) => value >= seq).length;
  for (const value of seqs) {
    if (value >= seq) await rm(checkpointDir(root, value), { recursive: true, force: true });
  }
  return { seq, restored, removed, droppedRecords: dropped, droppedCheckpoints };
}
