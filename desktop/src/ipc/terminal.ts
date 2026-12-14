import { optionalCwdPayload, stringPayload } from "../ipc-payloads.js";
import { resolveWithinRoot } from "../workspace-path.js";
import { handler, type IpcRegistry } from "./registry.js";

export interface TerminalEvents {
  data: (chunk: string) => void;
  exit: (code: number | null) => void;
}

export interface TerminalDeps {
  workspaceRoot(): string | undefined;
  start(cwd: string, events: TerminalEvents): unknown;
  write(line: string): boolean;
  stop(): void;
  emit(channel: string, payload: unknown): void;
}

const linePayload = stringPayload("terminal input", 100000);

export function registerTerminalHandlers(registry: IpcRegistry, deps: TerminalDeps): void {
  registry.register(
    "altiora:terminal-start",
    handler(optionalCwdPayload, (target) => {
      const root = deps.workspaceRoot() ?? process.cwd();
      const resolved = resolveWithinRoot(root, target ?? "");
      if (resolved === undefined) return { ok: false, message: "cwd escapes the workspace" };
      return deps.start(resolved.absolute, {
        data: (chunk) => deps.emit("altiora:terminal-data", chunk),
        exit: (code) => deps.emit("altiora:terminal-exit", code),
      });
    }),
  );

  registry.register(
    "altiora:terminal-input",
    handler(linePayload, (line) => ({ ok: deps.write(line) })),
  );

  registry.register("altiora:terminal-stop", () => {
    deps.stop();
    return { ok: true };
  });
}
