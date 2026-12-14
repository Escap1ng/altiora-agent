import { deleteSession, renameSession } from "../../core-dist/session/store.js";
import { renamePayload, sessionIdPayload } from "../ipc-payloads.js";
import { requireService, type ServiceSource } from "./context.js";
import { handler, type IpcRegistry } from "./registry.js";

export type SessionDeps = ServiceSource;

export function registerSessionHandlers(registry: IpcRegistry, deps: SessionDeps): void {
  registry.register("altiora:sessions", () => deps.service()?.sessions() ?? []);

  registry.register(
    "altiora:open-session",
    handler(sessionIdPayload, (id) => {
      const access = requireService(deps);
      if (!access.ok) return access;
      return access.service.openSession(id);
    }),
  );

  registry.register("altiora:new-session", () => {
    const access = requireService(deps);
    if (!access.ok) return access;
    return access.service.newSession();
  });

  registry.register(
    "altiora:session-rename",
    handler(renamePayload, ({ id, title }) => {
      const access = requireService(deps);
      if (!access.ok) return access;
      try {
        renameSession(access.service.sessionDirectory(), id, title);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    }),
  );

  registry.register(
    "altiora:session-delete",
    handler(sessionIdPayload, (id) => {
      const access = requireService(deps);
      if (!access.ok) return access;
      if (access.service.isRunning()) return { ok: false, message: "stop the current turn first" };
      if (id === access.service.state().sessionId) {
        return { ok: false, message: "cannot delete the open session" };
      }
      try {
        deleteSession(access.service.sessionDirectory(), id);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    }),
  );
}
