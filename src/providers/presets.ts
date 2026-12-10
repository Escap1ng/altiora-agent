export type ProviderKind = "openai" | "anthropic" | "gemini";

export interface ProviderPreset {
  id: string;
  kind: ProviderKind;
  displayName: string;
  baseUrl: string;
  apiKeyEnv: string;
  requiresApiKey?: boolean;
}

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  { id: "openai", kind: "openai", displayName: "OpenAI", baseUrl: "https://api.openai.com/v1", apiKeyEnv: "ALTIORA_API_KEY" },
  { id: "anthropic", kind: "anthropic", displayName: "Anthropic", baseUrl: "https://api.anthropic.com", apiKeyEnv: "ALTIORA_API_KEY" },
  { id: "gemini", kind: "gemini", displayName: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com", apiKeyEnv: "GEMINI_API_KEY" },
  { id: "deepseek", kind: "openai", displayName: "DeepSeek", baseUrl: "https://api.deepseek.com", apiKeyEnv: "DEEPSEEK_API_KEY" },
  {
    id: "qwen",
    kind: "openai",
    displayName: "Qwen (DashScope)",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    apiKeyEnv: "DASHSCOPE_API_KEY",
  },
  { id: "kimi", kind: "openai", displayName: "Kimi (Moonshot)", baseUrl: "https://api.moonshot.cn/v1", apiKeyEnv: "MOONSHOT_API_KEY" },
  {
    id: "zhipu",
    kind: "openai",
    displayName: "Zhipu GLM",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    apiKeyEnv: "ZHIPU_API_KEY",
  },
  { id: "xai", kind: "openai", displayName: "xAI Grok", baseUrl: "https://api.x.ai/v1", apiKeyEnv: "XAI_API_KEY" },
  { id: "groq", kind: "openai", displayName: "Groq", baseUrl: "https://api.groq.com/openai/v1", apiKeyEnv: "GROQ_API_KEY" },
  { id: "mistral", kind: "openai", displayName: "Mistral", baseUrl: "https://api.mistral.ai/v1", apiKeyEnv: "MISTRAL_API_KEY" },
  {
    id: "openrouter",
    kind: "openai",
    displayName: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKeyEnv: "OPENROUTER_API_KEY",
  },
  {
    id: "ollama",
    kind: "openai",
    displayName: "Ollama (local)",
    baseUrl: "http://127.0.0.1:11434/v1",
    apiKeyEnv: "OLLAMA_API_KEY",
    requiresApiKey: false,
  },
];

const KIND_IDS: readonly string[] = ["openai", "anthropic", "gemini"];

export function providerPreset(id: string): ProviderPreset | undefined {
  return PROVIDER_PRESETS.find((preset) => preset.id === id);
}

export function providerKind(id: string): ProviderKind | undefined {
  return providerPreset(id)?.kind;
}

export function isProviderKindId(id: string): boolean {
  return KIND_IDS.includes(id);
}

export function defaultBaseUrlFor(id: string): string | undefined {
  if (id === "openai") return undefined;
  return providerPreset(id)?.baseUrl;
}

export function defaultApiKeyEnvFor(id: string): string | undefined {
  if (id === "gemini") return "GEMINI_API_KEY";
  if (isProviderKindId(id)) return undefined;
  return providerPreset(id)?.apiKeyEnv;
}

export function requiresApiKey(id: string): boolean {
  return providerPreset(id)?.requiresApiKey !== false;
}