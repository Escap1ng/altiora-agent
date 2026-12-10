import { defaultApiKeyEnvFor, defaultBaseUrlFor, providerKind } from "../providers/presets.ts";

export type PermissionEffect = "allow" | "ask" | "deny";
export type PermissionMode = "default" | "plan" | "unattended" | "auto" | "full";
export type ShellChoice = "auto" | "pwsh" | "powershell" | "bash" | "sh";
export type ContextWindow = number | "auto";

export const FALLBACK_CONTEXT_WINDOW = 128000;

export interface PermissionRule {
  tool: string;
  pattern?: string;
  effect: PermissionEffect;
  source?: "cli" | "project" | "user";
}

export interface BashToolConfig {
  shell: ShellChoice;
  timeoutMs: number;
}

export interface ToolsConfig {
  bash: BashToolConfig;
}

export interface McpServerConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  timeoutMs?: number;
  enabled?: boolean;
}

export interface PermissionsConfig {
  mode: PermissionMode;
  rules: PermissionRule[];
  trustProjectConfig: boolean;
}

export interface CompactionConfig {
  enabled: boolean;
  thresholdRatio: number;
  minThresholdTokens: number;
  keepTailTokens: number;
  maskEnabled: boolean;
  maskThresholdRatio: number;
  maskMinOutputChars: number;
}

