import assert from "node:assert/strict";
import { test } from "node:test";
import { isWorkMode, withWorkMode, WORK_MODES } from "../../src/core/modes.ts";

test("isWorkMode accepts only the three product modes", () => {
  for (const mode of WORK_MODES) assert.equal(isWorkMode(mode), true);
  assert.equal(isWorkMode("plan"), false);
  assert.equal(isWorkMode(""), false);
  assert.equal(isWorkMode(undefined), false);
  assert.equal(isWorkMode(3), false);
});

test("main and modeling leave the base prompt untouched", () => {
  assert.equal(withWorkMode("base prompt", "main"), "base prompt");
  assert.equal(withWorkMode("base prompt", "modeling"), "base prompt");
});

test("research appends a working mode section", () => {
  const research = withWorkMode("base", "research");
  assert.ok(research.startsWith("base\n\n# Working mode\n\n"));
  assert.ok(research.includes("primary sources"));
});