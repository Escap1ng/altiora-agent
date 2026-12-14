export type PayloadResult<T> = { ok: true; value: T } | { ok: false; message: string };

export function workspacePathPayload(value: unknown): PayloadResult<string> {
  if (typeof value !== "string" || value.trim() === "") {
    return { ok: false, message: "invalid workspace path" };
  }
  return { ok: true, value };
}

export function sessionIdPayload(value: unknown): PayloadResult<string> {
  if (typeof value !== "string" || value === "") {
    return { ok: false, message: "invalid session id" };
  }
  return { ok: true, value };
}

export function renamePayload(value: unknown): PayloadResult<{ id: string; title: string }> {
  if (typeof value !== "object" || value === null) {
    return { ok: false, message: "invalid rename payload" };
  }
  const record = value as Record<string, unknown>;
  const id = sessionIdPayload(record["id"]);
  if (!id.ok) return id;
  if (typeof record["title"] !== "string") {
    return { ok: false, message: "invalid session title" };
  }
  return { ok: true, value: { id: id.value, title: record["title"] } };
}

export function modelTargetPayload(value: unknown): PayloadResult<string> {
  if (typeof value !== "string") return { ok: false, message: "invalid model target" };
  const target = value.trim();
  if (target === "" || target.length > 200) return { ok: false, message: "invalid model target" };
  return { ok: true, value: target };
}

const MEMORY_MAX_BYTES = 256 * 1024;

export function validateMemoryContent(buffer: Buffer): PayloadResult<string> {
  if (buffer.length === 0) return { ok: false, message: "memory file is empty" };
  if (buffer.length > MEMORY_MAX_BYTES) {
    return { ok: false, message: `memory file too large: ${buffer.length} bytes` };
  }
  if (buffer.includes(0)) return { ok: false, message: "memory file contains NUL bytes" };
  const content = buffer.toString("utf8");
  if (content.trim() === "") return { ok: false, message: "memory file is empty" };
  return { ok: true, value: content };
}
export function stringPayload(field: string, maxLength = 500): (value: unknown) => PayloadResult<string> {
  return (value) => {
    if (typeof value !== "string" || value.trim() === "") {
      return { ok: false, message: `invalid ${field}` };
    }
    if (value.length > maxLength) {
      return { ok: false, message: `${field} is too long` };
    }
    return { ok: true, value };
  };
}

export function promptPayload(value: unknown): PayloadResult<string> {
  if (typeof value !== "string" || value.trim() === "") {
    return { ok: false, message: "prompt must be a non-empty string" };
  }
  return { ok: true, value: value.trim() };
}

export function permissionModePayload(value: unknown): PayloadResult<string> {
  if (
    value !== "default" &&
    value !== "plan" &&
    value !== "unattended" &&
    value !== "auto" &&
    value !== "full"
  ) {
    return { ok: false, message: "invalid permission mode" };
  }
  return { ok: true, value };
}

export function workModePayload(value: unknown): PayloadResult<"main" | "research" | "modeling"> {
  if (value !== "main" && value !== "research" && value !== "modeling") {
    return { ok: false, message: `invalid work mode: ${String(value)}` };
  }
  return { ok: true, value };
}

export interface ModelSetupPayload {
  provider: string;
  model: string;
  baseUrl?: string;
  apiKey?: string;
}

export function modelSetupPayload(value: unknown): PayloadResult<ModelSetupPayload> {
  if (typeof value !== "object" || value === null) {
    return { ok: false, message: "invalid model configuration" };
  }
  const record = value as Record<string, unknown>;
  const provider = record["provider"];
  const model = record["model"];
  const baseUrl = record["baseUrl"];
  const apiKey = record["apiKey"];
  if (typeof provider !== "string" || provider.trim() === "" || provider.length > 64) {
    return { ok: false, message: "provider must be a non-empty string" };
  }
  if (typeof model !== "string" || model.trim() === "" || model.length > 200) {
    return { ok: false, message: "model must be a non-empty string" };
  }
  if (baseUrl !== undefined && (typeof baseUrl !== "string" || baseUrl.length > 500)) {
    return { ok: false, message: "baseUrl must be a string" };
  }
  if (apiKey !== undefined && (typeof apiKey !== "string" || apiKey.length > 1000)) {
    return { ok: false, message: "apiKey must be a string" };
  }
  return {
    ok: true,
    value: {
      provider,
      model,
      ...(typeof baseUrl === "string" ? { baseUrl } : {}),
      ...(typeof apiKey === "string" ? { apiKey } : {}),
    },
  };
}

export interface ScheduleCreatePayload {
  name: string;
  cron: string;
  prompt: string;
  allow: string[];
}

export function scheduleCreatePayload(value: unknown): PayloadResult<ScheduleCreatePayload> {
  if (typeof value !== "object" || value === null) return { ok: false, message: "invalid payload" };
  const record = value as Record<string, unknown>;
  const name = typeof record["name"] === "string" ? record["name"].trim() : "";
  const cron = typeof record["cron"] === "string" ? record["cron"].trim() : "";
  const prompt = typeof record["prompt"] === "string" ? record["prompt"].trim() : "";
  const allow = Array.isArray(record["allow"]) ? record["allow"].filter((v): v is string => typeof v === "string") : [];
  if (name === "" || cron === "" || prompt === "") return { ok: false, message: "name, cron and prompt are required" };
  if (name.length > 200 || cron.length > 200 || prompt.length > 4000) {
    return { ok: false, message: "schedule fields are too long" };
  }
  if (allow.length > 64) return { ok: false, message: "too many allow rules" };
  return { ok: true, value: { name, cron, prompt, allow } };
}

export function scheduleTogglePayload(value: unknown): PayloadResult<{ id: string; enabled: boolean }> {
  if (typeof value !== "object" || value === null) return { ok: false, message: "invalid payload" };
  const record = value as Record<string, unknown>;
  const id = record["id"];
  const enabled = record["enabled"];
  if (typeof id !== "string" || id === "" || typeof enabled !== "boolean") {
    return { ok: false, message: "invalid payload" };
  }
  return { ok: true, value: { id, enabled } };
}

export function confirmResponsePayload(value: unknown): PayloadResult<{ id: string; approved: boolean }> {
  if (typeof value !== "object" || value === null) return { ok: false, message: "invalid confirmation" };
  const record = value as Record<string, unknown>;
  const id = record["id"];
  const approved = record["approved"];
  if (typeof id !== "string" || id === "" || typeof approved !== "boolean") {
    return { ok: false, message: "invalid confirmation" };
  }
  return { ok: true, value: { id, approved } };
}

export function optionalCwdPayload(value: unknown): PayloadResult<string | undefined> {
  if (value === undefined || value === null) return { ok: true, value: undefined };
  if (typeof value !== "string") return { ok: false, message: "invalid terminal cwd" };
  return { ok: true, value: value.trim() === "" ? undefined : value };
}
