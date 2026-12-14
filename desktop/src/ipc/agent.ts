import { join } from "node:path";
import { exportMemory, importMemory } from "../memory-store.js";
import {
  confirmResponsePayload,
  modelSetupPayload,
  modelTargetPayload,
  permissionModePayload,
  promptPayload,
  workModePayload,
  type ModelSetupPayload,
} from "../ipc-payloads.js";
import { requireService, type ServiceSource } from "./context.js";
import { handler, type IpcRegistry } from "./registry.js";

export interface AgentDeps extends ServiceSource {
  gitStatus(workspace: string): Promise<unknown>;
  applyTitlebarTheme(theme: "light" | "dark"): unknown;
  presets(): unknown[];
  configureModel(input: ModelSetupPayload): Promise<unknown>;
  pickSavePath(defaultName: string): Promise<string | undefined>;
  pickOpenPath(): Promise<string | undefined>;
  paths(): { memoryFile: string; configDir: string };
}

export function registerAgentHandlers(registry: IpcRegistry, deps: AgentDeps): void {
  registry.register("altiora:state", () => {
    const access = requireService(deps);
    if (!access.ok) return access;
    return { ok: true, state: access.service.state() };
  });

  registry.register("altiora:catalog", () => {
    const access = requireService(deps);
    if (!access.ok) return access;
    return { ok: true, ...access.service.catalog() };
  });

  registry.register(
    "altiora:run",
    handler(promptPayload, (prompt) => {
      const access = requireService(deps);
      if (!access.ok) return access;
      return access.service.run(prompt);
    }),
  );

  registry.register("altiora:abort", () => {
    deps.service()?.abort();
    return { ok: true };
  });

  registry.register("altiora:git-status", async () => {
    const access = requireService(deps);
    if (!access.ok) return access;
    try {
      const status = await deps.gitStatus(access.service.state().workspace);
      return { ok: true, status };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });

  registry.register("altiora:titlebar-theme", (theme: unknown) => {
    return deps.applyTitlebarTheme(theme === "dark" ? "dark" : "light");
  });

  registry.register(
    "altiora:set-mode",
    handler(permissionModePayload, (mode) => {
      const access = requireService(deps);
      if (!access.ok) return access;
      access.service.setMode(mode as Parameters<typeof access.service.setMode>[0]);
      return { ok: true, mode };
    }),
  );

  registry.register(
    "altiora:set-work-mode",
    handler(workModePayload, (mode) => {
      const access = requireService(deps);
      if (!access.ok) return access;
      access.service.setWorkMode(mode);
      return { ok: true, mode };
    }),
  );

  registry.register(
    "altiora:set-model",
    handler(modelTargetPayload, (target) => {
      const access = requireService(deps);
      if (!access.ok) return access;
      return access.service.switchModel(target);
    }),
  );

  registry.register("altiora:model-presets", () => ({ ok: true, presets: deps.presets() }));

  registry.register(
    "altiora:configure-model",
    handler(modelSetupPayload, (input) => deps.configureModel(input)),
  );

  registry.register(
    "altiora:confirm-response",
    handler(confirmResponsePayload, ({ id, approved }) => {
      return { ok: deps.service()?.resolveConfirm(id, approved) ?? false };
    }),
  );

  registry.register("altiora:memory-export", async () => {
    const target = await deps.pickSavePath("altiora-AGENTS.md");
    if (target === undefined) return { canceled: true };
    const outcome = exportMemory(deps.paths().memoryFile, target);
    return outcome.ok ? { ok: true, path: target, bytes: outcome.bytes } : outcome;
  });

  registry.register("altiora:memory-import", async () => {
    const source = await deps.pickOpenPath();
    if (source === undefined) return { canceled: true };
    const paths = deps.paths();
    const outcome = importMemory(source, paths.memoryFile, join(paths.configDir, "backups"));
    return outcome.ok
      ? { ok: true, path: paths.memoryFile, backupPath: outcome.backupPath, bytes: outcome.bytes }
      : outcome;
  });
}
