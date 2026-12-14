import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyPlanStep,
  baseUrlOverride,
  formatDurationLabel,
  localizeReason,
  parseAllowList,
  selectSetupProvider,
  shortId,
  summarizeInput,
} from "../renderer/logic.js";

const t = (key: string, vars?: Record<string, string | number>): string => {
  let value = key;
  if (vars !== undefined && Object.keys(vars).length > 0) {
    value += `(${Object.entries(vars)
      .map(([name, entry]) => `${name}=${String(entry)}`)
      .join(",")})`;
  }
  return value;
};

test("summarizeInput picks the first recognizable field", () => {
  assert.equal(summarizeInput({ command: "ls", path: "a.txt" }), "a.txt");
  assert.equal(summarizeInput({ command: "ls" }), "ls");
  assert.equal(summarizeInput({ pattern: "TODO" }), "TODO");
  assert.equal(summarizeInput({ path: "" }), "");
  assert.equal(summarizeInput(null), "");
  assert.equal(summarizeInput("text"), "");
});

test("formatDurationLabel formats seconds and minutes", () => {
  assert.equal(formatDurationLabel(900, (key, vars) => t(key, vars)), "dur.s(s=1)");
  assert.equal(formatDurationLabel(65000, (key, vars) => t(key, vars)), "dur.ms(m=1,s=5)");
  assert.equal(formatDurationLabel(-100, (key, vars) => t(key, vars)), "dur.s(s=0)");
});

test("localizeReason rewrites known reasons and keeps suffixes", () => {
  assert.equal(localizeReason("no matching rule", t), "reason.noRule");
  assert.equal(localizeReason("read-only tool", t), "reason.readOnly");
  assert.equal(localizeReason("plan mode blocks writes", t), "reason.planBlocks");
  assert.equal(localizeReason("plan mode", t), "reason.mode(mode=plan)");
  assert.equal(
    localizeReason("no matching rule; auto mode asks for risky operations", t),
    "reason.noRule; reason.auto",
  );
  assert.equal(
    localizeReason("ask by rule cmd:npm test; unattended mode turns ask into deny", t),
    "reason.byRule(effect=effect.ask,rule=cmd:npm test); reason.unattended",
  );
  assert.equal(localizeReason("custom reason", t), "custom reason");
  assert.equal(localizeReason("", t), "");
});

test("shortId truncates long ids only", () => {
  assert.equal(shortId("s_123"), "s_123");
  assert.equal(shortId("abcdefghijklmn"), "abcdefghijkl");
});

test("parseAllowList trims and drops empty entries", () => {
  assert.deepEqual(parseAllowList("read, write ,, "), ["read", "write"]);
  assert.deepEqual(parseAllowList(""), []);
});

test("applyPlanStep updates only the matching step immutably", () => {
  const plan = {
    goal: "g",
    constraints: [],
    steps: [
      { id: "1", title: "a", instructions: "i", status: "pending" },
      { id: "2", title: "b", instructions: "j", status: "pending" },
    ],
  };
  const next = applyPlanStep(plan, "2", "done");
  assert.equal(next === null, false);
  assert.ok(next !== null);
  assert.equal(next.steps[0]?.status, "pending");
  assert.equal(next.steps[1]?.status, "done");
  assert.equal(plan.steps[1]?.status, "pending");
  assert.equal(applyPlanStep(null, "1", "done"), null);
  assert.equal(applyPlanStep(plan, "missing", "done")?.steps.length, 2);
});

test("setup helpers select the provider and baseUrl override", () => {
  const presets = [{ id: "openai" }, { id: "deepseek" }];
  assert.equal(selectSetupProvider(presets, "deepseek"), "deepseek");
  assert.equal(selectSetupProvider(presets, "unknown"), "openai");
  assert.equal(selectSetupProvider([], "openai"), "");
  assert.equal(baseUrlOverride("", "https://api.deepseek.com"), "");
  assert.equal(baseUrlOverride("https://api.deepseek.com/", "https://api.deepseek.com"), "");
  assert.equal(baseUrlOverride("https://proxy.example/v1", "https://api.deepseek.com"), "https://proxy.example/v1");
});
