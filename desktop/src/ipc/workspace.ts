import { readFile, readdir, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { listSessions } from "../../core-dist/session/store.js";
import { sessionDirFor } from "../../core-dist/config/paths.js";
import type { AppPaths } from "../../core-dist/config/paths.js";
import { workspacePathPayload } from "../ipc-payloads.js";
import { resolveRealWithinRoot, resolveWithinRoot } from "../workspace-path.js";
import { requireService, type ServiceSource } from "./context.js";
import { handler, type IpcRegistry } from "./registry.js";

export interface WorkspaceDeps extends ServiceSource {
  isRunning(): boolean;
  paths(): AppPaths;
  switchWorkspace(
    cwd: string,
  ): Promise<{ ok: true; state: unknown } | { ok: false; message: string }>;
  pickDirectory(title: string): Promise<string | undefined>;
  openPath(path: string): Promise<string>;
}

function pathError(reason: "escape" | "missing", target: string): { ok: false; message: string } {
  return reason === "escape"
    ? { ok: false, message: "path escapes the workspace" }
    : { ok: false, message: `path not found: ${target}` };
}

export function registerWorkspaceHandlers(registry: IpcRegistry, deps: WorkspaceDeps): void {
  registry.register("altiora:pick-workspace", async () => {
    if (deps.isRunning()) return { ok: false, message: "stop the current turn first" };
    const cwd = await deps.pickDirectory("Choose a workspace");
    if (cwd === undefined) return { canceled: true };
    return deps.switchWorkspace(cwd);
  });

  registry.register("altiora:pick-folder", async () => {
    const path = await deps.pickDirectory("Choose a folder");
    if (path === undefined) return { canceled: true };
    return { ok: true, path };
  });

  registry.register(
    "altiora:open-workspace",
    handler(workspacePathPayload, async (path) => {
      if (deps.isRunning()) return { ok: false, message: "stop the current turn first" };
      const cwd = resolve(path);
      try {
        if (!(await stat(cwd)).isDirectory()) return { ok: false, message: "not a directory" };
      } catch {
        return { ok: false, message: `workspace not found: ${cwd}` };
      }
      return deps.switchWorkspace(cwd);
    }),
  );

  registry.register(
    "altiora:workspace-info",
    handler(workspacePathPayload, (path) => {
      try {
        const count = listSessions(sessionDirFor(resolve(path), deps.paths())).length;
        return { ok: true, count };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    }),
  );

  registry.register(
    "altiora:workspace-sessions",
    handler(workspacePathPayload, (path) => {
      try {
        const sessions = listSessions(sessionDirFor(resolve(path), deps.paths()));
        return { ok: true, sessions };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    }),
  );

  registry.register("altiora:list-dir", async (target: unknown) => {
    const access = requireService(deps);
    if (!access.ok) return access;
    const relativePath = typeof target === "string" ? target : "";
    const root = access.service.state().workspace;
    if (resolveWithinRoot(root, relativePath) === undefined) {
      return { ok: false, message: "path escapes the workspace" };
    }
    const resolved = await resolveRealWithinRoot(root, relativePath);
    if (!resolved.ok) return pathError(resolved.reason, relativePath === "" ? "." : relativePath);
    try {
      const dirents = await readdir(resolved.absolute, { withFileTypes: true });
      const entries = dirents
        .map((entry) => ({
          name: entry.name,
          path: relativePath === "" ? entry.name : `${relativePath}/${entry.name}`,
          type: entry.isDirectory() ? "dir" : "file",
        }))
        .sort((left, right) =>
          left.type === right.type
            ? left.name.localeCompare(right.name)
            : left.type === "dir"
              ? -1
              : 1,
        )
        .slice(0, 500);
      return { ok: true, entries };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });

  registry.register("altiora:read-file", async (target: unknown) => {
    const access = requireService(deps);
    if (!access.ok) return access;
    if (typeof target !== "string" || target === "") return { ok: false, message: "invalid file path" };
    const root = access.service.state().workspace;
    const resolved = await resolveRealWithinRoot(root, target);
    if (!resolved.ok) return pathError(resolved.reason, target);
    try {
      const info = await stat(resolved.absolute);
      if (!info.isFile()) return { ok: false, message: "not a file" };
      if (info.size > 512 * 1024) {
        return { ok: false, message: `file is too large to preview (${info.size} bytes)` };
      }
      const buffer = await readFile(resolved.absolute);
      if (buffer.includes(0)) return { ok: false, message: "binary file" };
      return { ok: true, content: buffer.toString("utf8"), path: target };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });

  registry.register("altiora:open-folder", async (target: unknown) => {
    const access = requireService(deps);
    if (!access.ok) return access;
    const root = access.service.state().workspace;
    const rel = typeof target === "string" ? target : "";
    const resolved = await resolveRealWithinRoot(root, rel);
    if (!resolved.ok) return pathError(resolved.reason, rel === "" ? "." : rel);
    const error = await deps.openPath(resolved.absolute);
    return error === "" ? { ok: true } : { ok: false, message: error };
  });

  registry.register(
    "altiora:open-folder-at",
    handler(workspacePathPayload, async (target) => {
      const absolute = resolve(target);
      try {
        if (!(await stat(absolute)).isDirectory()) return { ok: false, message: "not a directory" };
      } catch {
        return { ok: false, message: `workspace not found: ${absolute}` };
      }
      const error = await deps.openPath(absolute);
      return error === "" ? { ok: true } : { ok: false, message: error };
    }),
  );
}
