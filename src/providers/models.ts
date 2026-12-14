import { ANTHROPIC_VERSION } from "./anthropic.ts";
import { capabilitiesFor } from "../config/capabilities.ts";
import { geminiRoot } from "./gemini.ts";

export interface ModelLimits {
  contextWindow?: number;
  maxOutputTokens?: number;
}

export interface DiscoveredModel extends ModelLimits {
  id: string;
}

export interface ProviderListingOptions {
  baseUrl: string;
  apiKey: string;
  provider?: string;
  fetchImpl?: typeof fetch;
}

export interface FetchModelLimitsOptions extends ProviderListingOptions {
  model: string;
}

const TIMEOUT_MS = 3000;
const MAX_REASONABLE_TOKENS = 16_000_000;

function asTokenCount(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) return undefined;
  if (value > MAX_REASONABLE_TOKENS) return undefined;
  return value;
}

// Never throws: any unsupported endpoint or malformed payload falls back to undefined.
export async function listProviderModels(options: ProviderListingOptions): Promise<DiscoveredModel[] | undefined> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const base = options.baseUrl.replace(/\/+$/, "");
  const capabilities = capabilitiesFor(options.provider ?? "openai");
  if (capabilities === undefined) return undefined;
  const listing = capabilities.modelListing;
  const anthropic = listing === "anthropic";
  const gemini = listing === "gemini";
  const url = anthropic
    ? `${base}/v1/models?limit=1000`
    : gemini
      ? `${geminiRoot(base)}/models?pageSize=1000`
      : `${base}/models`;
  try {
    const response = await fetchImpl(url, {
      headers: anthropic
        ? { "x-api-key": options.apiKey, "anthropic-version": ANTHROPIC_VERSION }
        : gemini
          ? { "x-goog-api-key": options.apiKey }
          : { authorization: `Bearer ${options.apiKey}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return undefined;
    const payload: unknown = await response.json();
    const data =
      typeof payload === "object" && payload !== null && !Array.isArray(payload)
        ? (payload as Record<string, unknown>)[gemini ? "models" : "data"]
        : undefined;
    if (!Array.isArray(data)) return undefined;
    const models: DiscoveredModel[] = [];
    for (const item of data) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
      const record = item as Record<string, unknown>;
      if (gemini) {
        const name = record["name"];
        if (typeof name !== "string" || name === "") continue;
        const methods = record["supportedGenerationMethods"];
        if (Array.isArray(methods) && !methods.includes("generateContent")) continue;
        const contextWindow = asTokenCount(record["inputTokenLimit"]);
        const maxOutputTokens = asTokenCount(record["outputTokenLimit"]);
        models.push({
          id: name.replace(/^models\//, ""),
          ...(contextWindow === undefined ? {} : { contextWindow }),
          ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
        });
        continue;
      }
      const id = record["id"];
      if (typeof id !== "string" || id === "") continue;
      const contextWindow = asTokenCount(record["context_window"]) ?? asTokenCount(record["context_length"]);
      const maxOutputTokens = asTokenCount(record["max_output"]);
      models.push({
        id,
        ...(contextWindow === undefined ? {} : { contextWindow }),
        ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
      });
    }
    return models;
  } catch {
    return undefined;
  }
}

export async function fetchModelLimits(options: FetchModelLimitsOptions): Promise<ModelLimits | undefined> {
  const models = await listProviderModels(options);
  const entry = models?.find((model) => model.id === options.model);
  if (entry === undefined) return undefined;
  if (entry.contextWindow === undefined && entry.maxOutputTokens === undefined) return undefined;
  const limits: ModelLimits = {};
  if (entry.contextWindow !== undefined) limits.contextWindow = entry.contextWindow;
  if (entry.maxOutputTokens !== undefined) limits.maxOutputTokens = entry.maxOutputTokens;
  return limits;
}