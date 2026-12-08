import assert from "node:assert/strict";
import { test } from "node:test";
import { createLimiter } from "../../src/util/pool.ts";

test("limits concurrent tasks", async () => {
  const limiter = createLimiter(2);
  let active = 0;
  let peak = 0;
  const task = async (id: number): Promise<number> => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active -= 1;
    return id;
  };

  const results = await Promise.all([0, 1, 2, 3].map((id) => limiter(() => task(id))));
  assert.deepEqual(results, [0, 1, 2, 3]);
  assert.equal(peak, 2);
});

test("a failing task releases its slot", async () => {
  const limiter = createLimiter(1);
  await assert.rejects(
    limiter(async () => {
      throw new Error("boom");
    }),
    /boom/,
  );
  assert.equal(await limiter(async () => 7), 7);
});