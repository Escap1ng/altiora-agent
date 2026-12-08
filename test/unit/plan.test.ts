import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { runPlanned } from "../../src/core/orchestrator.ts";
import { parsePlan, parseStepReport } from "../../src/core/plan.ts";
import type { Provider, ProviderEvent } from "../../src/core/types.ts";
import { createPermissionEngine } from "../../src/permissions/engine.ts";
import { openSession } from "../../src/session/log.ts";
import { createRegistry } from "../../src/tools/registry.ts";

const cleanups: string[] = [];

after(() => {
  for (const directory of cleanups) rmSync(directory, { recursive: true, force: true });
});

function workspace(): string {
  const directory = mkdtempSync(join(tmpdir(), "altiora-plan-"));
  cleanups.push(directory);
  return directory;
}

interface Scripted {
  provider: Provider;
  models: string[];
  calls: number;
}

function scripted(replies: string[]): Scripted {
  const state: Scripted = {
    models: [],
    calls: 0,
    provider: {
      id: "fake",
      async *stream(request: { model: string }): AsyncGenerator<ProviderEvent> {
        state.calls += 1;
        state.models.push(request.model);
        const reply = replies[Math.min(state.calls - 1, replies.length - 1)] ?? "";
        yield { type: "text-delta", text: reply };
        yield { type: "finish", reason: "stop" };
      },
    },
  };
  return state;
}

const PLAN_JSON = JSON.stringify({
  goal: "ship it",
  constraints: ["stay in cwd"],
  steps: [
    { id: "1", title: "first", instructions: "do first" },
    { id: "2", title: "second", instructions: "do second" },
  ],
});

function report(status: "done" | "deviated" | "blocked"): string {
  return `work done\n\`\`\`json\n${JSON.stringify({ status, evidence: "checked", notes: "" })}\n\`\`\``;
}

function loopOptions(cwd: string, provider: Provider, log?: ReturnType<typeof openSession>) {
  return {
    provider,
    registry: createRegistry([]),
    permissions: createPermissionEngine({ mode: "unattended" as const, rules: [], cwd, platform: process.platform }),
    model: "main",
    cwd,
    platform: process.platform,
    signal: new AbortController().signal,
    maxSteps: 5,
    maxToolCallsPerStep: 2,
    maxOutputChars: 4000,
    bash: { shell: "auto" as const, timeoutMs: 1000 },
    retry: { maxAttempts: 1, baseDelayMs: 1 },
    ...(log === undefined ? {} : { log }),
  };
}

const planner = { maxPlanSteps: 4, maxRevisions: 1, stepMaxSteps: 3, verifyByCommand: false };

test("parses a plan from fenced json", () => {
  const plan = parsePlan(`Here you go:\n\`\`\`json\n${PLAN_JSON}\n\`\`\``);
  assert.ok(plan !== null);
  assert.equal(plan.goal, "ship it");
  assert.deepEqual(plan.steps.map((step) => step.id), ["1", "2"]);
  assert.equal(plan.steps[0]?.status, "pending");
  assert.equal(plan.revision, 0);
});

test("rejects malformed plans", () => {
  assert.equal(parsePlan("no json here"), null);
  assert.equal(parsePlan("{}"), null);
  assert.equal(parsePlan(JSON.stringify({ goal: "g", steps: [] })), null);
  assert.equal(parsePlan(JSON.stringify({ goal: "g", steps: [{ title: "", instructions: "x" }] })), null);
  assert.equal(parsePlan(JSON.stringify({ goal: "", steps: [{ title: "t", instructions: "x" }] })), null);
});

test("parses step reports and rejects unknown statuses", () => {
  assert.deepEqual(parseStepReport(report("done")), { status: "done", evidence: "checked", notes: "" });
  assert.equal(parseStepReport(report("deviated"))?.status, "deviated");
  assert.equal(parseStepReport('{"status":"maybe"}'), null);
  assert.equal(parseStepReport("plain text"), null);
});

