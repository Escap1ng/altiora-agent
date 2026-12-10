import assert from "node:assert/strict";
import { test } from "node:test";
import {
  modelTargetPayload,
  renamePayload,
  sessionIdPayload,
  validateMemoryContent,
  workspacePathPayload,
} from "../dist/ipc-payloads.js";

test("workspacePathPayload rejects non-strings and blanks", () => {
  assert.equal(workspacePathPayload("D:/x").ok, true);
  assert.equal(workspacePathPayload("").ok, false);
  assert.equal(workspacePathPayload("   ").ok, false);
  assert.equal(workspacePathPayload(7).ok, false);
  assert.equal(workspacePathPayload(undefined).ok, false);
});

test("sessionIdPayload rejects empty and non-string ids", () => {
  assert.equal(sessionIdPayload("s_1").ok, true);
  assert.equal(sessionIdPayload("").ok, false);
  assert.equal(sessionIdPayload(null).ok, false);
});

test("renamePayload requires id and string title", () => {
  assert.equal(renamePayload({ id: "s_1", title: "t" }).ok, true);
  assert.equal(renamePayload({ id: "s_1" }).ok, false);
  assert.equal(renamePayload({ id: "", title: "t" }).ok, false);
  assert.equal(renamePayload(null).ok, false);
});

test("validateMemoryContent rejects empty, NUL and oversize buffers", () => {
  assert.equal(validateMemoryContent(Buffer.alloc(0)).ok, false);
  assert.equal(validateMemoryContent(Buffer.from("   \n")).ok, false);
  assert.equal(validateMemoryContent(Buffer.from([65, 0, 66])).ok, false);
  assert.equal(validateMemoryContent(Buffer.alloc(256 * 1024 + 1, 65)).ok, false);
  const ok = validateMemoryContent(Buffer.from("# rules\n"));
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value, "# rules\n");
});
test("modelTargetPayload trims and rejects blanks", () => {
  assert.deepEqual(modelTargetPayload("  small  "), { ok: true, value: "small" });
  assert.equal(modelTargetPayload("").ok, false);
  assert.equal(modelTargetPayload("   ").ok, false);
  assert.equal(modelTargetPayload(7).ok, false);
  assert.equal(modelTargetPayload("x".repeat(201)).ok, false);
});