export interface ModelProfileConfig {
  model: string;
  provider?: string;
  baseUrl?: string;
  apiKeyEnv?: string;
  contextWindow?: ContextWindow;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface RoutingConfig {
  subagentDefault?: string;
  explore?: string;
  compaction?: string;
  planner?: string;
  executor?: string;
}

export interface SubagentTypeConfig {
  description: string;
  promptSuffix?: string;
  toolFilter?: SubagentToolFilter;
  modelRole?: SubagentModelRole;
  maxSteps?: number;
}

export type SubagentToolFilter = "all" | "readonly";
export type SubagentModelRole = "main" | "subagent" | "explore";

export interface SubagentsConfig {
  maxConcurrency: number;
  maxSteps: number;
  types: Record<string, SubagentTypeConfig>;
}

export type StrategyChoice = "direct" | "plan-execute";

export interface PlannerConfig {
  maxPlanSteps: number;
  maxRevisions: number;
  stepMaxSteps: number;
  verifyByCommand: boolean;
}

export interface RetryConfig {
  maxAttempts: number;
  baseDelayMs: number;
}

export type HookEvent = "pre_tool_use" | "post_tool_use";

export interface HookConfig {
  event: HookEvent;
  command: string[];
  matcher?: string;
  timeoutMs?: number;
  enabled?: boolean;
}

export interface Config {
  provider: string;
  baseUrl: string;
  model: string;
  apiKeyEnv: string;
  maxSteps: number;
  maxToolCallsPerStep: number;
  maxOutputTokens: number;
  contextWindow: ContextWindow;
  reserveOutputTokens: number;
  maxOutputChars: number;
  temperature?: number;
  tools: ToolsConfig;
  mcpServers: Record<string, McpServerConfig>;
  permissions: PermissionsConfig;
  compaction: CompactionConfig;
  models: Record<string, ModelProfileConfig>;
  routing: RoutingConfig;
  subagents: SubagentsConfig;
  strategy: StrategyChoice;
  planner: PlannerConfig;
  retry: RetryConfig;
  hooks: HookConfig[];
  trustedProjects: string[];
}

export const DEFAULT_CONFIG: Config = {
  provider: "openai",
  baseUrl: "https://api.openai.com/v1",
  model: "",
  apiKeyEnv: "ALTIORA_API_KEY",
  maxSteps: 40,
  maxToolCallsPerStep: 16,
  maxOutputTokens: 8192,
  contextWindow: "auto",
  reserveOutputTokens: 16000,
  maxOutputChars: 30000,
  tools: {
    bash: {
      shell: "auto",
      timeoutMs: 120000,
    },
  },
  mcpServers: {},
  permissions: {
    mode: "default",
    rules: [],
    trustProjectConfig: false,
  },
  compaction: {
    enabled: true,
    thresholdRatio: 0.85,
    minThresholdTokens: 16000,
    keepTailTokens: 15000,
    maskEnabled: true,
    maskThresholdRatio: 0.6,
    maskMinOutputChars: 500,
  },
  models: {},
  routing: {},
  subagents: {
    maxConcurrency: 3,
    maxSteps: 20,
    types: {},
  },
  strategy: "direct",
  planner: {
    maxPlanSteps: 8,
    maxRevisions: 3,
    stepMaxSteps: 16,
    verifyByCommand: false,
  },
  retry: {
    maxAttempts: 3,
    baseDelayMs: 1000,
  },
  hooks: [],
  trustedProjects: [],
};

export const ANTHROPIC_DEFAULT_BASE_URL = "https://api.anthropic.com";

export function resolveConfig(partial: Partial<Config> = {}): Config {
  const provider = partial.provider ?? DEFAULT_CONFIG.provider;
  const presetBase = defaultBaseUrlFor(provider);
  const baseUrl =
    partial.baseUrl === undefined
      ? presetBase ?? DEFAULT_CONFIG.baseUrl
      : presetBase !== undefined && partial.baseUrl === DEFAULT_CONFIG.baseUrl
        ? presetBase
        : partial.baseUrl;
  const presetEnv = defaultApiKeyEnvFor(provider);
  const apiKeyEnv =
    partial.apiKeyEnv === undefined
      ? presetEnv ?? DEFAULT_CONFIG.apiKeyEnv
      : presetEnv !== undefined && partial.apiKeyEnv === DEFAULT_CONFIG.apiKeyEnv
        ? presetEnv
        : partial.apiKeyEnv;
  return {
    ...DEFAULT_CONFIG,
    ...partial,
    provider,
    baseUrl,
    apiKeyEnv,
    tools: {
      ...DEFAULT_CONFIG.tools,
      ...partial.tools,
      bash: {
        ...DEFAULT_CONFIG.tools.bash,
        ...partial.tools?.bash,
      },
    },
    mcpServers: partial.mcpServers ?? DEFAULT_CONFIG.mcpServers,
    permissions: {
      ...DEFAULT_CONFIG.permissions,
      ...partial.permissions,
      rules: partial.permissions?.rules ?? DEFAULT_CONFIG.permissions.rules,
    },
    compaction: {
      ...DEFAULT_CONFIG.compaction,
      ...partial.compaction,
    },
    models: partial.models ?? DEFAULT_CONFIG.models,
    routing: partial.routing ?? DEFAULT_CONFIG.routing,
    subagents: {
      ...DEFAULT_CONFIG.subagents,
      ...partial.subagents,
    },
    strategy: partial.strategy ?? DEFAULT_CONFIG.strategy,
    planner: {
      ...DEFAULT_CONFIG.planner,
      ...partial.planner,
    },
    retry: {
      ...DEFAULT_CONFIG.retry,
      ...partial.retry,
    },
    hooks: partial.hooks ?? DEFAULT_CONFIG.hooks,
    trustedProjects: partial.trustedProjects ?? DEFAULT_CONFIG.trustedProjects,
  };
}

const PERMISSION_MODES: ReadonlySet<string> = new Set(["default", "plan", "unattended", "auto", "full"]);
const PERMISSION_EFFECTS: ReadonlySet<string> = new Set(["allow", "ask", "deny"]);
const SHELLS: ReadonlySet<string> = new Set(["auto", "pwsh", "powershell", "bash", "sh"]);
const HOOK_EVENTS: ReadonlySet<string> = new Set(["pre_tool_use", "post_tool_use"]);
const SUBAGENT_ROLES: ReadonlySet<string> = new Set(["main", "subagent", "explore"]);
const SERVER_NAME = /^[a-zA-Z0-9_-]+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringRecord(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return Object.values(value).every((entry) => typeof entry === "string");
}

function isPositiveInteger(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

export function validateConfig(input: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(input)) return ["config must be a JSON object"];

  for (const key of ["provider", "baseUrl", "model", "apiKeyEnv"] as const) {
    const value = input[key];
    if (value !== undefined && typeof value !== "string") {
      problems.push(`${key} must be a string`);
    }
  }
  if (typeof input["baseUrl"] === "string" && !/^https?:\/\//.test(input["baseUrl"])) {
    problems.push("baseUrl must start with http:// or https://");
  }
  if (typeof input["provider"] === "string" && providerKind(input["provider"]) === undefined) {
    problems.push(`unknown provider: ${input["provider"]}`);
  }
  for (const key of ["maxSteps", "maxToolCallsPerStep", "maxOutputTokens", "maxOutputChars"] as const) {
    const value = input[key];
    if (value !== undefined && !isPositiveInteger(value)) {
      problems.push(`${key} must be a positive integer`);
    }
  }
  const contextWindow = input["contextWindow"];
  if (contextWindow !== undefined && contextWindow !== "auto" && !isPositiveInteger(contextWindow)) {
    problems.push('contextWindow must be a positive integer or "auto"');
  }

  const tools = input["tools"];
  if (tools !== undefined) {
    if (!isRecord(tools)) {
      problems.push("tools must be an object");
    } else {
      const bash = tools["bash"];
      if (bash !== undefined) {
        if (!isRecord(bash)) {
          problems.push("tools.bash must be an object");
        } else {
          const shell = bash["shell"];
          if (shell !== undefined && (typeof shell !== "string" || !SHELLS.has(shell))) {
            problems.push(`tools.bash.shell must be one of ${[...SHELLS].join(", ")}`);
          }
          const timeoutMs = bash["timeoutMs"];
          if (timeoutMs !== undefined && !isPositiveInteger(timeoutMs)) {
            problems.push("tools.bash.timeoutMs must be a positive integer");
          }
        }
      }
    }
  }

  const permissions = input["permissions"];
  if (permissions !== undefined) {
    if (!isRecord(permissions)) {
      problems.push("permissions must be an object");
    } else {
      const mode = permissions["mode"];
      if (mode !== undefined && (typeof mode !== "string" || !PERMISSION_MODES.has(mode))) {
        problems.push(`permissions.mode must be one of ${[...PERMISSION_MODES].join(", ")}`);
      }
      const rules = permissions["rules"];
      if (rules !== undefined) {
        if (!Array.isArray(rules)) {
          problems.push("permissions.rules must be an array");
        } else {
          rules.forEach((rule, index) => {
            if (!isRecord(rule)) {
              problems.push(`permissions.rules[${index}] must be an object`);
              return;
            }
            if (typeof rule["tool"] !== "string" || rule["tool"] === "") {
              problems.push(`permissions.rules[${index}].tool must be a non-empty string`);
            }
            const effect = rule["effect"];
            if (typeof effect !== "string" || !PERMISSION_EFFECTS.has(effect)) {
              problems.push(`permissions.rules[${index}].effect must be one of ${[...PERMISSION_EFFECTS].join(", ")}`);
            }
            const pattern = rule["pattern"];
            if (pattern !== undefined && typeof pattern !== "string") {
              problems.push(`permissions.rules[${index}].pattern must be a string`);
            }
          });
        }
      }
    }
  }

  const compaction = input["compaction"];
  if (compaction !== undefined) {
    if (!isRecord(compaction)) {
      problems.push("compaction must be an object");
    } else {
      const enabled = compaction["enabled"];
      if (enabled !== undefined && typeof enabled !== "boolean") {
        problems.push("compaction.enabled must be a boolean");
      }
      const maskEnabled = compaction["maskEnabled"];
      if (maskEnabled !== undefined && typeof maskEnabled !== "boolean") {
        problems.push("compaction.maskEnabled must be a boolean");
      }
      for (const key of ["thresholdRatio", "maskThresholdRatio"] as const) {
        const value = compaction[key];
        if (value !== undefined && (typeof value !== "number" || !(value > 0 && value < 1))) {
          problems.push(`compaction.${key} must be a number between 0 and 1`);
        }
      }
      for (const key of ["minThresholdTokens", "keepTailTokens", "maskMinOutputChars"] as const) {
        const value = compaction[key];
        if (value !== undefined && !isPositiveInteger(value)) {
          problems.push(`compaction.${key} must be a positive integer`);
        }
      }
    }
  }

  const models = input["models"];
  if (models !== undefined) {
    if (!isRecord(models)) {
      problems.push("models must be an object");
    } else {
      for (const [name, profile] of Object.entries(models)) {
        if (!SERVER_NAME.test(name)) {
          problems.push(`models.${name} name must use letters, digits, _ or -`);
          continue;
        }
        if (!isRecord(profile)) {
          problems.push(`models.${name} must be an object`);
          continue;
        }
        const model = profile["model"];
        if (typeof model !== "string" || model === "") {
          problems.push(`models.${name}.model must be a non-empty string`);
        }
        const provider = profile["provider"];
        if (provider !== undefined && (typeof provider !== "string" || provider === "")) {
          problems.push(`models.${name}.provider must be a non-empty string`);
        }
        const baseUrl = profile["baseUrl"];
        if (baseUrl !== undefined && (typeof baseUrl !== "string" || !/^https?:\/\//.test(baseUrl))) {
          problems.push(`models.${name}.baseUrl must start with http:// or https://`);
        }
        const apiKeyEnv = profile["apiKeyEnv"];
        if (apiKeyEnv !== undefined && (typeof apiKeyEnv !== "string" || apiKeyEnv === "")) {
          problems.push(`models.${name}.apiKeyEnv must be a non-empty string`);
        }
        const window = profile["contextWindow"];
        if (window !== undefined && window !== "auto" && !isPositiveInteger(window)) {
          problems.push(`models.${name}.contextWindow must be a positive integer or "auto"`);
        }
        const temperature = profile["temperature"];
        if (temperature !== undefined && (typeof temperature !== "number" || !Number.isFinite(temperature))) {
          problems.push(`models.${name}.temperature must be a number`);
        }
        const maxOutputTokens = profile["maxOutputTokens"];
        if (maxOutputTokens !== undefined && !isPositiveInteger(maxOutputTokens)) {
          problems.push(`models.${name}.maxOutputTokens must be a positive integer`);
        }
      }
    }
  }

  const routing = input["routing"];
  if (routing !== undefined) {
    if (!isRecord(routing)) {
      problems.push("routing must be an object");
    } else {
      for (const key of ["subagentDefault", "explore", "compaction", "planner", "executor"] as const) {
        const value = routing[key];
        if (value !== undefined && (typeof value !== "string" || value === "")) {
          problems.push(`routing.${key} must be a non-empty string`);
        }
      }
    }
  }

  const subagents = input["subagents"];
  if (subagents !== undefined) {
    if (!isRecord(subagents)) {
      problems.push("subagents must be an object");
    } else {
      for (const key of ["maxConcurrency", "maxSteps"] as const) {
        const value = subagents[key];
        if (value !== undefined && !isPositiveInteger(value)) {
          problems.push(`subagents.${key} must be a positive integer`);
        }
      }
      const types = subagents["types"];
      if (types !== undefined) {
        if (!isRecord(types)) {
          problems.push("subagents.types must be an object");
        } else {
          for (const [name, type] of Object.entries(types)) {
            if (!SERVER_NAME.test(name)) {
              problems.push(`subagents.types.${name} name must use letters, digits, _ or -`);
              continue;
            }
            if (!isRecord(type)) {
              problems.push(`subagents.types.${name} must be an object`);
              continue;
            }
            const description = type["description"];
            if (typeof description !== "string" || description === "") {
              problems.push(`subagents.types.${name}.description must be a non-empty string`);
            }
            const promptSuffix = type["promptSuffix"];
            if (promptSuffix !== undefined && typeof promptSuffix !== "string") {
              problems.push(`subagents.types.${name}.promptSuffix must be a string`);
            }
            const toolFilter = type["toolFilter"];
            if (toolFilter !== undefined && (toolFilter !== "all" && toolFilter !== "readonly")) {
              problems.push(`subagents.types.${name}.toolFilter must be all or readonly`);
            }
            const modelRole = type["modelRole"];
            if (modelRole !== undefined && !SUBAGENT_ROLES.has(modelRole as string)) {
              problems.push(`subagents.types.${name}.modelRole must be one of ${[...SUBAGENT_ROLES].join(", ")}`);
            }
            const maxSteps = type["maxSteps"];
            if (maxSteps !== undefined && !isPositiveInteger(maxSteps)) {
              problems.push(`subagents.types.${name}.maxSteps must be a positive integer`);
            }
          }
        }
      }
    }
  }

  const strategy = input["strategy"];
  if (strategy !== undefined && strategy !== "direct" && strategy !== "plan-execute") {
    problems.push("strategy must be direct or plan-execute");
  }

  const planner = input["planner"];
  if (planner !== undefined) {
    if (!isRecord(planner)) {
      problems.push("planner must be an object");
    } else {
      for (const key of ["maxPlanSteps", "maxRevisions", "stepMaxSteps"] as const) {
        const value = planner[key];
        if (value !== undefined && !isPositiveInteger(value)) {
          problems.push(`planner.${key} must be a positive integer`);
        }
      }
      const verify = planner["verifyByCommand"];
      if (verify !== undefined && typeof verify !== "boolean") {
        problems.push("planner.verifyByCommand must be a boolean");
      }
    }
  }

  const mcpServers = input["mcpServers"];
  if (mcpServers !== undefined) {    if (!isRecord(mcpServers)) {
      problems.push("mcpServers must be an object");
    } else {
      for (const [name, server] of Object.entries(mcpServers)) {
        if (!SERVER_NAME.test(name)) {
          problems.push(`mcpServers.${name} name must use letters, digits, _ or -`);
          continue;
        }
        if (!isRecord(server)) {
          problems.push(`mcpServers.${name} must be an object`);
          continue;
        }
        const command = server["command"];
        if (typeof command !== "string" || command === "") {
          problems.push(`mcpServers.${name}.command must be a non-empty string`);
        }
        const args = server["args"];
        if (args !== undefined && (!Array.isArray(args) || args.some((arg) => typeof arg !== "string"))) {
          problems.push(`mcpServers.${name}.args must be an array of strings`);
        }
        const env = server["env"];
        if (env !== undefined && !isStringRecord(env)) {
          problems.push(`mcpServers.${name}.env must be an object mapping strings to strings`);
        }
        const cwd = server["cwd"];
        if (cwd !== undefined && (typeof cwd !== "string" || cwd === "")) {
          problems.push(`mcpServers.${name}.cwd must be a non-empty string`);
        }
        const timeoutMs = server["timeoutMs"];
        if (timeoutMs !== undefined && !isPositiveInteger(timeoutMs)) {
          problems.push(`mcpServers.${name}.timeoutMs must be a positive integer`);
        }
        const enabled = server["enabled"];
        if (enabled !== undefined && typeof enabled !== "boolean") {
          problems.push(`mcpServers.${name}.enabled must be a boolean`);
        }
      }
    }
  }

  const hooks = input["hooks"];
  if (hooks !== undefined) {
    if (!Array.isArray(hooks)) {
      problems.push("hooks must be an array");
    } else {
      hooks.forEach((hook, index) => {
        if (!isRecord(hook)) {
          problems.push(`hooks[${index}] must be an object`);
          return;
        }
        const event = hook["event"];
        if (typeof event !== "string" || !HOOK_EVENTS.has(event)) {
          problems.push(`hooks[${index}].event must be one of ${[...HOOK_EVENTS].join(", ")}`);
        }
        const command = hook["command"];
        if (
          !Array.isArray(command) ||
          command.length === 0 ||
          command[0] === "" ||
          command.some((part) => typeof part !== "string")
        ) {
          problems.push(`hooks[${index}].command must be a non-empty array of strings`);
        }
        const matcher = hook["matcher"];
        if (matcher !== undefined && (typeof matcher !== "string" || matcher === "")) {
          problems.push(`hooks[${index}].matcher must be a non-empty string`);
        }
        const timeoutMs = hook["timeoutMs"];
        if (timeoutMs !== undefined && !isPositiveInteger(timeoutMs)) {
          problems.push(`hooks[${index}].timeoutMs must be a positive integer`);
        }
        const enabled = hook["enabled"];
        if (enabled !== undefined && typeof enabled !== "boolean") {
          problems.push(`hooks[${index}].enabled must be a boolean`);
        }
      });
    }
  }

  return problems;
}
