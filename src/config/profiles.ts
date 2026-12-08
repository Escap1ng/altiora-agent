import type { Config, ContextWindow, RoutingConfig } from "./schema.ts";

export type ModelRole = "main" | "compaction" | "subagent" | "explore" | "planner" | "executor";

export const MODEL_ROLES: readonly ModelRole[] = [
  "main",
  "compaction",
  "subagent",
  "explore",
  "planner",
  "executor",
];

export interface ResolvedProfile {
  role: ModelRole;
  name: string;
  model: string;
  baseUrl: string;
  apiKey: string;
  contextWindow: ContextWindow;
  temperature?: number;
  maxOutputTokens?: number;
}

const ROLE_KEYS: Record<Exclude<ModelRole, "main">, keyof RoutingConfig> = {
  compaction: "compaction",
  subagent: "subagentDefault",
  explore: "explore",
  planner: "planner",
  executor: "executor",
};

export type ProfileResolution =
  | { ok: true; profiles: Record<ModelRole, ResolvedProfile> }
  | { ok: false; error: string };

export function resolveProfiles(config: Config, env: NodeJS.ProcessEnv): ProfileResolution {
  const main: ResolvedProfile = {
    role: "main",
    name: "main",
    model: config.model,
    baseUrl: config.baseUrl,
    apiKey: env[config.apiKeyEnv] ?? "",
    contextWindow: config.contextWindow,
    ...(config.temperature === undefined ? {} : { temperature: config.temperature }),
    ...(config.maxOutputTokens === undefined ? {} : { maxOutputTokens: config.maxOutputTokens }),
  };
  const profiles = { main } as Record<ModelRole, ResolvedProfile>;

  for (const [role, key] of Object.entries(ROLE_KEYS) as [Exclude<ModelRole, "main">, keyof RoutingConfig][]) {
    const target = config.routing[key];
    if (target === undefined || target === "main") {
      profiles[role] = { ...main, role };
      continue;
    }
    const profile = config.models[target];
    if (profile === undefined) {
      return { ok: false, error: `routing.${key} references unknown model profile: ${target}` };
    }
    const apiKeyEnv = profile.apiKeyEnv ?? config.apiKeyEnv;
    const apiKey = env[apiKeyEnv] ?? "";
    if (apiKey === "") {
      return { ok: false, error: `missing api key for model profile ${target}: set ${apiKeyEnv}` };
    }
    profiles[role] = {
      role,
      name: target,
      model: profile.model,
      baseUrl: profile.baseUrl ?? config.baseUrl,
      apiKey,
      contextWindow: profile.contextWindow ?? "auto",
      ...(profile.temperature === undefined ? {} : { temperature: profile.temperature }),
      ...(profile.maxOutputTokens === undefined ? {} : { maxOutputTokens: profile.maxOutputTokens }),
    };
  }

  return { ok: true, profiles };
}