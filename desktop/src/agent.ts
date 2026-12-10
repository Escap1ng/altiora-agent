import { mkdirSync } from "node:fs";
import { Writable } from "node:stream";
import { sessionDirFor, resolveAppPaths } from "../core-dist/config/paths.js";
import {
  buildRuntime,
  prepareSession,
  providerRecordName,
  switchMainModel,
  type Runtime,
  type SessionSetup,
} from "../core-dist/cli/runtime.js";
import { toHarnessError } from "../core-dist/core/errors.js";
import { runAgent, type LoopOptions, type RunEvent, type StopReason } from "../core-dist/core/loop.js";
import { isWorkMode, withWorkMode, type WorkMode } from "../core-dist/core/modes.js";
import { runPlanned } from "../core-dist/core/orchestrator.js";
import { createSubagentRunner } from "../core-dist/core/subagent.js";
import type { Message, Usage } from "../core-dist/core/types.js";
import { deriveMessages } from "../core-dist/session/derive.js";
import { fingerprintConfig } from "../core-dist/session/spec.js";
import { listSessions, type SessionSummary } from "../core-dist/session/store.js";

export interface ModelChoice {
  name: string;
  model: string;
  provider: string;
  contextWindow: number | "auto";
  active: boolean;
}

export interface ReadyState {
  workspace: string;
  model: string;
  provider: string;
  baseUrl: string;
  contextWindow: number;
  contextWindowSource: "config" | "models" | "fallback";
  sessionId: string;
  sessionTitle: string;
  permissionMode: string;
  workMode: WorkMode;
  memoryFile: string;
  configFile: string;
  version: string;
  models: ModelChoice[];
}

export interface CatalogSkill {
  name: string;
  description: string;
  source: "user" | "project";
  path: string;
  truncated: boolean;
}

export interface CatalogConnection {
  name: string;
  enabled: boolean;
  command: string;
  toolCount: number;
  error?: string;
}

export interface CatalogState {
  skills: CatalogSkill[];
  connections: CatalogConnection[];
}

export interface ConfirmRequest {
  id: string;
  tool: string;
  resources: string[];
  reason: string;
}

export interface AgentOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  version: string;
  send: (channel: string, payload: unknown) => void;
  workMode?: WorkMode;
}

export type RunOutcome = { ok: true; stopReason: StopReason } | { ok: false; message: string };

export type OpenOutcome =
  | { ok: true; sessionId: string; title: string; history: Message[] }
  | { ok: false; message: string };

export class AgentService {
  private readonly options: AgentOptions;
  private runtime: Runtime;
  private session: SessionSetup;
  private history: Message[];
  private turn: number;
  private running: AbortController | undefined;
  private resumePlan = false;
  private confirmSeq = 0;
  private workMode: WorkMode;
  private readonly pendingConfirms = new Map<string, (approved: boolean) => void>();

  private constructor(options: AgentOptions, runtime: Runtime, session: SessionSetup) {
    this.options = options;
    this.runtime = runtime;
    this.session = session;
    this.history = session.history ?? [];
    this.turn = session.turn;
    this.workMode = options.workMode ?? "main";
  }

