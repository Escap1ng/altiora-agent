import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../config/load.ts";
import { loadMemory, type MemoryResult } from "../config/memory.ts";
import { resolveAppPaths } from "../config/paths.ts";
import { MODEL_ROLES, resolveModelSwitch, resolveProfiles, type ModelRole, type ResolvedProfile } from "../config/profiles.ts";
import { FALLBACK_CONTEXT_WINDOW, type Config, type PermissionMode, type PermissionRule } from "../config/schema.ts";
import { buildSystemPrompt } from "../core/context.ts";
import { buildSubagentTypes, type SubagentType } from "../core/subagent.ts";
import { TokenEstimator } from "../core/tokens.ts";
import type { Message, Provider } from "../core/types.ts";
import { createPermissionEngine, type PermissionEngine } from "../permissions/engine.ts";
import { parseRuleString } from "../permissions/rules.ts";
import { cachedProvider } from "../providers/factory.ts";
import { fetchModelLimits, type ModelLimits } from "../providers/models.ts";
import { providerKind, requiresApiKey } from "../providers/presets.ts";
import { deriveMessages } from "../session/derive.ts";
import { openSession, sessionPath, type SessionLog } from "../session/log.ts";
import { parseRecords, type Rec } from "../session/records.ts";
import { createRegistry, type ToolRegistry } from "../tools/registry.ts";
import { defaultTools } from "../tools/index.ts";
import { createMcpManager, type McpManager } from "../mcp/manager.ts";
import type { HarnessSpec } from "../session/spec.ts";
import { discoverSkills, skillCatalog, type Skill } from "../skills/skills.ts";
import { skillTool } from "../tools/skill.ts";

export interface RuntimeIo {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stderr: NodeJS.WritableStream;
  version: string;
  allowUnconfigured?: boolean;
}

