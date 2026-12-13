import { createHash } from "node:crypto";
import type { DemoPayload, WorkspaceSnapshot } from "./types";
import { DEMO_RANGE } from "./demo-range";

export function createCleanPublishedBaseline(payload: DemoPayload): WorkspaceSnapshot {
  if (payload.month !== DEMO_RANGE.default || payload.generated.metrics.error_count !== 0 || payload.generated.metrics.coverage_pct !== 100) {
    throw new Error("The January demo seed must have 100% coverage and zero hard errors before reset.");
  }
  return {
    month: payload.month,
    brands: payload.brands,
    pods: payload.pods,
    config: payload.config,
    demo_gap: payload.demo_gap,
    entries: payload.generated.entries,
    issues: payload.generated.issues,
    metrics: payload.generated.metrics,
    trace: payload.generated.trace,
    version: 1,
    status: "PUBLISHED",
    versions: [],
    changelog: [],
    notices: [],
    decisions: payload.pods.map((pod) => ({ pod_id: pod.id, status: "APPROVED", comment: "" }))
  };
}

export function cleanSeedHash(state: WorkspaceSnapshot): string {
  return createHash("sha256").update(JSON.stringify(state)).digest("hex");
}
