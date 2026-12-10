import { mkdirSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { sessionDirFor } from "../config/paths.ts";

import { compactMessages, compactionThreshold } from "../core/compaction.ts";
import { toHarnessError } from "../core/errors.ts";
import { runAgent, type LoopOptions, type RunEvent } from "../core/loop.ts";
import { runPlanned } from "../core/orchestrator.ts";
import { createSubagentRunner } from "../core/subagent.ts";
import type { Message } from "../core/types.ts";

import { rewindSession } from "../session/checkpoints.ts";
import { deriveMessages } from "../session/derive.ts";
import { computeStats } from "../session/stats.ts";
import { fingerprintConfig } from "../session/spec.ts";
import {
  buildRuntime,
  prepareSession,
  providerRecordName,
  switchMainModel,
  type SessionSetup,
} from "./runtime.ts";

export interface ChatIo {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdin: NodeJS.ReadableStream;
  stdout: NodeJS.WritableStream;
  stderr: NodeJS.WritableStream;
  version: string;
}

export async function chatCommand(argv: string[], io: ChatIo): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: false,
    options: {
      model: { type: "string" },
      "base-url": { type: "string" },
      config: { type: "string" },
      "trust-project": { type: "boolean" },
      "api-key-env": { type: "string" },
      "max-steps": { type: "string" },
      "context-window": { type: "string" },
      "permission-mode": { type: "string" },
      strategy: { type: "string" },
      allow: { type: "string", multiple: true },
      deny: { type: "string", multiple: true },
      resume: { type: "string" },
    },
  });

  const built = await buildRuntime(
    { cwd: io.cwd, env: io.env, stderr: io.stderr, version: io.version },
    values,
  );
  if (!built.ok) return built.code;
  const runtime = built.runtime;
  if (typeof values.model === "string" && runtime.config.models[values.model] !== undefined) {
    const switched = await switchMainModel(runtime, io.env, values.model);
    if (!switched.ok) {
      io.stderr.write(`${switched.message}\n`);
      runtime.mcp?.close();
      return 1;
    }
  }
  const {
    config,
    subagentTypes,
    registry,
    permissions,
    systemPrompt,
    memory,
    estimator,
    contextWindow,
    contextWindowSource,
  } = runtime;
  let provider = runtime.provider;
  let resolvedModels = runtime.resolvedModels;

  let model = config.model;
  let activeWindow = contextWindow;
  let windowSource = contextWindowSource;

  const sessionDirectory = sessionDirFor(io.cwd);
  mkdirSync(sessionDirectory, { recursive: true });

  const openSessionFor = (resumeId: string | undefined): SessionSetup =>
    prepareSession({
      directory: sessionDirectory,
      cwd: io.cwd,
      model,
      provider: providerRecordName(runtime.config.provider),
      version: io.version,
      resumeId,
      forkId: undefined,
      spec: { toolNames: registry.names(), configFingerprint: fingerprintConfig(config) },
    });

  let session: SessionSetup;
  try {
    session = openSessionFor(typeof values.resume === "string" ? values.resume : undefined);
  } catch (error) {
    io.stderr.write(`cannot open session: ${(error as Error).message}\n`);
    built.runtime.mcp?.close();
    return 1;
  }

  const rl = createInterface({ input: io.stdin, output: io.stdout, terminal: false });
  let active: AbortController | undefined;

  rl.on("SIGINT", () => {
    if (active !== undefined) {
      active.abort();
      return;
    }
    rl.close();
  });

  io.stdout.write(
    `Altiora interactive. Session ${session.id}. Window ${activeWindow} (${windowSource}). Type /help for commands.\n`,
  );

  let history: Message[] = session.history ?? [];
  let turn = session.turn;
  let resumePlan = typeof values.resume === "string";

  for (;;) {
    let line: string;
    try {
      line = await rl.question("altiora> ");
    } catch {
      break;
    }
    const input = line.trim();
    if (input === "") continue;
    if (input === "/exit" || input === "/quit") break;
    if (input === "/help") {
      io.stdout.write(
        "/new start a fresh session\n" +
          "/stats show session usage and context\n" +
          "/compress summarize the conversation history\n" +
          "/rewind [seq] restore files and truncate the session to a checkpoint\n" +
          "/model [name] show or switch the model\n" +
          "/exit quit\n" +
          "anything else runs a turn\n",
      );
      continue;
    }
    if (input === "/stats") {
      const stats = computeStats(session.log.records());
      const estimated = estimator.estimateMessages(history);
      const threshold = compactionThreshold(config.compaction, activeWindow, config.reserveOutputTokens);
      io.stdout.write(
        `turns=${stats.turns} steps=${stats.steps} input=${stats.inputTokens} output=${stats.outputTokens} cached=${stats.cachedInputTokens}\n` +
          `tools=${stats.toolCalls} errors=${stats.toolErrors} denied=${stats.toolDenials} duration=${stats.toolDurationMs}ms compactions=${stats.compactions} permission_denials=${stats.permissionDenials}\n` +
          `context=${estimated}/${activeWindow} threshold=${threshold} source=${windowSource}\n` +
          `memory files=${memory.files.length} chars=${memory.chars} truncated=${memory.truncated ? "yes" : "no"}\n`,
      );
      continue;
    }
    if (input === "/compress") {
      active = new AbortController();
      const controller = active;
      try {
        const outcome = await compactMessages(history, {
          provider,
          model,
          config: config.compaction,
          estimator,
          signal: controller.signal,
          policy: config.retry,
          summarizer: {
            provider: resolvedModels.compaction.provider,
            model: resolvedModels.compaction.model,
          },
        });
        if (outcome === null) {
          io.stdout.write("nothing to compress\n");
        } else {
          session.log.append({
            t: "compaction",
            tokensBefore: outcome.tokensBefore,
            tokensAfter: outcome.tokensAfter,
            summary: outcome.summary,
            keptMessages: outcome.kept,
          });
          history = outcome.messages;
          io.stdout.write(`[compacted ${outcome.tokensBefore} -> ${outcome.tokensAfter} estimated tokens]\n`);
        }
      } catch (error) {
        io.stderr.write(`${toHarnessError(error, "provider").message}\n`);
      } finally {
        active = undefined;
      }
      continue;
    }
    if (input === "/rewind" || input.startsWith("/rewind ")) {
      const raw = input.slice("/rewind".length).trim();
      const to = raw === "" ? undefined : Number(raw);
      if (raw !== "" && (!Number.isInteger(to) || (to as number) <= 0)) {
        io.stderr.write(`/rewind expects a positive checkpoint number, got ${raw}\n`);
        continue;
      }
      try {
        const result = await rewindSession({
          directory: sessionDirectory,
          sessionId: session.id,
          to: to as number | undefined,
        });
        const records = session.log.records();
        history = deriveMessages(records).messages;
        turn = records.filter((record) => record.t === "turn/start").length + 1;
        io.stdout.write(
          `rewound to checkpoint ${result.seq}: restored ${result.restored.length}, removed ${result.removed.length}, ` +
            `dropped ${result.droppedRecords} records\n`,
        );
      } catch (error) {
        io.stderr.write(`${(error as Error).message}\n`);
      }
      continue;
    }
    if (input === "/model" || input.startsWith("/model ")) {
      const requested = input.slice("/model".length).trim();
      const modelState = (): string => {
        const routeText = (): string => {
          const configured = ([
            ["compaction", "compaction"],
            ["subagent", "subagentDefault"],
            ["explore", "explore"],
            ["planner", "planner"],
            ["executor", "executor"],
          ] as const).filter(([, key]) => runtime.config.routing[key] !== undefined);
          if (configured.length === 0) return "";
          return ` routes: ${configured.map(([role]) => `${role}=${resolvedModels[role].model}`).join(" ")}`;
        };
        return `model ${model} provider=${runtime.config.provider} window=${activeWindow} (${windowSource})${routeText()}`;
      };
      if (requested === "") {
        io.stdout.write(`${modelState()}\n`);
        const targets = Object.keys(runtime.config.models).sort();
        if (targets.length > 0) {
          io.stdout.write(
            `targets: ${targets
              .map((name) => {
                const profile = runtime.config.models[name]!;
                return `${name}=${profile.model}@${profile.provider ?? runtime.config.provider}`;
              })
              .join(" ")}\n`,
          );
        }
        continue;
      }
      const switched = await switchMainModel(runtime, io.env, requested);
      if (!switched.ok) {
        io.stderr.write(`${switched.message}\n`);
        continue;
      }
      model = switched.model;
      activeWindow = switched.contextWindow;
      windowSource = switched.contextWindowSource;
      provider = runtime.provider;
      resolvedModels = runtime.resolvedModels;
      session.log.append({ t: "notice", level: "info", text: `model switched to ${model} (${switched.provider})` });
      io.stdout.write(`${modelState()}\n`);
      continue;
    }
    if (input === "/new") {
      session = openSessionFor(undefined);
      history = session.history ?? [];
      turn = session.turn;
      resumePlan = false;
      io.stdout.write(`new session ${session.id}\n`);
      continue;
    }

    active = new AbortController();
    const controller = active;
    const confirm = async (request: { tool: string; resources: string[]; reason: string }): Promise<boolean> => {
      try {
        const answer = await rl.question(
          `allow ${request.tool} (${request.resources.join(", ") || request.reason})? [y/N] `,
        );
        return /^y(es)?$/i.test(answer.trim());
      } catch {
        return false;
      }
    };
    const emit = (event: RunEvent): void => {
      if (event.type === "text-delta") io.stdout.write(event.text);
      else if (event.type === "tool-call") io.stdout.write(`\n[${event.name}]\n`);
      else if (event.type === "tool-result" && event.isError) {
        io.stdout.write(`[${event.name}] ${event.output.split("\n")[0]}\n`);
      } else if (event.type === "compaction") {
        io.stdout.write(`[compacted ${event.tokensBefore} -> ${event.tokensAfter}]\n`);
      } else if (event.type === "subagent-start") {
        io.stdout.write(`\n[subagent ${event.subagentType}] ${event.description}\n`);
      } else if (event.type === "subagent-end" && event.stopReason !== "completed") {
        io.stdout.write(`[subagent stopped: ${event.stopReason}]\n`);
      } else if (event.type === "plan") {
        io.stdout.write(`\n[plan ${event.reason}] ${event.plan.steps.length} steps: ${event.plan.goal}\n`);
      } else if (event.type === "plan-step") {
        io.stdout.write(`[plan] step ${event.stepId}: ${event.status}\n`);
      }
    };

    const loopOptions: LoopOptions = {
      provider,
      registry,
      permissions,
      model,
      cwd: io.cwd,
      platform: process.platform,
      signal: controller.signal,
      maxSteps: config.maxSteps,
      maxToolCallsPerStep: config.maxToolCallsPerStep,
      maxOutputChars: config.maxOutputChars,
      bash: config.tools.bash,
      retry: config.retry,
      ...(history.length === 0 ? {} : { history }),
      turn,
      log: session.log,
      systemPrompt,
      estimator,
      compaction: config.compaction,
      hooks: config.hooks,
      checkpoints: {
        directory: sessionDirectory,
        sessionId: session.id,
        workspace: io.cwd,
        platform: process.platform,
      },
      contextWindow: activeWindow,
      ...(resolvedModels.main.temperature === undefined
        ? {}
        : { temperature: resolvedModels.main.temperature }),
      ...(resolvedModels.main.maxOutputTokens === undefined
        ? {}
        : { maxOutputTokens: resolvedModels.main.maxOutputTokens }),
      reserveOutputTokens: config.reserveOutputTokens,
      summarizer: { provider: resolvedModels.compaction.provider, model: resolvedModels.compaction.model },
      subagentConcurrency: config.subagents.maxConcurrency,
      confirm,
      runSubagent: async (request, call) => {
        const runner = createSubagentRunner({
          cwd: io.cwd,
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
            directory: sessionDirectory,
            sessionId: session.id,
            workspace: io.cwd,
            platform: process.platform,
          },
          confirm,
          onEvent: emit,
          sessionDirectory,
          parentSessionId: session.id,
          harnessVersion: io.version,
        });
        const result = await runner(request, call);
        return { text: result.text, isError: result.isError };
      },
      onEvent: emit,
    };

    try {
      const result =
        config.strategy === "plan-execute"
          ? await runPlanned(input, loopOptions, {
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
                model,
                contextWindow: activeWindow,
                ...(resolvedModels.main.temperature === undefined
                  ? {}
                  : { temperature: resolvedModels.main.temperature }),
                ...(resolvedModels.main.maxOutputTokens === undefined
                  ? {}
                  : { maxOutputTokens: resolvedModels.main.maxOutputTokens }),
              },
              resume: resumePlan,
            })
          : await runAgent(input, loopOptions);
      resumePlan = false;
      history = result.messages;
      turn += 1;
      io.stdout.write("\n");
      if (result.stopReason !== "completed") {
        io.stdout.write(`stopped: ${result.stopReason}\n`);
      }
    } catch (error) {
      const failure = toHarnessError(error, "provider");
      io.stderr.write(`${failure.message}\n`);
      history = [...history, { role: "user", content: input }];
    } finally {
      active = undefined;
    }
  }

  rl.close();
  built.runtime.mcp?.close();
  return 0;
}
