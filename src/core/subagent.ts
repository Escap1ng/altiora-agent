import type {
  Config,
  HookConfig,
  SubagentModelRole,
  SubagentToolFilter,
  SubagentTypeConfig,
} from "../config/schema.ts";
import type { PermissionEngine } from "../permissions/engine.ts";
import type { CheckpointOptions } from "../session/checkpoints.ts";
import { openSession, sidecarSessionId } from "../session/log.ts";
import type { ToolRegistry } from "../tools/registry.ts";
import { runAgent, type LoopOptions, type RunEvent, type StopReason } from "./loop.ts";
import { TokenEstimator } from "./tokens.ts";
import type { Provider, Usage } from "./types.ts";

export interface SubagentType {
  name: string;
  description: string;
  promptSuffix?: string;
  toolFilter: SubagentToolFilter;
  modelRole: SubagentModelRole;
  maxSteps?: number;
}

export interface SubagentRequest {
  type?: string;
  description: string;
  prompt: string;
}

export interface SubagentModel {
  provider: Provider;
  model: string;
  contextWindow: number;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface SubagentResult {
  type: string;
  text: string;
  isError: boolean;
  stopReason: StopReason;
  usage: Usage;
  steps: number;
  sidecarId: string;
}

export interface SubagentRunnerDeps {
  cwd: string;
  platform: NodeJS.Platform;
  signal: AbortSignal;
  registry: ToolRegistry;
  permissions: PermissionEngine;
  baseSystemPrompt: string;
  config: Config;
  resolveModel: (role: SubagentModelRole) => SubagentModel;
  types?: ReadonlyMap<string, SubagentType>;
  hooks?: HookConfig[];
  checkpoints?: CheckpointOptions;
  confirm?: LoopOptions["confirm"];
  onEvent?: (event: RunEvent) => void;
  sessionDirectory: string;
  parentSessionId: string;
  harnessVersion?: string;
}

export const BUILTIN_SUBAGENTS: readonly SubagentType[] = [
  {
    name: "general",
    description: "General-purpose subagent with the full toolset.",
    toolFilter: "all",
    modelRole: "subagent",
  },
  {
    name: "explore",
    description: "Read-only subagent for searching and reading files.",
    toolFilter: "readonly",
    modelRole: "explore",
  },
];

const REPORT_SUFFIX = [
  "End your final message with these sections: Result, Files Changed, Evidence, Open Issues.",
  "Keep it short; the parent agent only sees this summary.",
].join("\n");

export function buildSubagentTypes(overrides: Record<string, SubagentTypeConfig>): Map<string, SubagentType> {
  const types = new Map(BUILTIN_SUBAGENTS.map((type) => [type.name, type]));
  for (const [name, override] of Object.entries(overrides)) {
    types.set(name, {
      name,
      description: override.description,
      toolFilter: override.toolFilter ?? "all",
      modelRole: override.modelRole ?? "subagent",
      ...(override.promptSuffix === undefined ? {} : { promptSuffix: override.promptSuffix }),
      ...(override.maxSteps === undefined ? {} : { maxSteps: override.maxSteps }),
    });
  }
  return types;
}

export function describeSubagentTypes(types: ReadonlyMap<string, SubagentType>): string {
  return [...types.values()].map((type) => `- ${type.name}: ${type.description}`).join("\n");
}

function failedResult(type: string, text: string, sidecarId = ""): SubagentResult {
  return {
    type,
    text,
    isError: true,
    stopReason: "failed",
    usage: { inputTokens: 0, outputTokens: 0 },
    steps: 0,
    sidecarId,
  };
}

export function createSubagentRunner(
  deps: SubagentRunnerDeps,
): (request: SubagentRequest, call?: { id: string }) => Promise<SubagentResult> {
  const types = deps.types ?? buildSubagentTypes({});
  let sequence = 0;

  return async (request, call) => {
    const type = types.get(request.type ?? "general");
    if (type === undefined) return failedResult(request.type ?? "general", `unknown subagent type: ${request.type}`);

    const model = deps.resolveModel(type.modelRole);
    const registry = deps.registry.filter(
      (name) => name !== "task" && (type.toolFilter === "all" || deps.registry.isReadOnly(name)),
    );
    sequence += 1;
    const suffix = call === undefined ? String(sequence) : call.id;
    const sidecarId = sidecarSessionId(deps.parentSessionId, suffix);
    const log = openSession(deps.sessionDirectory, sidecarId);
    if (log.records().length === 0 && deps.harnessVersion !== undefined) {
      log.append({
        t: "session/start",
        id: sidecarId,
        cwd: deps.cwd,
        model: model.model,
        provider: "subagent",
        harnessVersion: deps.harnessVersion,
      });
    }

    let steps = 0;
    const id = call?.id ?? `subagent-${sequence}`;
    deps.onEvent?.({
      type: "subagent-start",
      id,
      subagentType: type.name,
      description: request.description,
    });
    const onEvent = (event: RunEvent): void => {
      if (event.type === "step-start") steps += 1;
      deps.onEvent?.({ type: "subagent-event", id, event });
    };
    const systemPrompt = [deps.baseSystemPrompt, type.promptSuffix, REPORT_SUFFIX]
      .filter((part): part is string => part !== undefined && part !== "")
      .join("\n\n");

    try {
      const result = await runAgent(request.prompt, {
        provider: model.provider,
        registry,
        permissions: deps.permissions,
        model: model.model,
        cwd: deps.cwd,
        platform: deps.platform,
        signal: deps.signal,
        maxSteps: Math.min(deps.config.maxSteps, type.maxSteps ?? deps.config.subagents.maxSteps),
        maxToolCallsPerStep: deps.config.maxToolCallsPerStep,
        maxOutputChars: deps.config.maxOutputChars,
        bash: deps.config.tools.bash,
        retry: deps.config.retry,
        systemPrompt,
        estimator: new TokenEstimator(),
        compaction: deps.config.compaction,
        contextWindow: model.contextWindow,
        ...(model.temperature === undefined ? {} : { temperature: model.temperature }),
        ...(model.maxOutputTokens === undefined ? {} : { maxOutputTokens: model.maxOutputTokens }),
        reserveOutputTokens: deps.config.reserveOutputTokens,
        log,
        onEvent,
        ...(deps.hooks === undefined ? {} : { hooks: deps.hooks }),
        ...(deps.checkpoints === undefined ? {} : { checkpoints: deps.checkpoints }),
        ...(deps.confirm === undefined ? {} : { confirm: deps.confirm }),
      });
      deps.onEvent?.({
        type: "subagent-end",
        id,
        stopReason: result.stopReason,
        usage: result.usage,
      });
      return {
        type: type.name,
        text: result.text,
        isError: result.stopReason !== "completed",
        stopReason: result.stopReason,
        usage: result.usage,
        steps,
        sidecarId,
      };
    } catch (error) {
      deps.onEvent?.({
        type: "subagent-end",
        id,
        stopReason: "failed",
        usage: { inputTokens: 0, outputTokens: 0 },
      });
      return failedResult(type.name, error instanceof Error ? error.message : String(error), sidecarId);
    }
  };
}