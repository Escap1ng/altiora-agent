import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { deleteSession, listSessions, renameSession, sessionTitle } from "../../src/session/store.ts";

test("sessionTitle uses the first non-empty turn input line", () => {
  assert.equal(sessionTitle([]), "");
  assert.equal(sessionTitle([{ t: "session/start" }]), "");
  assert.equal(sessionTitle([{ t: "turn/start", input: "  \n fix the login bug \n second line" }]), "fix the login bug");
  assert.equal(sessionTitle([{ t: "turn/start", input: "" }, { t: "turn/start", input: "second" }]), "second");
});

test("sessionTitle truncates long inputs", () => {
  const long = "a".repeat(80);
  const title = sessionTitle([{ t: "turn/start", input: long }]);
  assert.equal(title.length, 60);
  assert.ok(title.endsWith("..."));
});

test("listSessions exposes the derived title", () => {
  const directory = mkdtempSync(join(tmpdir(), "altiora-store-"));
  try {
    const lines = [
      { v: 1, ts: 1, t: "session/start", id: "s_one", cwd: directory, model: "m", provider: "p", harnessVersion: "0" },
      { v: 1, ts: 2, t: "turn/start", turn: 1, input: "summarize the repo" },
    ];
    writeFileSync(join(directory, "s_one.jsonl"), lines.map((line) => JSON.stringify(line)).join("\n") + "\n", "utf8");
    const sessions = listSessions(directory);
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0]?.title, "summarize the repo");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function seedSession(directory: string, id: string): void {
  const lines = [
    { v: 1, ts: 1, t: "session/start", id, cwd: directory, model: "m", provider: "p", harnessVersion: "0" },
    { v: 1, ts: 2, t: "turn/start", turn: 1, input: "original title" },
  ];
  writeFileSync(join(directory, `${id}.jsonl`), lines.map((line) => JSON.stringify(line)).join("\n") + "\n", "utf8");
}

test("renameSession overrides the derived title and the last rename wins", () => {
  const directory = mkdtempSync(join(tmpdir(), "altiora-store-"));
  try {
    seedSession(directory, "s_one");
    renameSession(directory, "s_one", "  first rename  ");
    renameSession(directory, "s_one", "second rename");
    assert.equal(listSessions(directory)[0]?.title, "second rename");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("renameSession rejects empty and overlong titles", () => {
  const directory = mkdtempSync(join(tmpdir(), "altiora-store-"));
  try {
    seedSession(directory, "s_one");
    assert.throws(() => renameSession(directory, "s_one", "   "), /non-empty/);
    assert.throws(() => renameSession(directory, "s_one", "x".repeat(61)), /60 characters/);
    assert.equal(listSessions(directory)[0]?.title, "original title");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("deleteSession removes the log, checkpoints and sidecar logs", () => {
  const directory = mkdtempSync(join(tmpdir(), "altiora-store-"));
  try {
    seedSession(directory, "s_one");
    seedSession(directory, "s_one.agent-call_1");
    seedSession(directory, "s_two");
    const checkpointDir = join(directory, "s_one.checkpoints", "1");
    mkdirSync(checkpointDir, { recursive: true });
    writeFileSync(join(checkpointDir, "manifest.json"), "{}", "utf8");
    deleteSession(directory, "s_one");
    assert.equal(existsSync(join(directory, "s_one.jsonl")), false);
    assert.equal(existsSync(join(directory, "s_one.agent-call_1.jsonl")), false);
    assert.equal(existsSync(join(directory, "s_one.checkpoints")), false);
    assert.equal(listSessions(directory).length, 1);
    assert.equal(listSessions(directory)[0]?.id, "s_two");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("deleteSession rejects ids that escape the directory", () => {
  const directory = mkdtempSync(join(tmpdir(), "altiora-store-"));
  try {
    assert.throws(() => deleteSession(directory, "../escape"), /invalid session id/);
    assert.throws(() => deleteSession(directory, "a/b"), /invalid session id/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});