import type { AgentService } from "../agent.js";

export interface ServiceSource {
  service(): AgentService | undefined;
  startupError(): string | undefined;
}

export function requireService(
  source: ServiceSource,
): { ok: true; service: AgentService } | { ok: false; message: string } {
  const service = source.service();
  if (service === undefined) {
    return { ok: false, message: source.startupError() ?? "starting" };
  }
  return { ok: true, service };
}
