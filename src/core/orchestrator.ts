import type { PlannerConfig } from "../config/schema.ts";
import type { RetryPolicy } from "../providers/retry.ts";
import { streamWithRetry } from "../providers/retry.ts";
import { deriveMessages } from "../session/derive.ts";
import { runAgent, type LoopOptions, type RunResult, type RunEvent, type StopReason } from "./loop.ts";
import { parsePlan, parseStepReport, type Plan, type PlanStep } from "./plan.ts";
import type { Message, Provider, Usage } from "./types.ts";

export interface ModelHandle {
  provider: Provider;
  model: string;
  contextWindow: number;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface PlannerOptions {
  planner: PlannerConfig;
  plannerModel: ModelHandle;
  executorModel: ModelHandle;
  resume?: boolean;
}

const PLAN_SHAPE = [
  'Return strict JSON only: {"goal": string, "constraints": string[], "steps": [{"id": string, "title": string, "instructions": string, "verify"?: string}]}.',
  "Each step must be executable by an agent with file, shell, search and patch tools.",
].join("\n");

async function ask(
  handle: ModelHandle,
  prompt: string,
  signal: AbortSignal,
  policy: RetryPolicy,
): Promise<string> {
  let text = "";
  for await (const event of streamWithRetry(
    handle.provider,
    {
      model: handle.model,
      messages: [{ role: "user", content: prompt }],
      ...(handle.temperature === undefined ? {} : { temperature: handle.temperature }),
      ...(handle.maxOutputTokens === undefined ? {} : { maxOutputTokens: handle.maxOutputTokens }),
    },
    { signal, policy },
  )) {
    if (event.type === "text-delta") text += event.text;
  }
  return text.trim();
}

function planPrompt(input: string, systemPrompt: string | undefined, maxSteps: number): string {
  return [
    "You plan work for a coding agent.",
    `Create at most ${maxSteps} steps.`,
    PLAN_SHAPE,
    ...(systemPrompt === undefined ? [] : ["Workspace instructions:", systemPrompt]),
    `User request:\n${input}`,
  ].join("\n\n");
}

function revisionPrompt(input: string, plan: Plan, reports: string[], failure: string): string {
  return [
    "The plan below failed and needs revision.",
    `User request:\n${input}`,
    `Current plan:\n${JSON.stringify(plan)}`,
    ...(reports.length === 0 ? [] : ["Completed work:", ...reports]),
    `Failure: ${failure}`,
    "Return a revised plan as strict JSON only. Keep completed steps done.",
  ].join("\n\n");
}

function planState(plan: Plan): string {
  const lines = plan.steps.map(
    (step) => `- [${step.status}] ${step.id}. ${step.title}: ${step.instructions}`,
  );
  return [
    `Goal: ${plan.goal}`,
    ...(plan.constraints.length === 0 ? [] : [`Constraints: ${plan.constraints.join("; ")}`]),
    "Plan:",
    ...lines,
  ].join("\n");
}

function stepPrompt(step: PlanStep, verifyByCommand: boolean): string {
  return [
    `Execute plan step ${step.id}: ${step.title}`,
    step.instructions,
    ...(verifyByCommand && step.verify !== undefined ? [`Verify by running: ${step.verify}`] : []),
    'End with a JSON block: {"status":"done|deviated|blocked","evidence":"...","notes":"..."}.',
  ].join("\n");
}

function reportMessages(reports: string[]): Message[] {
  return reports.map((report) => ({ role: "system", content: `Completed step report:\n${report}` }));
}

function sameSteps(left: Plan, right: Plan): boolean {
  return left.steps.map((step) => step.id).join("|") === right.steps.map((step) => step.id).join("|");
}

function lastPlanFrom(loop: LoopOptions): Plan | undefined {
  const records = loop.log?.records() ?? [];
  for (let index = records.length - 1; index >= 0; index--) {
    const record = records[index]!;
    if (record.t === "plan") return record.plan;
  }
  return undefined;
}

export async function runPlanned(input: string, loop: LoopOptions, options: PlannerOptions): Promise<RunResult> {
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };
  const reports: string[] = [];
  let text = "";
  let lastMessages: Message[] = loop.history ?? [];
  let stopReason: StopReason | undefined;
  const emit = (event: RunEvent): void => loop.onEvent?.(event);

