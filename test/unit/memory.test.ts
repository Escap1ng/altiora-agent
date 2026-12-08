import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { loadMemory } from "../../src/config/memory.ts";

const cleanups: string[] = [];

after(() => {
  for (const directory of cleanups) rmSync(directory, { recursive: true, force: true });
});

function repo(): string {
  const root = mkdtempSync(join(tmpdir(), "altiora-memory-"));
  cleanups.push(root);
  mkdirSync(join(root, ".git"), { recursive: true });
  return root;
}

test("loads AGENTS.md from the repo root down to the working directory", () => {
  const root = repo();
  const nested = join(root, "packages", "core");
  mkdirSync(nested, { recursive: true });
  writeFileSync(join(root, "AGENTS.md"), "root rules\n", "utf8");
  writeFileSync(join(nested, "AGENTS.md"), "nested rules\n", "utf8");

  const result = loadMemory({ cwd: nested });

  assert.deepEqual(result.files.map((f) => f.path), [join(root, "AGENTS.md"), join(nested, "AGENTS.md")]);
  const rootIndex = result.text.indexOf("root rules");
  const nestedIndex = result.text.indexOf("nested rules");
  assert.ok(rootIndex >= 0 && nestedIndex > rootIndex, result.text);
  assert.match(result.text, /## packages\/core\/AGENTS\.md/);
});

test("expands @imports and refuses paths outside the repo", () => {
  const root = repo();
  writeFileSync(join(root, "AGENTS.md"), "@shared.md\n@../outside.md\n", "utf8");
  writeFileSync(join(root, "shared.md"), "shared content\n", "utf8");

  const result = loadMemory({ cwd: root });

  assert.match(result.text, /shared content/);
  assert.match(result.text, /skipped import outside the repository: \.\.\/outside\.md/);
});

test("includes the global memory file first", () => {
  const root = repo();
  const global = join(root, "global.md");
  writeFileSync(join(root, "AGENTS.md"), "local\n", "utf8");
  writeFileSync(global, "global rules\n", "utf8");

  const result = loadMemory({ cwd: root, globalFile: global });

  assert.ok(result.text.startsWith("## global"));
  assert.ok(result.text.indexOf("global rules") < result.text.indexOf("local"));
});

test("truncates beyond the character budget", () => {
  const root = repo();
  writeFileSync(join(root, "AGENTS.md"), "x".repeat(500), "utf8");

  const result = loadMemory({ cwd: root, maxChars: 100 });

  assert.equal(result.truncated, true);
  assert.match(result.text, /\[memory truncated: AGENTS\.md 514->13 chars\]/);
  assert.equal(result.files[0]?.truncated, true);
  assert.ok(result.chars <= 100, String(result.chars));
});

test("truncates the largest section first and cuts at line boundaries", () => {
  const root = repo();
  const nested = join(root, "sub");
  mkdirSync(nested, { recursive: true });
  const bigLines = Array.from({ length: 40 }, (_, i) => `big line ${i} ${"y".repeat(20)}`).join("\n");
  const smallLines = Array.from({ length: 5 }, (_, i) => `small line ${i}`).join("\n");
  writeFileSync(join(root, "AGENTS.md"), bigLines, "utf8");
  writeFileSync(join(nested, "AGENTS.md"), smallLines, "utf8");

  const result = loadMemory({ cwd: nested, maxChars: 400 });

  assert.equal(result.truncated, true);
  const rootReport = result.files.find((f) => f.path === join(root, "AGENTS.md"));
  const nestedReport = result.files.find((f) => f.path === join(nested, "AGENTS.md"));
  assert.equal(rootReport?.truncated, true);
  assert.equal(nestedReport?.truncated, false);
  assert.ok(result.text.includes("small line 4"));
  const truncatedSection = result.text.split("## sub/AGENTS.md")[0]!;
  for (const line of truncatedSection.split("\n")) {
    assert.ok(!line.startsWith("big line") || line.length === `big line 0 ${"y".repeat(20)}`.length, line);
  }
  assert.ok(result.chars <= 400, String(result.chars));
});

test("import cycles are skipped instead of recursing", () => {
  const root = repo();
  writeFileSync(join(root, "AGENTS.md"), "@a.md\n", "utf8");
  writeFileSync(join(root, "a.md"), "a content\n@b.md\n", "utf8");
  writeFileSync(join(root, "b.md"), "b content\n@a.md\n", "utf8");

  const result = loadMemory({ cwd: root });

  assert.match(result.text, /a content/);
  assert.match(result.text, /b content/);
  assert.match(result.text, /skipped import cycle: a\.md/);
});

test("the same path collected twice is deduplicated", () => {
  const root = repo();
  const agents = join(root, "AGENTS.md");
  writeFileSync(agents, "once\n", "utf8");

  const result = loadMemory({ cwd: root, globalFile: agents });

  assert.equal(result.files.length, 1);
  assert.equal(result.text.match(/once/g)?.length, 1);
});

test("empty memory files are skipped and reports carry per-file chars", () => {
  const root = repo();
  writeFileSync(join(root, "AGENTS.md"), "   \n", "utf8");
  const nested = join(root, "sub");
  mkdirSync(nested, { recursive: true });
  writeFileSync(join(nested, "AGENTS.md"), "real\n", "utf8");

  const result = loadMemory({ cwd: nested });

  assert.deepEqual(result.files.map((f) => f.path), [join(nested, "AGENTS.md")]);
  assert.equal(result.files[0]?.chars, result.text.length);
  assert.equal(result.chars, result.text.length);
  assert.equal(result.truncated, false);
});

test("returns an empty string when no memory files exist", () => {
  const root = repo();
  const result = loadMemory({ cwd: root });
  assert.equal(result.text, "");
  assert.deepEqual(result.files, []);
});
