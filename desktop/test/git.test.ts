import assert from "node:assert/strict";
import { test } from "node:test";
import { parseNumstat, parsePorcelain } from "../dist/git.js";

test("parsePorcelain reads branch, tracking and file counts", () => {
  const parsed = parsePorcelain(
    "## main...origin/main [ahead 1, behind 2]\n M src/a.ts\n?? new.txt\nR  old.ts -> new.ts\n",
  );
  assert.equal(parsed.branch, "main");
  assert.equal(parsed.detached, false);
  assert.equal(parsed.ahead, 1);
  assert.equal(parsed.behind, 2);
  assert.equal(parsed.files, 3);
  assert.equal(parsed.untracked, 1);
});

test("parsePorcelain handles an unborn branch and a plain branch", () => {
  const unborn = parsePorcelain("## No commits yet on main\n?? a.txt\n");
  assert.equal(unborn.branch, "main");
  assert.equal(unborn.files, 1);
  const plain = parsePorcelain("## dev\n");
  assert.equal(plain.branch, "dev");
  assert.equal(plain.files, 0);
});

test("parsePorcelain marks a detached head", () => {
  const parsed = parsePorcelain("## HEAD (no branch)\n M a.ts\n");
  assert.equal(parsed.detached, true);
  assert.equal(parsed.branch, "detached");
  assert.equal(parsed.files, 1);
});

test("parseNumstat sums additions and skips binary entries", () => {
  const parsed = parseNumstat("12\t3\tsrc/a.ts\n-\t-\timg.png\n5\t0\tb.ts\n");
  assert.equal(parsed.insertions, 17);
  assert.equal(parsed.deletions, 3);
});