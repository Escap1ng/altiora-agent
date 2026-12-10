import {
  defaultApiKeyEnvFor,
  providerPreset,
  requiresApiKey,
} from "../core-dist/providers/presets.js";

export interface ModelConfigInput {
  provider: string;
  model: string;
  apiKey: string;
  baseUrl?: string;
  hasStoredKey?: boolean;
}

export type ModelConfigResult =
  | { ok: true; config: Record<string, unknown>; apiKeyEnv: string }
  | { ok: false; message: string };

export function buildModelConfig(existing: Record<string, unknown>, input: ModelConfigInput): ModelConfigResult {
  const provider = input.provider.trim();
  if (providerPreset(provider) === undefined) {
    return { ok: false, message: `unknown provider: ${provider}` };
  }
  const model = input.model.trim();
  if (model === "") {
    return { ok: false, message: "model must be a non-empty string" };
  }
  const baseUrl = input.baseUrl === undefined ? "" : input.baseUrl.trim();
  if (baseUrl !== "" && !/^https?:\/\//.test(baseUrl)) {
    return { ok: false, message: "baseUrl must start with http:// or https://" };
  }
  if (input.apiKey.trim() === "" && input.hasStoredKey !== true && requiresApiKey(provider)) {
    return { ok: false, message: `missing api key for ${provider}` };
  }
  const fallbackEnv = typeof existing["apiKeyEnv"] === "string" ? existing["apiKeyEnv"] : "";
  const apiKeyEnv = defaultApiKeyEnvFor(provider) ?? (fallbackEnv !== "" ? fallbackEnv : "ALTIORA_API_KEY");
  const config: Record<string, unknown> = { ...existing, provider, model, apiKeyEnv };
  if (baseUrl === "") delete config["baseUrl"];
  else config["baseUrl"] = baseUrl;
  return { ok: true, config, apiKeyEnv };
}