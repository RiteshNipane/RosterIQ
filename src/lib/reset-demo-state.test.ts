import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { cleanSeedHash, createCleanPublishedBaseline } from "./reset-demo-state";
import type { DemoPayload } from "./types";

test("reset produces the exact deterministic published January seed", () => {
  const raw = execFileSync("python", ["-m", "engine.cli"], { cwd: process.cwd(), encoding: "utf8" });
  const payload = JSON.parse(raw) as DemoPayload;
  const first = createCleanPublishedBaseline(payload);
  const second = createCleanPublishedBaseline(payload);
  assert.equal(first.month, "2027-01");
  assert.equal(first.status, "PUBLISHED");
  assert.equal(first.version, 1);
  assert.equal(first.metrics.coverage_pct, 100);
  assert.equal(first.metrics.error_count, 0);
  assert.equal(first.decisions.every((decision) => decision.status === "APPROVED"), true);
  assert.equal(cleanSeedHash(first), cleanSeedHash(second));
});
