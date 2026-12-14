import type { Provider } from "../core/types.ts";
import { AnthropicProvider } from "./anthropic.ts";
import { capabilitiesFor } from "../config/capabilities.ts";
import { GeminiProvider } from "./gemini.ts";
import { OpenAiCompatProvider } from "./openai-compat.ts";

export interface ProviderTarget {
  provider: string;
  baseUrl: string;
  apiKey: string;
}

export function createProvider(target: ProviderTarget): Provider {
  const capabilities = capabilitiesFor(target.provider);
  if (capabilities === undefined) {
    throw new Error(`unknown provider: ${target.provider}`);
  }
  if (capabilities.id === "anthropic") {
    return new AnthropicProvider({ baseUrl: target.baseUrl, apiKey: target.apiKey });
  }
  if (capabilities.id === "gemini") {
    return new GeminiProvider({ baseUrl: target.baseUrl, apiKey: target.apiKey });
  }
  return new OpenAiCompatProvider({ baseUrl: target.baseUrl, apiKey: target.apiKey });
}

export function cachedProvider(cache: Map<string, Provider>, target: ProviderTarget): Provider {
  const key = `${target.provider}\u0000${target.baseUrl}\u0000${target.apiKey}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const created = createProvider(target);
  cache.set(key, created);
  return created;
}