  const restored = options.resume === true ? lastPlanFrom(loop) : undefined;
  let plan: Plan;
  if (restored !== undefined && restored.steps.some((step) => step.status !== "done")) {
    plan = restored;
    emit({ type: "plan", plan, reason: "resume" });
  } else {
    const raw = await ask(
      options.plannerModel,
      planPrompt(input, loop.systemPrompt, options.planner.maxPlanSteps),
      loop.signal,
      loop.retry,
    );
    const parsed = parsePlan(raw);
    if (parsed === null) {
      loop.log?.append({
        t: "notice",
        level: "warn",
        text: "planner output was not a valid plan; falling back to direct mode",
      });
      return runAgent(input, loop);
    }
    plan = parsed;
    loop.log?.append({ t: "plan", plan, reason: "initial" });
    emit({ type: "plan", plan, reason: "initial" });
  }

  const executorLoop = (): LoopOptions => ({
    ...loop,
    provider: options.executorModel.provider,
    model: options.executorModel.model,
    contextWindow: options.executorModel.contextWindow,
    ...(options.executorModel.temperature === undefined
      ? {}
      : { temperature: options.executorModel.temperature }),
    ...(options.executorModel.maxOutputTokens === undefined
      ? {}
      : { maxOutputTokens: options.executorModel.maxOutputTokens }),
    maxSteps: options.planner.stepMaxSteps,
  });

  const executePlan = async (current: Plan): Promise<{ ok: boolean; failure: string }> => {
    let failure: string | undefined;
    for (const step of current.steps) {
      if (step.status === "done") continue;
      step.status = "in_progress";
      loop.log?.append({ t: "plan", plan: current, reason: "step-status" });
      emit({ type: "plan-step", stepId: step.id, status: "in_progress" });

      const history: Message[] = [
        ...(loop.history ?? []),
        { role: "system", content: planState(current) },
        ...reportMessages(reports),
      ];
      const result = await runAgent(stepPrompt(step, options.planner.verifyByCommand), {
        ...executorLoop(),
        history,
      });
      usage.inputTokens += result.usage.inputTokens;
      usage.outputTokens += result.usage.outputTokens;
      text += result.text;
      lastMessages = result.messages;

      const report = parseStepReport(result.text);
      if (result.stopReason === "completed" && report?.status === "done") {
        step.status = "done";
        reports.push(`${step.title}: ${report.evidence} ${report.notes}`.trim());
        loop.log?.append({ t: "plan", plan: current, reason: "step-status" });
        emit({ type: "plan-step", stepId: step.id, status: "done" });
        continue;
      }

      step.status = report?.status === "blocked" ? "blocked" : "failed";
      loop.log?.append({ t: "plan", plan: current, reason: "step-status" });
      emit({ type: "plan-step", stepId: step.id, status: step.status });
      failure =
        result.stopReason !== "completed"
          ? `step ${step.id} stopped: ${result.stopReason}`
          : `step ${step.id} reported ${report?.status ?? "no valid report"}`;
      return { ok: false, failure: failure ?? "step failed" };
    }
    return { ok: true, failure: "" };
  };

  let revisions = 0;
  for (;;) {
    const outcome = await executePlan(plan);
    if (outcome.ok) {
      stopReason = "completed";
      break;
    }
    if (revisions >= options.planner.maxRevisions || loop.signal.aborted) {
      stopReason = loop.signal.aborted ? "aborted" : "failed";
      break;
    }
    revisions += 1;
    const raw = await ask(
      options.plannerModel,
      revisionPrompt(input, plan, reports, outcome.failure),
      loop.signal,
      loop.retry,
    );
    const revised = parsePlan(raw);
    if (revised === null) {
      stopReason = "failed";
      break;
    }
    revised.revision = plan.revision + 1;
    if (sameSteps(plan, revised)) {
      const previous = new Map(plan.steps.map((step) => [step.id, step.status]));
      for (const step of revised.steps) step.status = previous.get(step.id) ?? step.status;
    }
    plan = revised;
    loop.log?.append({ t: "plan", plan, reason: "revision" });
    emit({ type: "plan", plan, reason: "revision" });
  }

  const messages =
    loop.log === undefined ? lastMessages : deriveMessages(loop.log.records()).messages;
  return { text, messages, usage, stopReason: stopReason ?? "failed" };
}