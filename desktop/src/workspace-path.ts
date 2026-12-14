import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

export function resolveWithinRoot(root: string, target: string): { absolute: string } | undefined {
  const absolute = resolve(root, target.replaceAll("\\", "/"));
  const rel = relative(root, absolute);
  if (rel === "") return { absolute };
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return undefined;
  return { absolute };
}

export type RealPathResult =
  | { ok: true; absolute: string }
  | { ok: false; reason: "escape" | "missing" };

export async function resolveRealWithinRoot(root: string, target: string): Promise<RealPathResult> {
  const lexical = resolveWithinRoot(root, target);
  if (lexical === undefined) return { ok: false, reason: "escape" };
  let realRoot: string;
  let realTarget: string;
  try {
    realRoot = await realpath(resolve(root));
  } catch {
    return { ok: false, reason: "missing" };
  }
  try {
    realTarget = await realpath(lexical.absolute);
  } catch {
    return { ok: false, reason: "missing" };
  }
  if (resolveWithinRoot(realRoot, relative(realRoot, realTarget)) === undefined) {
    return { ok: false, reason: "escape" };
  }
  return { ok: true, absolute: realTarget };
}