test("runs a plan on the executor model and completes", async () => {
  const cwd = workspace();
  const plannerSide = scripted([PLAN_JSON]);
  const executorSide = scripted([report("done"), report("done")]);
  const events: string[] = [];

  const result = await runPlanned("ship it", {
    ...loopOptions(cwd, executorSide.provider),
    onEvent: (event) => events.push(event.type),
  }, {
    planner,
    plannerModel: { provider: plannerSide.provider, model: "big", contextWindow: 1000 },
    executorModel: { provider: executorSide.provider, model: "small", contextWindow: 1000 },
  });

  assert.equal(result.stopReason, "completed");
  assert.deepEqual(plannerSide.models, ["big"]);
  assert.deepEqual(executorSide.models, ["small", "small"]);
  assert.equal(executorSide.calls, 2);
  assert.ok(events.includes("plan"));
  assert.ok(events.includes("plan-step"));
});

test("revises the plan after a failed step", async () => {
  const cwd = workspace();
  const plannerSide = scripted([PLAN_JSON, PLAN_JSON]);
  const executorSide = scripted([report("deviated"), report("done"), report("done")]);

  const result = await runPlanned("ship it", loopOptions(cwd, executorSide.provider), {
    planner,
    plannerModel: { provider: plannerSide.provider, model: "big", contextWindow: 1000 },
    executorModel: { provider: executorSide.provider, model: "small", contextWindow: 1000 },
  });

  assert.equal(result.stopReason, "completed");
  assert.equal(plannerSide.calls, 2);
  assert.equal(executorSide.calls, 3);
});

test("stops after the revision budget is exhausted", async () => {
  const cwd = workspace();
  const plannerSide = scripted([PLAN_JSON, PLAN_JSON]);
  const executorSide = scripted([report("blocked")]);

  const result = await runPlanned("ship it", loopOptions(cwd, executorSide.provider), {
    planner: { ...planner, maxRevisions: 0 },
    plannerModel: { provider: plannerSide.provider, model: "big", contextWindow: 1000 },
    executorModel: { provider: executorSide.provider, model: "small", contextWindow: 1000 },
  });

  assert.equal(result.stopReason, "failed");
  assert.equal(plannerSide.calls, 1);
  assert.equal(executorSide.calls, 1);
});

test("falls back to direct mode when the planner output is unusable", async () => {
  const cwd = workspace();
  mkdirSync(join(cwd, ".sessions"), { recursive: true });
  const log = openSession(join(cwd, ".sessions"), "s_plan");
  const plannerSide = scripted(["I refuse to answer"]);
  const mainSide = scripted(["direct answer"]);

  const result = await runPlanned("ship it", loopOptions(cwd, mainSide.provider, log), {
    planner,
    plannerModel: { provider: plannerSide.provider, model: "big", contextWindow: 1000 },
    executorModel: { provider: scripted([report("done")]).provider, model: "small", contextWindow: 1000 },
  });

  assert.equal(result.text, "direct answer");
  assert.equal(mainSide.calls, 1);
  const notice = log.records().find((record) => record.t === "notice");
  assert.ok(notice !== undefined && notice.t === "notice" && /falling back to direct/.test(notice.text));
});

test("resumes a stored plan and skips completed steps", async () => {
  const cwd = workspace();
  mkdirSync(join(cwd, ".sessions"), { recursive: true });
  const log = openSession(join(cwd, ".sessions"), "s_plan");
  log.append({
    t: "plan",
    reason: "initial",
    plan: {
      goal: "ship it",
      constraints: [],
      revision: 0,
      steps: [
        { id: "1", title: "first", instructions: "do first", status: "done" },
        { id: "2", title: "second", instructions: "do second", status: "pending" },
      ],
    },
  });
  const plannerSide = scripted([PLAN_JSON]);
  const executorSide = scripted([report("done")]);

  const result = await runPlanned("ship it", loopOptions(cwd, executorSide.provider, log), {
    planner,
    plannerModel: { provider: plannerSide.provider, model: "big", contextWindow: 1000 },
    executorModel: { provider: executorSide.provider, model: "small", contextWindow: 1000 },
    resume: true,
  });

  assert.equal(result.stopReason, "completed");
  assert.equal(plannerSide.calls, 0);
  assert.equal(executorSide.calls, 1);
});