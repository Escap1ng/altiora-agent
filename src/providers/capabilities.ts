export type ProviderId = "openai" | "anthropic";

export interface ProviderCapabilities {
  id: ProviderId;
  displayName: string;
  reasoningRoundTrip: boolean;
  streamingToolArguments: boolean;
  modelListing: "openai" | "anthropic";
}

export const PROVIDER_IDS: readonly ProviderId[] = ["openai", "anthropic"];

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
};

export function isProviderId(value: string): value is ProviderId {
  return value === "openai" || value === "anthropic";
}

export function capabilitiesFor(id: string): ProviderCapabilities | undefined {
  return isProviderId(id) ? CAPABILITIES[id] : undefined;
}