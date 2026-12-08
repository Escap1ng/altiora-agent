import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../config/load.ts";
import { loadMemory, type MemoryResult } from "../config/memory.ts";
import { resolveAppPaths } from "../config/paths.ts";
import { MODEL_ROLES, resolveProfiles, type ModelRole, type ResolvedProfile } from "../config/profiles.ts";
import { FALLBACK_CONTEXT_WINDOW, type Config, type PermissionMode, type PermissionRule } from "../config/schema.ts";
import { buildSystemPrompt } from "../core/context.ts";
import { buildSubagentTypes, type SubagentType } from "../core/subagent.ts";
import { TokenEstimator } from "../core/tokens.ts";
import type { Message } from "../core/types.ts";
import { createPermissionEngine, type PermissionEngine } from "../permissions/engine.ts";
import { parseRuleString } from "../permissions/rules.ts";
import { fetchModelLimits, type ModelLimits } from "../providers/models.ts";
import { OpenAiCompatProvider } from "../providers/openai-compat.ts";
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
}

export interface ResolvedModel {
  name: string;
  provider: OpenAiCompatProvider;
  model: string;
  contextWindow: number;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface Runtime {
  config: Config;
  mode: PermissionMode;
  provider: OpenAiCompatProvider;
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
}

export type RuntimeResult = { ok: true; runtime: Runtime } | { ok: false; code: number };

const MODES: ReadonlySet<string> = new Set(["default", "plan", "unattended"]);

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

  if (config.model === "") {
    io.stderr.write("missing model: pass --model or set ALTIORA_MODEL\n");
    return { ok: false, code: 1 };
  }
  if (apiKey === undefined) {
    io.stderr.write(`missing api key: set ${config.apiKeyEnv}\n`);
    return { ok: false, code: 1 };
  }

  const profileResolution = resolveProfiles(config, io.env);
  if (!profileResolution.ok) {
    io.stderr.write(`${profileResolution.error}\n`);
    return { ok: false, code: 1 };
  }

  let contextWindow: number;
  let contextWindowSource: Runtime["contextWindowSource"];
  let modelLimits: ModelLimits | undefined;
  if (config.contextWindow === "auto") {
    modelLimits = await fetchModelLimits({ baseUrl: config.baseUrl, apiKey, model: config.model });
    if (modelLimits?.contextWindow === undefined) {
      contextWindow = FALLBACK_CONTEXT_WINDOW;
      contextWindowSource = "fallback";
    } else {
      contextWindow = modelLimits.contextWindow;
      contextWindowSource = "models";
    }
  } else {
    contextWindow = config.contextWindow;
    contextWindowSource = "config";
  }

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
  }
  const registry = createRegistry(allTools);
  const subagentRegistry = createRegistry(allTools.filter((tool) => tool.name !== "task"));
  const permissions = createPermissionEngine({ mode, rules, cwd: io.cwd, platform: process.platform });
  const providers = new Map<string, OpenAiCompatProvider>();
  const providerFor = (profile: ResolvedProfile): OpenAiCompatProvider => {
    const cacheKey = `${profile.baseUrl}\u0000${profile.apiKey}`;
    const cached = providers.get(cacheKey);
    if (cached !== undefined) return cached;
    const created = new OpenAiCompatProvider({ baseUrl: profile.baseUrl, apiKey: profile.apiKey });
    providers.set(cacheKey, created);
    return created;
  };
  const resolvedModels = {} as Record<ModelRole, ResolvedModel>;
  for (const role of MODEL_ROLES) {
    const profile = profileResolution.profiles[role];
    let window = profile.contextWindow;
    if (window === "auto") {
      if (profile.model === config.model && profile.baseUrl === config.baseUrl) {
        window = contextWindow;
      } else {
        const limits = await fetchModelLimits({
          baseUrl: profile.baseUrl,
          apiKey: profile.apiKey,
          model: profile.model,
        });
        window = limits?.contextWindow ?? FALLBACK_CONTEXT_WINDOW;
      }
    }
    resolvedModels[role] = {
      name: profile.name,
      provider: providerFor(profile),
      model: profile.model,
      contextWindow: window,
      ...(profile.temperature === undefined ? {} : { temperature: profile.temperature }),
      ...(profile.maxOutputTokens === undefined ? {} : { maxOutputTokens: profile.maxOutputTokens }),
    };
  }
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
    },
  };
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
    provider: "openai-compat",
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
