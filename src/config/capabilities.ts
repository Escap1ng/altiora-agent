import { providerKind, type ProviderKind } from "../config/presets.ts";

export type ProviderId = ProviderKind;

export interface ProviderCapabilities {
  id: ProviderId;
  displayName: string;
  reasoningRoundTrip: boolean;
  streamingToolArguments: boolean;
  modelListing: "openai" | "anthropic" | "gemini";
}

export const PROVIDER_IDS: readonly ProviderId[] = ["openai", "anthropic", "gemini"];

const CAPABILITIES: Record<ProviderId, ProviderCapabilities> = {
  openai: {
    id: "openai",
    displayName: "OpenAI-compatible",
    reasoningRoundTrip: true,
    streamingToolArguments: true,
    modelListing: "openai",
  },
  anthropic: {
    id: "anthropic",
    displayName: "Anthropic",
    reasoningRoundTrip: false,
    streamingToolArguments: true,
    modelListing: "anthropic",
  },
  gemini: {
    id: "gemini",
    displayName: "Google Gemini",
    reasoningRoundTrip: true,
    streamingToolArguments: false,
    modelListing: "gemini",
  },
};

export function isProviderId(value: string): value is ProviderId {
  return providerKind(value) !== undefined;
}

export function capabilitiesFor(id: string): ProviderCapabilities | undefined {
  const kind = providerKind(id);
  return kind === undefined ? undefined : CAPABILITIES[kind];
}