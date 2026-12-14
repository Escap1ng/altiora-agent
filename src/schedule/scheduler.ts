import { mkdirSync } from "node:fs";
import { Writable } from "node:stream";
import { resolveAppPaths, sessionDirFor } from "../config/paths.ts";
import { toHarnessError } from "../core/errors.ts";
import { runTurn } from "../runtime/runner.ts";
import { buildRuntime, prepareSession, providerRecordName } from "../runtime/runtime.ts";
import { fingerprintConfig } from "../session/spec.ts";
import { nextRun } from "./cron.ts";
import { loadSchedules, updateSchedules, type ScheduleEntry } from "./store.ts";

export interface SchedulerOptions {
  env: NodeJS.ProcessEnv;
  version: string;
  intervalMs?: number;
  onRun?: (entry: ScheduleEntry, ok: boolean, detail: string) => void;
}

export interface RunOutcome {
  ok: boolean;
  sessionId?: string;
  error?: string;
}

const silent = new Writable({
  write(_chunk, _encoding, callback) {
    callback();
  },
});

export async function runScheduleEntry(entry: ScheduleEntry, options: SchedulerOptions): Promise<RunOutcome> {
  const built = await buildRuntime(
    { cwd: entry.cwd, env: options.env, stderr: silent, version: options.version },
    { "permission-mode": "unattended", allow: entry.allow },
  );
  if (!built.ok) return { ok: false, error: "cannot build runtime (missing model or api key?)" };
  const { config, registry } = built.runtime;

  const directory = sessionDirFor(entry.cwd, resolveAppPaths(options.env));
  mkdirSync(directory, { recursive: true });
  let session;
  try {
    session = prepareSession({
      directory,
      cwd: entry.cwd,
      model: config.model,
      provider: providerRecordName(config.provider),
      version: options.version,
      resumeId: undefined,
      forkId: undefined,
      spec: { toolNames: registry.names(), configFingerprint: fingerprintConfig(config) },
    });
  } catch (error) {
    built.runtime.mcp?.close();
    return { ok: false, error: toHarnessError(error, "config").message };
  }

  const controller = new AbortController();
  try {
    const result = await runTurn(entry.prompt, {
      runtime: built.runtime,
      session,
      cwd: entry.cwd,
      signal: controller.signal,
      version: options.version,
      sessionDirectory: directory,
      turn: session.turn,
    });
    const ok = result.stopReason === "completed";
    return ok ? { ok, sessionId: session.id } : { ok: false, sessionId: session.id, error: result.stopReason };
  } catch (error) {
    return { ok: false, sessionId: session.id, error: toHarnessError(error, "provider").message };
  } finally {
    built.runtime.mcp?.close();
  }
}

export function recomputeNext(entry: ScheduleEntry, now: number): ScheduleEntry {
  try {
    return { ...entry, nextRunAt: nextRun(entry.cron, new Date(now)).getTime() };
  } catch {
    return { ...entry, nextRunAt: undefined };
  }
}

export class Scheduler {
  private timer: NodeJS.Timeout | undefined;
  private readonly running = new Set<string>();
  private readonly dataDir: string;
  private readonly options: SchedulerOptions;

  constructor(options: SchedulerOptions) {
    this.options = options;
    this.dataDir = resolveAppPaths(options.env).dataDir;
  }

  start(): void {
    if (this.timer !== undefined) return;
    this.timer = setInterval(() => void this.tick(), this.options.intervalMs ?? 15000);
    void this.tick();
  }

  stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  list(): ScheduleEntry[] {
    return loadSchedules(this.dataDir);
  }

  async runNow(id: string): Promise<RunOutcome> {
    const entries = this.list();
    const entry = entries.find((candidate) => candidate.id === id);
    if (entry === undefined) return { ok: false, error: `schedule not found: ${id}` };
    return this.execute(entry);
  }

  async tick(now: number = Date.now()): Promise<void> {
    const entries = this.list();
    const due = entries.filter(
      (entry) =>
        entry.enabled &&
        entry.nextRunAt !== undefined &&
        entry.nextRunAt <= now &&
        !this.running.has(entry.id),
    );
    const outcomes = new Map<string, RunOutcome>();
    for (const entry of due) {
      outcomes.set(entry.id, await this.execute(entry));
    }
    updateSchedules(this.dataDir, (current) => {
      let changed = false;
      const updated = current.map((entry) => {
        const outcome = outcomes.get(entry.id);
        if (outcome !== undefined) {
          changed = true;
          return recomputeNext(
            {
              ...entry,
              lastRunAt: now,
              lastStatus: outcome.ok ? "ok" : "error",
              ...(outcome.sessionId === undefined ? {} : { lastSessionId: outcome.sessionId }),
              ...(outcome.error === undefined ? {} : { lastError: outcome.error }),
            },
            now,
          );
        }
        if (entry.enabled && entry.nextRunAt === undefined) {
          changed = true;
          return recomputeNext(entry, now);
        }
        return entry;
      });
      return changed ? updated : undefined;
    });
  }

  private async execute(entry: ScheduleEntry): Promise<RunOutcome> {
    this.running.add(entry.id);
    try {
      const outcome = await runScheduleEntry(entry, this.options);
      this.options.onRun?.(entry, outcome.ok, outcome.error ?? "");
      return outcome;
    } finally {
      this.running.delete(entry.id);
    }
  }
}