import assert from "node:assert/strict";
import { test } from "node:test";
import { applyMask, maskPlaceholder, selectMaskCandidates } from "../../src/core/masking.ts";
import { TokenEstimator } from "../../src/core/tokens.ts";
import type { Message } from "../../src/core/types.ts";

const options = {
  estimator: new TokenEstimator(),
  protectedTailTokens: 0,
  eligibleTools: new Set(["read", "grep"]),
  minOutputChars: 10,
};

function conversation(output: string, name = "read", isError = false): Message[] {
  return [
    { role: "user", content: "look" },
    { role: "assistant", content: [{ type: "tool_use", id: "c1", name, input: { path: "a.ts" } }] },
    { role: "tool", toolCallId: "c1", output, isError },
    { role: "user", content: "next" },
  ];
}

test("masks large successful read-only outputs and reports savings", () => {
  const decision = selectMaskCandidates(conversation("x".repeat(400)), options);
  assert.deepEqual(decision.maskedCallIds, ["c1"]);
  assert.ok(decision.tokensAfter < decision.tokensBefore);
});

test("skips errors, small outputs and non-read-only tools", () => {
  assert.deepEqual(selectMaskCandidates(conversation("x".repeat(400), "read", true), options).maskedCallIds, []);
  assert.deepEqual(selectMaskCandidates(conversation("x".repeat(5)), options).maskedCallIds, []);
  assert.deepEqual(selectMaskCandidates(conversation("x".repeat(400), "bash"), options).maskedCallIds, []);
});

test("skips tool outputs without a matching tool_use part", () => {
  const messages: Message[] = [{ role: "tool", toolCallId: "orphan", output: "x".repeat(400), isError: false }];
  assert.deepEqual(selectMaskCandidates(messages, options).maskedCallIds, []);
});

test("never masks the protected tail", () => {
  const decision = selectMaskCandidates(conversation("x".repeat(4000)), {
    ...options,
    protectedTailTokens: 1_000_000,
  });
  assert.deepEqual(decision.maskedCallIds, []);
});

test("applyMask replaces output with a handle and is idempotent", () => {
  const messages = conversation("x".repeat(400));
  const masked = applyMask(messages, new Set(["c1"]));
  assert.notEqual(masked, messages);
  assert.equal(messages[2]?.role === "tool" ? messages[2].output.length : 0, 400);
  assert.equal(masked[2]?.role === "tool" ? masked[2].output : "", maskPlaceholder(400, "c1"));
  const again = applyMask(masked, new Set(["c1"]));
  assert.equal(again[2]?.role === "tool" ? again[2].output : "", maskPlaceholder(400, "c1"));
});

test("ignores unknown call ids", () => {
  const messages = conversation("x".repeat(400));
  const masked = applyMask(messages, new Set(["missing"]));
  assert.deepEqual(masked, messages);
});