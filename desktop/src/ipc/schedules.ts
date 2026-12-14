import { nextRun } from "../../core-dist/schedule/cron.js";
import { recomputeNext, type Scheduler } from "../../core-dist/schedule/scheduler.js";
import {
  loadSchedules,
  newScheduleId,
  updateSchedules,
  type ScheduleEntry,
} from "../../core-dist/schedule/store.js";
import {
  scheduleCreatePayload,
  scheduleTogglePayload,
  stringPayload,
} from "../ipc-payloads.js";
import { handler, type IpcRegistry } from "./registry.js";

export interface ScheduleDeps {
  dataDir(): string;
  workspace(): string | undefined;
  scheduler(): Scheduler | undefined;
}

const scheduleIdPayload = stringPayload("schedule id", 200);

export function registerScheduleHandlers(registry: IpcRegistry, deps: ScheduleDeps): void {
  registry.register("altiora:schedules", () => loadSchedules(deps.dataDir()));

  registry.register(
    "altiora:schedule-add",
    handler(scheduleCreatePayload, ({ name, cron, prompt, allow }) => {
      try {
        nextRun(cron, new Date());
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
      const entry = recomputeNext(
        {
          id: newScheduleId(),
          name,
          cron,
          prompt,
          cwd: deps.workspace() ?? process.cwd(),
          enabled: true,
          allow,
          createdAt: Date.now(),
        },
        Date.now(),
      );
      updateSchedules(deps.dataDir(), (entries) => [...entries, entry]);
      return { ok: true, entry };
    }),
  );

  registry.register(
    "altiora:schedule-remove",
    handler(scheduleIdPayload, (id) => {
      let found = false;
      updateSchedules(deps.dataDir(), (entries) => {
        const next = entries.filter((entry) => entry.id !== id);
        found = next.length !== entries.length;
        return found ? next : undefined;
      });
      return found ? { ok: true } : { ok: false, message: `schedule not found: ${id}` };
    }),
  );

  registry.register(
    "altiora:schedule-toggle",
    handler(scheduleTogglePayload, ({ id, enabled }) => {
      let found = false;
      updateSchedules(deps.dataDir(), (entries) => {
        if (!entries.some((entry) => entry.id === id)) return undefined;
        found = true;
        return entries.map((entry): ScheduleEntry =>
          entry.id === id ? recomputeNext({ ...entry, enabled }, Date.now()) : entry,
        );
      });
      return found ? { ok: true } : { ok: false, message: `schedule not found: ${id}` };
    }),
  );

  registry.register(
    "altiora:schedule-run",
    handler(scheduleIdPayload, (id) => {
      const scheduler = deps.scheduler();
      if (scheduler === undefined) return { ok: false, message: "scheduler not ready" };
      return scheduler.runNow(id);
    }),
  );
}
