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