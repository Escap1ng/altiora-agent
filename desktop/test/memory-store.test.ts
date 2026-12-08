import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { exportMemory, importMemory } from "../dist/memory-store.js";

test("export then import round-trips with a backup of the previous content", () => {
  const dir = mkdtempSync(join(tmpdir(), "altiora-memory-io-"));
  try {
    const global = join(dir, "config", "AGENTS.md");
    const backupDir = join(dir, "config", "backups");
    const exported = join(dir, "exported.md");
    mkdirSync(join(dir, "config"), { recursive: true });
    writeFileSync(join(dir, "config", "AGENTS.md"), "original rules\n", "utf8");

    const out = exportMemory(global, exported);
    assert.equal(out.ok, true);
    assert.equal(readFileSync(exported, "utf8"), "original rules\n");

    writeFileSync(exported, "changed rules\n", "utf8");
    const incoming = importMemory(exported, global, backupDir);
    assert.equal(incoming.ok, true);
    if (incoming.ok) {
      assert.equal(readFileSync(global, "utf8"), "changed rules\n");
      assert.ok(incoming.backupPath !== undefined);
      assert.equal(readFileSync(incoming.backupPath!, "utf8"), "original rules\n");
    }

    const back = importMemory(incoming.ok ? incoming.backupPath! : exported, global, backupDir);
    assert.equal(back.ok, true);
    assert.equal(readFileSync(global, "utf8"), "original rules\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("import of an invalid file neither writes nor backs up", () => {
  const dir = mkdtempSync(join(tmpdir(), "altiora-memory-io-"));
  try {
    const global = join(dir, "AGENTS.md");
    const backupDir = join(dir, "backups");
    const bad = join(dir, "bad.md");
    writeFileSync(global, "keep me\n", "utf8");
    writeFileSync(bad, Buffer.from([65, 0, 66]));

    const outcome = importMemory(bad, global, backupDir);
    assert.equal(outcome.ok, false);
    assert.equal(readFileSync(global, "utf8"), "keep me\n");
    assert.equal(existsSync(backupDir), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("export without a global file reports no global memory yet", () => {
  const dir = mkdtempSync(join(tmpdir(), "altiora-memory-io-"));
  try {
    const outcome = exportMemory(join(dir, "missing.md"), join(dir, "out.md"));
    assert.equal(outcome.ok, false);
    if (!outcome.ok) assert.equal(outcome.message, "no global memory yet");
    assert.equal(existsSync(join(dir, "out.md")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("first import creates the global file without a backup", () => {
  const dir = mkdtempSync(join(tmpdir(), "altiora-memory-io-"));
  try {
    const global = join(dir, "config", "AGENTS.md");
    const source = join(dir, "in.md");
    writeFileSync(source, "first rules\n", "utf8");
    const outcome = importMemory(source, global, join(dir, "config", "backups"));
    assert.equal(outcome.ok, true);
    if (outcome.ok) assert.equal(outcome.backupPath, undefined);
    assert.equal(readFileSync(global, "utf8"), "first rules\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});