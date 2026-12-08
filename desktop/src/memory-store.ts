import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { validateMemoryContent } from "./ipc-payloads.js";

export type ExportOutcome = { ok: true; bytes: number } | { ok: false; message: string };
export type ImportOutcome =
  | { ok: true; backupPath: string | undefined; bytes: number }
  | { ok: false; message: string };

export function exportMemory(source: string, target: string): ExportOutcome {
  let content: string;
  try {
    content = readFileSync(source, "utf8");
  } catch {
    return { ok: false, message: "no global memory yet" };
  }
  try {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content, "utf8");
    return { ok: true, bytes: Buffer.byteLength(content, "utf8") };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

export function importMemory(source: string, target: string, backupDir: string): ImportOutcome {
  let buffer: Buffer;
  try {
    buffer = readFileSync(source);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  const validated = validateMemoryContent(buffer);
  if (!validated.ok) return validated;
  let backupPath: string | undefined;
  try {
    if (existsSync(target)) {
      mkdirSync(backupDir, { recursive: true });
      backupPath = join(backupDir, `AGENTS.md.${Date.now()}.md`);
      copyFileSync(target, backupPath);
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, validated.value, "utf8");
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  return { ok: true, backupPath, bytes: buffer.length };
}