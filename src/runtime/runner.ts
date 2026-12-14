import { runAgent, type LoopOptions, type RunEvent, type RunResult } from "../core/loop.ts";
import { runPlanned, type ModelHandle } from "../core/orchestrator.ts";
import { createSubagentRunner } from "../core/subagent.ts";
import type { Message } from "../core/types.ts";
import type { ResolvedModel, Runtime, SessionSetup } from "./runtime.ts";

export interface TurnOptions {
  runtime: Runtime;
  session: SessionSetup;
  cwd: string;
  signal: AbortSignal;
  version: string;
  sessionDirectory: string;
  platform?: NodeJS.Platform;
  history?: Message[];
  turn?: number;
  systemPrompt?: string;
  confirm?: LoopOptions["confirm"];
  onEvent?: (event: RunEvent) => void;
  resume?: boolean;
}

function toModelHandle(resolved: ResolvedModel): ModelHandle {
  return {
    provider: resolved.provider,
    model: resolved.model,
    contextWindow: resolved.contextWindow,
    ...(resolved.temperature === undefined ? {} : { temperature: resolved.temperature }),
    ...(resolved.maxOutputTokens === undefined ? {} : { maxOutputTokens: resolved.maxOutputTokens }),
  };
}

export function buildLoopOptions(options: TurnOptions): LoopOptions {
  const { runtime, session } = options;
  const config = runtime.config;
  const platform = options.platform ?? process.platform;
  const systemPrompt = options.systemPrompt ?? runtime.systemPrompt;
  const checkpoints = {
    directory: options.sessionDirectory,
    sessionId: session.id,
    workspace: options.cwd,
    platform,
  };
  const history = options.history ?? session.history;
  const main = runtime.resolvedModels.main;
  const subagentRunner = createSubagentRunner({
    cwd: options.cwd,
    platform,
    signal: options.signal,
    registry: runtime.registry,
    permissions: runtime.permissions,
    baseSystemPrompt: systemPrompt,
    config,
    resolveModel: (role) => runtime.resolvedModels[role],
    types: runtime.subagentTypes,
    hooks: config.hooks,
    checkpoints,
    ...(options.confirm === undefined ? {} : { confirm: options.confirm }),
    ...(options.onEvent === undefined ? {} : { onEvent: options.onEvent }),
    sessionDirectory: options.sessionDirectory,
    parentSessionId: session.id,
    harnessVersion: options.version,
  });

  return {
    provider: runtime.provider,
    registry: runtime.registry,
    permissions: runtime.permissions,
    model: config.model,
    cwd: options.cwd,
    platform,
    signal: options.signal,
    maxSteps: config.maxSteps,
    maxToolCallsPerStep: config.maxToolCallsPerStep,
    maxOutputChars: config.maxOutputChars,
    bash: config.tools.bash,
    retry: config.retry,
    ...(history === undefined || history.length === 0 ? {} : { history }),
    turn: options.turn ?? session.turn,
    log: session.log,
    systemPrompt,
    estimator: runtime.estimator,
    compaction: config.compaction,
    hooks: config.hooks,
    checkpoints,
    contextWindow: runtime.contextWindow,
    ...(main.temperature === undefined ? {} : { temperature: main.temperature }),
    ...(main.maxOutputTokens === undefined ? {} : { maxOutputTokens: main.maxOutputTokens }),
    reserveOutputTokens: config.reserveOutputTokens,
    summarizer: {
      provider: runtime.resolvedModels.compaction.provider,
      model: runtime.resolvedModels.compaction.model,
    },
    subagentConcurrency: config.subagents.maxConcurrency,
    ...(options.confirm === undefined ? {} : { confirm: options.confirm }),
    runSubagent: async (request, call) => {
      const nested = await subagentRunner(request, call);
      return { text: nested.text, isError: nested.isError };
    },
    ...(options.onEvent === undefined ? {} : { onEvent: options.onEvent }),
  };
}

export async function runTurn(prompt: string, options: TurnOptions): Promise<RunResult> {
  const { runtime } = options;
  const config = runtime.config;
  const loopOptions = buildLoopOptions(options);
  if (config.strategy !== "plan-execute") return runAgent(prompt, loopOptions);

  return runPlanned(prompt, loopOptions, {
    planner: config.planner,
    plannerModel: toModelHandle(runtime.resolvedModels.planner),
    executorModel: toModelHandle(runtime.resolvedModels.executor),
    resume: options.resume === true,
  });
}
