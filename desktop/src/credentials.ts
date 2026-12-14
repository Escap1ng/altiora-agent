import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { safeStorage } from "electron";
import { resolveAppPaths } from "../core-dist/config/paths.js";

export function readJsonObject(file: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function credentialsFile(env: NodeJS.ProcessEnv): string {
  return join(resolveAppPaths(env).configDir, "credentials.json");
}

export async function storedCredentials(env: NodeJS.ProcessEnv = process.env): Promise<Record<string, string>> {
  const keys: Record<string, string> = {};
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return keys;
  for (const [name, value] of Object.entries(readJsonObject(credentialsFile(env)))) {
    if (typeof value !== "string") continue;
    try {
      let decrypted = await safeStorage.decryptStringAsync(Buffer.from(value, "base64"));
      if (decrypted.shouldReEncrypt) decrypted = await safeStorage.decryptStringAsync(Buffer.from(value, "base64"));
      keys[name] = decrypted.result;
    } catch {
      continue;
    }
  }
  return keys;
}

export async function runtimeEnv(env: NodeJS.ProcessEnv = process.env): Promise<NodeJS.ProcessEnv> {
  return { ...(await storedCredentials(env)), ...env };
}

export async function saveCredential(
  name: string,
  key: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    return { ok: false, message: `secure storage is unavailable; set ${name} in the environment instead` };
  }
  const file = credentialsFile(env);
  const entries = readJsonObject(file);
  entries[name] = (await safeStorage.encryptStringAsync(key)).toString("base64");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(entries, null, 2)}\n`, "utf8");
  return { ok: true };
}