export interface ResolvedModel {
  name: string;
  provider: Provider;
  model: string;
  contextWindow: number;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface McpServerRuntimeStatus {
  name: string;
  command: string;
  enabled: boolean;
  toolCount: number;
  error?: string;
}

export interface Runtime {
  config: Config;
  baseConfig: Config;
  providers: Map<string, Provider>;
  mode: PermissionMode;
  provider: Provider;
  resolvedModels: Record<ModelRole, ResolvedModel>;
  subagentTypes: Map<string, SubagentType>;
  registry: ToolRegistry;
  subagentRegistry: ToolRegistry;
  permissions: PermissionEngine;
  systemPrompt: string;
  memory: MemoryResult;
  estimator: TokenEstimator;
  contextWindow: number;
  contextWindowSource: "config" | "models" | "fallback";
  modelLimits: ModelLimits | undefined;
  skills: Skill[];
  mcp: McpManager | undefined;
  mcpServers: McpServerRuntimeStatus[];
}

export type RuntimeResult = { ok: true; runtime: Runtime } | { ok: false; code: number };

const MODES: ReadonlySet<string> = new Set(["default", "plan", "unattended", "auto", "full"]);

export async function buildRuntime(io: RuntimeIo, values: Record<string, unknown>): Promise<RuntimeResult> {
  let mode: PermissionMode;
  const requestedMode = values["permission-mode"];
  if (requestedMode === undefined) {
    mode = "default";
  } else if (typeof requestedMode === "string" && MODES.has(requestedMode)) {
    mode = requestedMode as PermissionMode;
  } else {
    io.stderr.write(`unknown permission mode: ${String(requestedMode)}\n`);
    return { ok: false, code: 2 };
  }

  const overrides: Partial<Config> = {};
  if (typeof values.model === "string") overrides.model = values.model;
  if (typeof values["base-url"] === "string") overrides.baseUrl = values["base-url"];
  if (typeof values["api-key-env"] === "string") overrides.apiKeyEnv = values["api-key-env"];
  if (typeof values.temperature === "string") overrides.temperature = Number(values.temperature);
  if (typeof values["max-output-tokens"] === "string") {
    overrides.maxOutputTokens = Number(values["max-output-tokens"]);
  }
  if (typeof values["max-steps"] === "string") overrides.maxSteps = Number(values["max-steps"]);
  if (typeof values.strategy === "string") {
    if (values.strategy !== "direct" && values.strategy !== "plan-execute") {
      io.stderr.write(`unknown strategy: ${values.strategy}\n`);
      return { ok: false, code: 2 };
    }
    overrides.strategy = values.strategy;
  }
  if (typeof values["context-window"] === "string") {
    const raw = values["context-window"];
    if (raw === "auto") {
      overrides.contextWindow = "auto";
    } else {
      const window = Number(raw);
      if (!Number.isInteger(window) || window <= 0) {
        io.stderr.write(`context-window must be a positive integer or auto, got ${raw}\n`);
        return { ok: false, code: 2 };
      }
      overrides.contextWindow = window;
    }
  }

  let loaded;
  try {
    loaded = loadConfig({
      cwd: io.cwd,
      env: io.env,
      configPath: typeof values.config === "string" ? values.config : undefined,
      trustProject: values["trust-project"] === true,
      overrides,
    });
  } catch (error) {
    io.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return { ok: false, code: 1 };
  }
  const { config, apiKey } = loaded;
  const unconfigured = config.model === "" && io.allowUnconfigured === true;

  if (config.model === "" && !unconfigured) {
    io.stderr.write("missing model: pass --model or set ALTIORA_MODEL\n");
    return { ok: false, code: 1 };
  }
  if (apiKey === undefined && requiresApiKey(config.provider) && !unconfigured) {
    io.stderr.write(`missing api key: set ${config.apiKeyEnv}\n`);
    return { ok: false, code: 1 };
  }

  const profileResolution = resolveProfiles(config, io.env);
  if (!profileResolution.ok) {
    io.stderr.write(`${profileResolution.error}\n`);
    return { ok: false, code: 1 };
  }

  const providers = new Map<string, Provider>();
  const providerFor = (profile: ResolvedProfile): Provider =>
    cachedProvider(providers, {
      provider: profile.provider,
      baseUrl: profile.baseUrl,
      apiKey: profile.apiKey,
    });

  const mainWindow: WindowInfo = unconfigured
    ? { contextWindow: FALLBACK_CONTEXT_WINDOW, contextWindowSource: "fallback", modelLimits: undefined }
    : await windowFor(profileResolution.profiles.main, config.contextWindow);
  const contextWindow = mainWindow.contextWindow;
  const contextWindowSource = mainWindow.contextWindowSource;
  const modelLimits = mainWindow.modelLimits;

  const rules: PermissionRule[] = [...config.permissions.rules];
  const allowRules = Array.isArray(values.allow)
    ? values.allow.filter((value): value is string => typeof value === "string")
    : [];
  const denyRules = Array.isArray(values.deny)
    ? values.deny.filter((value): value is string => typeof value === "string")
    : [];
  for (const [index, rule] of allowRules.entries()) {
    rules.push(parseRuleString(rule, "allow", `cli-allow-${index}`));
  }
  for (const [index, rule] of denyRules.entries()) {
    rules.push(parseRuleString(rule, "deny", `cli-deny-${index}`));
  }

  const subagentTypes = buildSubagentTypes(config.subagents.types);
  const allTools = defaultTools(subagentTypes);
  const appPaths = resolveAppPaths(io.env);
  const skills = discoverSkills({
    cwd: io.cwd,
    globalDir: join(appPaths.configDir, "skills"),
    platform: process.platform,
  });
  if (skills.length > 0) allTools.push(skillTool(skills));
  let mcp: McpManager | undefined;
  let mcpServers: McpServerRuntimeStatus[] = [];
  if (Object.keys(config.mcpServers).length > 0) {
    mcp = createMcpManager({
      servers: config.mcpServers,
      cwd: io.cwd,
      reservedNames: allTools.map((tool) => tool.name),
    });
    const discovered = await mcp.discover();
    allTools.push(...discovered.tools);
    for (const failure of discovered.failures) {
      io.stderr.write(`mcp server ${failure.server} unavailable: ${failure.error}\n`);
    }
    const byName = new Map(discovered.servers.map((entry) => [entry.server, entry]));
    mcpServers = Object.entries(config.mcpServers).map(([name, server]) => {
      const status = byName.get(name);
      const base: McpServerRuntimeStatus = {
        name,
        command: [server.command, ...(server.args ?? [])].join(" "),
        enabled: server.enabled !== false,
        toolCount: status?.toolCount ?? 0,
      };
      return status?.error === undefined ? base : { ...base, error: status.error };
    });
  }
  const registry = createRegistry(allTools);
  const subagentRegistry = createRegistry(allTools.filter((tool) => tool.name !== "task"));
  const permissions = createPermissionEngine({ mode, rules, cwd: io.cwd, platform: process.platform });
  const resolvedModels = await buildResolvedModels(
    config,
    profileResolution.profiles,
    providerFor,
    mainWindow,
  );
  const provider = resolvedModels.main.provider;
  const memory = loadMemory({
    cwd: io.cwd,
    globalFile: appPaths.memoryFile,
    platform: process.platform,
  });
  const systemPrompt = buildSystemPrompt({
    cwd: io.cwd,
    platform: process.platform,
    shell: config.tools.bash.shell,
    memory: memory.text,
    skills: skillCatalog(skills),
  });
  const estimator = new TokenEstimator();

  return {
    ok: true,
    runtime: {
      config,
      baseConfig: config,
      providers,
      mode,
      provider,
      resolvedModels,
      subagentTypes,
      registry,
      subagentRegistry,
      permissions,
      systemPrompt,
      memory,
      estimator,
      contextWindow,
      contextWindowSource,
      modelLimits,
      skills,
      mcp,
      mcpServers,
    },
  };
}

interface WindowInfo {
  contextWindow: number;
  contextWindowSource: Runtime["contextWindowSource"];
  modelLimits: ModelLimits | undefined;
}

async function windowFor(profile: ResolvedProfile, configured: Config["contextWindow"]): Promise<WindowInfo> {
  if (configured !== "auto") {
    return { contextWindow: configured, contextWindowSource: "config", modelLimits: undefined };
  }
  const limits = await fetchModelLimits({
    provider: profile.provider,
    baseUrl: profile.baseUrl,
    apiKey: profile.apiKey,
    model: profile.model,
  });
  if (limits?.contextWindow === undefined) {
    return { contextWindow: FALLBACK_CONTEXT_WINDOW, contextWindowSource: "fallback", modelLimits: limits };
  }
  return { contextWindow: limits.contextWindow, contextWindowSource: "models", modelLimits: limits };
}

async function buildResolvedModels(
  config: Config,
  profiles: Record<ModelRole, ResolvedProfile>,
  providerFor: (profile: ResolvedProfile) => Provider,
  mainWindow: WindowInfo,
): Promise<Record<ModelRole, ResolvedModel>> {
  const resolved = {} as Record<ModelRole, ResolvedModel>;
  for (const role of MODEL_ROLES) {
    const profile = profiles[role];
    const usesMain =
      profile.name === "main" ||
      (profile.model === config.model &&
        profile.baseUrl === config.baseUrl &&
        profile.provider === config.provider);
    let window: number;
    if (profile.contextWindow === "auto") {
      window = usesMain ? mainWindow.contextWindow : (await windowFor(profile, "auto")).contextWindow;
    } else {
      window = profile.contextWindow;
    }
    resolved[role] = {
      name: profile.name,
      provider: providerFor(profile),
      model: profile.model,
      contextWindow: window,
      ...(profile.temperature === undefined ? {} : { temperature: profile.temperature }),
      ...(profile.maxOutputTokens === undefined ? {} : { maxOutputTokens: profile.maxOutputTokens }),
    };
  }
  return resolved;
}

export type SwitchOutcome =
  | {
      ok: true;
      model: string;
      provider: string;
      contextWindow: number;
      contextWindowSource: Runtime["contextWindowSource"];
    }
  | { ok: false; message: string };

export async function switchMainModel(
  runtime: Runtime,
  env: NodeJS.ProcessEnv,
  target: string,
): Promise<SwitchOutcome> {
  const switched = resolveModelSwitch(runtime.baseConfig, env, target);
  if (!switched.ok) return { ok: false, message: switched.error };
  const { config, profiles } = switched.value;
  const mainWindow = await windowFor(profiles.main, config.contextWindow);
  const providerFor = (profile: ResolvedProfile): Provider =>
    cachedProvider(runtime.providers, {
      provider: profile.provider,
      baseUrl: profile.baseUrl,
      apiKey: profile.apiKey,
    });
  runtime.config = config;
  runtime.resolvedModels = await buildResolvedModels(config, profiles, providerFor, mainWindow);
  runtime.provider = runtime.resolvedModels.main.provider;
  runtime.contextWindow = mainWindow.contextWindow;
  runtime.contextWindowSource = mainWindow.contextWindowSource;
  runtime.modelLimits = mainWindow.modelLimits;
  return {
    ok: true,
    model: config.model,
    provider: config.provider,
    contextWindow: mainWindow.contextWindow,
    contextWindowSource: mainWindow.contextWindowSource,
  };
}

export function providerRecordName(provider: string): string {
  const kind = providerKind(provider);
  if (kind === "anthropic") return "anthropic";
  if (kind === "gemini") return "gemini";
  if (kind === undefined) return provider;
  return provider === "openai" ? "openai-compat" : provider;
}

export interface SessionSetup {
  id: string;
  log: SessionLog;
  history: Message[] | undefined;
  turn: number;
}

function newSessionId(): string {
  return `s_${Date.now().toString(36)}_${randomBytes(3).toString("hex")}`;
}

export interface SessionOptions {
  directory: string;
  cwd: string;
  model: string;
  provider?: string;
  version: string;
  resumeId: string | undefined;
  forkId: string | undefined;
  spec?: HarnessSpec;
}

export function prepareSession(options: SessionOptions): SessionSetup {
  type StartRecord = Extract<Rec, { t: "session/start" }>;
  const header = (id: string): Omit<StartRecord, "v" | "ts"> => ({
    t: "session/start",
    id,
    cwd: options.cwd,
    model: options.model,
    provider: options.provider ?? "openai-compat",
    harnessVersion: options.version,
    ...(options.spec === undefined
      ? {}
      : { toolNames: options.spec.toolNames, configFingerprint: options.spec.configFingerprint }),
  });

  const startRecord = (id: string): SessionSetup => {
    const log = openSession(options.directory, id);
    if (log.records().length === 0) log.append(header(id));
    return { id, log, history: undefined, turn: 1 };
  };

  if (options.resumeId === undefined && options.forkId === undefined) return startRecord(newSessionId());

  const sourceId = options.resumeId ?? options.forkId!;
  const sourcePath = sessionPath(options.directory, sourceId);
  let raw: string;
  try {
    raw = readFileSync(sourcePath, "utf8");
  } catch {
    throw new Error(`session not found: ${sourceId}`);
  }
  const records = parseRecords(raw);
  const history = deriveMessages(records).messages;
  const turn = records.filter((record) => record.t === "turn/start").length + 1;

  if (options.forkId === undefined) {
    return { id: sourceId, log: openSession(options.directory, sourceId), history, turn };
  }

  const id = newSessionId();
  const head = JSON.stringify({ v: 1, ts: Date.now(), ...header(id) });
  writeFileSync(sessionPath(options.directory, id), `${head}\n${raw}`, "utf8");
  return { id, log: openSession(options.directory, id), history, turn };
}