  static async create(options: AgentOptions): Promise<AgentService> {
    let stderr = "";
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        stderr += String(chunk);
        callback();
      },
    });
    const built = await buildRuntime(
      { cwd: options.cwd, env: options.env, stderr: sink, version: options.version, allowUnconfigured: true },
      {},
    );
    if (!built.ok) throw new Error(stderr.trim() || "cannot start the agent runtime");

    const directory = AgentService.directoryFor(options);
    mkdirSync(directory, { recursive: true });
    const session = prepareSession({
      directory,
      cwd: options.cwd,
      model: built.runtime.config.model,
      provider: providerRecordName(built.runtime.config.provider),
      version: options.version,
      resumeId: undefined,
      forkId: undefined,
      spec: {
        toolNames: built.runtime.registry.names(),
        configFingerprint: fingerprintConfig(built.runtime.config),
      },
    });
    return new AgentService(options, built.runtime, session);
  }

  private static directoryFor(options: AgentOptions): string {
    return sessionDirFor(options.cwd, resolveAppPaths(options.env));
  }

  state(): ReadyState {
    return {
      workspace: this.options.cwd,
      model: this.runtime.config.model,
      provider: this.runtime.config.provider,
      baseUrl: this.runtime.config.baseUrl,
      contextWindow: this.runtime.contextWindow,
      contextWindowSource: this.runtime.contextWindowSource,
      sessionId: this.session.id,
      sessionTitle: this.sessionTitle(),
      permissionMode: this.runtime.mode,
      workMode: this.workMode,
      memoryFile: resolveAppPaths(this.options.env).memoryFile,
      configFile: resolveAppPaths(this.options.env).configFile,
      version: this.options.version,
      models: this.modelChoices(),
    };
  }

  private sessionTitle(): string {
    return listSessions(AgentService.directoryFor(this.options)).find((entry) => entry.id === this.session.id)?.title ?? "";
  }

  private modelChoices(): ModelChoice[] {
    return Object.keys(this.runtime.config.models)
      .sort()
      .map((name) => {
        const profile = this.runtime.config.models[name]!;
        const provider = profile.provider ?? this.runtime.config.provider;
        return {
          name,
          model: profile.model,
          provider,
          contextWindow: profile.contextWindow ?? "auto",
          active:
            this.runtime.config.model === profile.model && this.runtime.config.provider === provider,
        };
      });
  }

  catalog(): CatalogState {
    return {
      skills: this.runtime.skills.map(({ name, description, source, path, truncated }) => ({
        name,
        description,
        source,
        path,
        truncated,
      })),
      connections: this.runtime.mcpServers.map((server) => ({
        name: server.name,
        enabled: server.enabled,
        command: server.command,
        toolCount: server.toolCount,
        ...(server.error === undefined ? {} : { error: server.error }),
      })),
    };
  }

  async switchModel(target: string): Promise<{ ok: true; state: ReadyState } | { ok: false; message: string }> {
    if (this.running !== undefined) return { ok: false, message: "stop the current turn first" };
    const switched = await switchMainModel(this.runtime, this.options.env, target);
    if (!switched.ok) return switched;
    this.session.log.append({
      t: "notice",
      level: "info",
      text: `model switched to ${switched.model} (${switched.provider})`,
    });
    return { ok: true, state: this.state() };
  }

  setWorkMode(mode: WorkMode): void {
    this.workMode = mode;
  }

  async reloadModel(
    env: NodeJS.ProcessEnv,
  ): Promise<{ ok: true; state: ReadyState } | { ok: false; message: string }> {
    if (this.running !== undefined) return { ok: false, message: "stop the current turn first" };
    const mode = this.runtime.mode;
    let stderr = "";
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        stderr += String(chunk);
        callback();
      },
    });
    const built = await buildRuntime(
      {
        cwd: this.options.cwd,
        env,
        stderr: sink,
        version: this.options.version,
        allowUnconfigured: true,
      },
      {},
    );
    if (!built.ok) return { ok: false, message: stderr.trim() || "cannot reload the runtime" };
    built.runtime.permissions.setMode(mode);
    built.runtime.mode = mode;
    this.runtime = built.runtime;
    this.options.env = env;
    this.session.log.append({
      t: "notice",
      level: "info",
      text: `model configured: ${built.runtime.config.model} (${built.runtime.config.provider})`,
    });
    return { ok: true, state: this.state() };
  }

  isRunning(): boolean {
    return this.running !== undefined;
  }

  setMode(mode: "default" | "plan" | "unattended" | "auto" | "full"): void {
    this.runtime.permissions.setMode(mode);
    this.runtime.mode = mode;
  }

  sessions(): SessionSummary[] {
    return listSessions(AgentService.directoryFor(this.options));
  }

  sessionDirectory(): string {
    return AgentService.directoryFor(this.options);
  }

  abort(): void {
    this.running?.abort();
    this.resolveAllConfirms(false);
  }

  dispose(): void {
    this.runtime.mcp?.close();
  }

  resolveConfirm(id: string, approved: boolean): boolean {
    const resolve = this.pendingConfirms.get(id);
    if (resolve === undefined) return false;
    this.pendingConfirms.delete(id);
    resolve(approved);
    return true;
  }

  async openSession(id: string): Promise<OpenOutcome> {
    if (this.running !== undefined) return { ok: false, message: "stop the current turn first" };
    try {
      const setup = prepareSession({
        directory: AgentService.directoryFor(this.options),
        cwd: this.options.cwd,
        model: this.runtime.config.model,
        provider: providerRecordName(this.runtime.config.provider),
        version: this.options.version,
        resumeId: id,
        forkId: undefined,
        spec: {
          toolNames: this.runtime.registry.names(),
          configFingerprint: fingerprintConfig(this.runtime.config),
        },
      });
      this.session = setup;
      this.history = setup.history ?? [];
      this.turn = setup.turn;
      this.resumePlan = true;
      return {
        ok: true,
        sessionId: setup.id,
        title: this.sessionTitle(),
        history: deriveMessages(setup.log.records()).messages,
      };
    } catch (error) {
      return { ok: false, message: (error as Error).message };
    }
  }

  newSession(): OpenOutcome {
    if (this.running !== undefined) return { ok: false, message: "stop the current turn first" };
    const setup = prepareSession({
      directory: AgentService.directoryFor(this.options),
      cwd: this.options.cwd,
      model: this.runtime.config.model,
      version: this.options.version,
      resumeId: undefined,
      forkId: undefined,
      spec: {
        toolNames: this.runtime.registry.names(),
        configFingerprint: fingerprintConfig(this.runtime.config),
      },
    });
    this.session = setup;
    this.history = [];
    this.turn = setup.turn;
    this.resumePlan = false;
    return { ok: true, sessionId: setup.id, title: "", history: [] };
  }

  async run(prompt: string): Promise<RunOutcome> {
    if (this.running !== undefined) return { ok: false, message: "a turn is already running" };
    if (this.runtime.config.model === "") {
      return { ok: false, message: "no model configured: add a model profile or set model in the config file" };
    }
    const controller = new AbortController();
    this.running = controller;

    const {
      provider,
      registry,
      resolvedModels,
      subagentTypes,
      permissions,
      systemPrompt: baseSystemPrompt,
      estimator,
      config,
      contextWindow,
    } = this.runtime;
    const systemPrompt = withWorkMode(baseSystemPrompt, this.workMode);

    try {
      const loopOptions: LoopOptions = {
        provider,
        registry,
        permissions,
        model: config.model,
        cwd: this.options.cwd,
        platform: process.platform,
        signal: controller.signal,
        maxSteps: config.maxSteps,
        maxToolCallsPerStep: config.maxToolCallsPerStep,
        maxOutputChars: config.maxOutputChars,
        bash: config.tools.bash,
        retry: config.retry,
        ...(this.history.length === 0 ? {} : { history: this.history }),
        turn: this.turn,
        log: this.session.log,
        systemPrompt,
        estimator,
        compaction: config.compaction,
        hooks: config.hooks,
        checkpoints: {
          directory: AgentService.directoryFor(this.options),
          sessionId: this.session.id,
          workspace: this.options.cwd,
          platform: process.platform,
        },
        contextWindow,
        ...(resolvedModels.main.temperature === undefined
          ? {}
          : { temperature: resolvedModels.main.temperature }),
        ...(resolvedModels.main.maxOutputTokens === undefined
          ? {}
          : { maxOutputTokens: resolvedModels.main.maxOutputTokens }),
        reserveOutputTokens: config.reserveOutputTokens,
        subagentConcurrency: config.subagents.maxConcurrency,
        confirm: (request) => this.askConfirm(request),
        runSubagent: async (request, call) => {
          const runner = createSubagentRunner({
            cwd: this.options.cwd,
            platform: process.platform,
            signal: controller.signal,
            registry,
            permissions,
            baseSystemPrompt: systemPrompt,
            config,
            resolveModel: (role) => resolvedModels[role],
            types: subagentTypes,
            hooks: config.hooks,
            checkpoints: {
              directory: AgentService.directoryFor(this.options),
              sessionId: this.session.id,
              workspace: this.options.cwd,
              platform: process.platform,
            },
            confirm: (request) => this.askConfirm(request),
            onEvent: (event) => this.options.send("altiora:event", event),
            sessionDirectory: AgentService.directoryFor(this.options),
            parentSessionId: this.session.id,
            harnessVersion: this.options.version,
          });
          const nested = await runner(request, call);
          return { text: nested.text, isError: nested.isError };
        },
        onEvent: (event: RunEvent) => this.options.send("altiora:event", event),
      };

      const result =
        config.strategy === "plan-execute"
          ? await runPlanned(prompt, loopOptions, {
              planner: config.planner,
              plannerModel: {
                provider: resolvedModels.planner.provider,
                model: resolvedModels.planner.model,
                contextWindow: resolvedModels.planner.contextWindow,
                ...(resolvedModels.planner.temperature === undefined
                  ? {}
                  : { temperature: resolvedModels.planner.temperature }),
                ...(resolvedModels.planner.maxOutputTokens === undefined
                  ? {}
                  : { maxOutputTokens: resolvedModels.planner.maxOutputTokens }),
              },
              executorModel: {
                provider,
                model: config.model,
                contextWindow,
                ...(resolvedModels.main.temperature === undefined
                  ? {}
                  : { temperature: resolvedModels.main.temperature }),
                ...(resolvedModels.main.maxOutputTokens === undefined
                  ? {}
                  : { maxOutputTokens: resolvedModels.main.maxOutputTokens }),
              },
              resume: this.resumePlan,
            })
          : await runAgent(prompt, loopOptions);
      this.resumePlan = false;

      this.history = result.messages;
      this.turn += 1;
      this.options.send("altiora:run-finished", {
        stopReason: result.stopReason,
        usage: result.usage,
      } satisfies { stopReason: StopReason; usage: Usage });
      return { ok: true, stopReason: result.stopReason };
    } catch (error) {
      const failure = toHarnessError(error, "provider");
      this.history = [...this.history, { role: "user", content: prompt }];
      this.options.send("altiora:run-error", { message: failure.message, code: failure.code });
      return { ok: false, message: failure.message };
    } finally {
      this.running = undefined;
      this.resolveAllConfirms(false);
    }
  }

  private askConfirm(request: { tool: string; resources: string[]; reason: string }): Promise<boolean> {
    const id = `confirm-${++this.confirmSeq}`;
    return new Promise<boolean>((resolve) => {
      this.pendingConfirms.set(id, resolve);
      this.options.send("altiora:confirm-request", {
        id,
        tool: request.tool,
        resources: request.resources,
        reason: request.reason,
      } satisfies ConfirmRequest);
    });
  }

  private resolveAllConfirms(approved: boolean): void {
    for (const [id, resolve] of this.pendingConfirms) {
      this.pendingConfirms.delete(id);
      resolve(approved);
    }
  }
}
