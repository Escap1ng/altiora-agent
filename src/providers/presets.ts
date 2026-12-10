export type ProviderKind = "openai" | "anthropic" | "gemini";

export interface ProviderPreset {
  id: string;
  kind: ProviderKind;
  displayName: string;
  baseUrl: string;
  apiKeyEnv: string;
  models: readonly string[];
  requiresApiKey?: boolean;
}

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: "openai",
    kind: "openai",
    displayName: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    apiKeyEnv: "ALTIORA_API_KEY",
    models: ["gpt-6.2-astra", "gpt-6.2-sol", "gpt-6-astra"],
  },
  {
    id: "anthropic",
    kind: "anthropic",
    displayName: "Anthropic",
    baseUrl: "https://api.anthropic.com",
    apiKeyEnv: "ALTIORA_API_KEY",
    models: ["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"],
  },
  {
    id: "gemini",
    kind: "gemini",
    displayName: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com",
    apiKeyEnv: "GEMINI_API_KEY",
    models: ["gemini-4-neon", "gemini-4-argon", "gemini-4-carbon", "gemini-4-hydrogen"],
  },
  {
    id: "deepseek",
    kind: "openai",
    displayName: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    apiKeyEnv: "DEEPSEEK_API_KEY",
    models: ["deepseek-v4-pro", "deepseek-flash"],
  },
  {
    id: "qwen",
    kind: "openai",
    displayName: "Qwen (DashScope)",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    apiKeyEnv: "DASHSCOPE_API_KEY",
    models: ["qwen4-max", "qwen4-35b-a3b", "qwen3.8-max", "qwen3.8-flash"],
  },
  {
    id: "kimi",
    kind: "openai",
    displayName: "Kimi (Moonshot)",
    baseUrl: "https://api.moonshot.cn/v1",
    apiKeyEnv: "MOONSHOT_API_KEY",
    models: ["kimi-k3.1-pro", "kimi-k3.1-pro-highspeed", "kimi-k3"],
  },
  {
    id: "zhipu",
    kind: "openai",
    displayName: "Zhipu GLM",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    apiKeyEnv: "ZHIPU_API_KEY",
    models: ["glm-5.4", "glm-5.3", "glm-5.3-flash"],
  },
  {
    id: "minimax",
    kind: "openai",
    displayName: "MiniMax",
    baseUrl: "https://api.minimax.cn/v1",
    apiKeyEnv: "MINIMAX_API_KEY",
    models: ["MiniMax-M4", "MiniMax-M3.1-Flash", "MiniMax-M3"],
  },
  {
    id: "mimo",
    kind: "openai",
    displayName: "Xiaomi MiMo",
    baseUrl: "https://api.xiaomimimo.com/v1",
    apiKeyEnv: "MIMO_API_KEY",
    models: ["mimo-v2.6-pro", "mimo-v2.6-flash", "mimo-v2.5-pro"],
  },
  {
    id: "xai",
    kind: "openai",
    displayName: "xAI Grok",
    baseUrl: "https://api.x.ai/v1",
    apiKeyEnv: "XAI_API_KEY",
    models: ["grok-4.7", "grok-4.6"],
  },
  {
    id: "opencode",
    kind: "openai",
    displayName: "OpenCode Zen",
    baseUrl: "https://opencode.ai/zen/v1",
    apiKeyEnv: "OPENCODE_API_KEY",
    models: ["gpt-6.2-astra", "gpt-6.2-sol", "claude-fable-5-2"],
  },
  {
    id: "opencode-go",
    kind: "openai",
    displayName: "OpenCode Go",
    baseUrl: "https://opencode.ai/zen/go/v1",
    apiKeyEnv: "OPENCODE_API_KEY",
    models: ["kimi-k3.1-pro", "minimax-m4", "qwen4-max"],
  },
  {
    id: "openrouter",
    kind: "openai",
    displayName: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKeyEnv: "OPENROUTER_API_KEY",
    models: ["openai/gpt-6.2-astra", "anthropic/claude-fable-5-2", "google/gemini-4-neon"],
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