import { isAbsolute, relative, resolve } from "node:path";
import type { PermissionMode, PermissionRule } from "../config/schema.ts";
import { matchesResource, normalizeRules } from "./rules.ts";

export interface PermissionRequest {
  tool: string;
  resources: string[];
  readOnly: boolean;
}

export interface PermissionDecision {
  effect: "allow" | "ask" | "deny";
  reason: string;
  ruleId?: string;
}

export interface PermissionEngine {
  decide(request: PermissionRequest): PermissionDecision;
  setMode(mode: PermissionMode): void;
}

const PRIORITY: Record<PermissionDecision["effect"], number> = { allow: 0, ask: 1, deny: 2 };

const RISKY_COMMAND =
  /(^|[\s;&|])(rm|del|erase|rmdir|format|shutdown|taskkill|kill|pkill|curl|wget|ssh|scp|chmod|chown)(\s|$)|git\s+push\b|git\s+clean\b|git\s+reset\s+--hard|git\s+(checkout|restore)\s+--|npm\s+(install|i|publish)\b|pnpm\s+(install|add|publish)\b|yarn\s+(install|add|publish)\b|pip\s+install\b/i;

function escapesWorkspace(resource: string, cwd: string): boolean {
  const relativePath = relative(cwd, resolve(cwd, resource));
  return relativePath !== "" && (relativePath.startsWith("..") || isAbsolute(relativePath));
}

function riskyRequest(request: PermissionRequest, cwd: string): boolean {
  if (request.tool === "bash") {
    return request.resources.some((resource) => RISKY_COMMAND.test(resource));
  }
  if (request.tool.startsWith("mcp_")) return true;
  if (request.resources.length === 0) return true;
  return request.resources.some((resource) => escapesWorkspace(resource, cwd));
}

export interface EngineOptions {
  mode: PermissionMode;
  rules: PermissionRule[];
  cwd: string;
  platform: NodeJS.Platform;
}

export function createPermissionEngine(options: EngineOptions): PermissionEngine {
  const rules = normalizeRules(options.rules);
  let mode = options.mode;

  return {
    setMode(next) {
      mode = next;
    },
    decide(request) {
      const matching = rules.filter(
        (rule) =>
          rule.tool === request.tool &&
          (rule.pattern === undefined ||
            request.resources.some((resource) =>
              matchesResource(rule.pattern!, resource, options.cwd, options.platform),
            )),
      );

      let effect: PermissionDecision["effect"];
      let reason: string;
      let ruleId: string | undefined;

      if (matching.length > 0) {
        const best = matching.reduce((current, candidate) =>
          PRIORITY[candidate.effect] >= PRIORITY[current.effect] ? candidate : current,
        );
        effect = best.effect;
        reason = `${best.effect} by rule ${best.tool}${best.pattern === undefined ? "" : `(${best.pattern})`}`;
        ruleId = best.id;
      } else if (request.readOnly) {
        effect = "allow";
        reason = "read-only tool";
      } else if (mode === "default" || mode === "auto" || mode === "full") {
        effect = "ask";
        reason = "no matching rule";
      } else {
        effect = "deny";
        reason = `${mode} mode`;
      }

      if (mode === "plan" && !request.readOnly) {
        return { effect: "deny", reason: "plan mode blocks writes" };
      }
      if (mode === "unattended" && effect === "ask") {
        return { effect: "deny", reason: `${reason}; unattended mode turns ask into deny` };
      }
      if (mode === "auto" && effect === "ask") {
        if (riskyRequest(request, options.cwd)) {
          return { effect: "ask", reason: `${reason}; auto mode asks for risky operations` };
        }
        return { effect: "allow", reason: `${reason}; auto mode approves safe asks` };
      }
      if (mode === "full" && effect === "ask") {
        return { effect: "allow", reason: `${reason}; full access approves asks` };
      }
      return ruleId === undefined ? { effect, reason } : { effect, reason, ruleId };
    },
  };
}
