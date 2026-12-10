import { capabilitiesFor } from "../providers/capabilities.ts";
import { defaultApiKeyEnvFor, defaultBaseUrlFor, requiresApiKey } from "../providers/presets.ts";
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
  provider: string;
  baseUrl: string;
  apiKey: string;
  apiKeyEnv: string;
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

function endpointFor(provider: string, config: Config): { baseUrl: string; apiKeyEnv: string } {
  return {
    baseUrl: defaultBaseUrlFor(provider) ?? config.baseUrl,
    apiKeyEnv: defaultApiKeyEnvFor(provider) ?? config.apiKeyEnv,
  };
}

export function resolveProfiles(config: Config, env: NodeJS.ProcessEnv): ProfileResolution {
  if (capabilitiesFor(config.provider) === undefined) {
    return { ok: false, error: `unknown provider: ${config.provider}` };
  }
  const main: ResolvedProfile = {
    role: "main",
    name: "main",
    model: config.model,
    provider: config.provider,
    baseUrl: config.baseUrl,
    apiKey: env[config.apiKeyEnv] ?? "",
    apiKeyEnv: config.apiKeyEnv,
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
    const provider = profile.provider ?? config.provider;
    if (capabilitiesFor(provider) === undefined) {
      return { ok: false, error: `unknown provider for model profile ${target}: ${provider}` };
    }
    const endpoint = profile.provider === undefined ? config : endpointFor(provider, config);
    const apiKeyEnv = profile.apiKeyEnv ?? endpoint.apiKeyEnv;
    const apiKey = env[apiKeyEnv] ?? "";
    if (apiKey === "" && requiresApiKey(provider)) {
      return { ok: false, error: `missing api key for model profile ${target}: set ${apiKeyEnv}` };
    }
    profiles[role] = {
      role,
      name: target,
      model: profile.model,
      provider,
      baseUrl: profile.baseUrl ?? endpoint.baseUrl,
      apiKey,
      apiKeyEnv,
      contextWindow: profile.contextWindow ?? "auto",
      ...(profile.temperature === undefined ? {} : { temperature: profile.temperature }),
      ...(profile.maxOutputTokens === undefined ? {} : { maxOutputTokens: profile.maxOutputTokens }),
    };
  }

  return { ok: true, profiles };
}

export type SwitchResolution =
  | { ok: true; value: { config: Config; profiles: Record<ModelRole, ResolvedProfile> } }
  | { ok: false; error: string };

export function resolveModelSwitch(config: Config, env: NodeJS.ProcessEnv, target: string): SwitchResolution {
  const name = target.trim();
  if (name === "") return { ok: false, error: "model target must be a non-empty string" };
  const profile = config.models[name];
  let next: Config;
  if (profile === undefined) {
    next = { ...config, model: name };
  } else {
    const provider = profile.provider ?? config.provider;
    const endpoint = profile.provider === undefined ? config : endpointFor(provider, config);
    next = {
      ...config,
      provider,
      model: profile.model,
      baseUrl: profile.baseUrl ?? endpoint.baseUrl,
      apiKeyEnv: profile.apiKeyEnv ?? endpoint.apiKeyEnv,
      contextWindow: profile.contextWindow ?? "auto",
    };
    if (profile.temperature !== undefined) next.temperature = profile.temperature;
    if (profile.maxOutputTokens !== undefined) next.maxOutputTokens = profile.maxOutputTokens;
  }
  if (capabilitiesFor(next.provider) === undefined) {
    return { ok: false, error: `unknown provider: ${next.provider}` };
  }
  const base = resolveProfiles(config, env);
  if (!base.ok) return base;
  const apiKey = env[next.apiKeyEnv] ?? "";
  if (apiKey === "" && requiresApiKey(next.provider)) {
    return { ok: false, error: `missing api key for model: set ${next.apiKeyEnv}` };
  }
  const main: ResolvedProfile = {
    role: "main",
    name: "main",
    model: next.model,
    provider: next.provider,
    baseUrl: next.baseUrl,
    apiKey,
    apiKeyEnv: next.apiKeyEnv,
    contextWindow: next.contextWindow,
    ...(next.temperature === undefined ? {} : { temperature: next.temperature }),
    ...(next.maxOutputTokens === undefined ? {} : { maxOutputTokens: next.maxOutputTokens }),
  };
  return { ok: true, value: { config: next, profiles: { ...base.profiles, main } } };
}