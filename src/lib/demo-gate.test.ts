import assert from "node:assert/strict";
import test from "node:test";
import { findDemoGateError, type DemoGateCandidate } from "./demo-gate";
import type { Entry, Issue } from "./types";

const entries: Entry[] = [
  { employee_id: "e1", date: "2027-01-04", status: "WORK", source: "GENERATED", locked: false },
  { employee_id: "e2", date: "2027-01-05", status: "WORK", source: "GENERATED", locked: false }
];

const candidates: DemoGateCandidate[] = [
  { employeeId: "e1", date: "2027-01-04", processId: "p1" },
  { employeeId: "e2", date: "2027-01-05", processId: "p2" }
];

function gapFor(date: string, processId: string): Issue {
  return {
    code: "UNDER_MIN_STAFF", severity: "ERROR", date, process_id: processId,
    employee_id: "e2", brand_id: "b1", message: "Working count is below minimum.", why: "The minimum is not met.", suggestions: []
  };
}

test("demo publish-gate search tries later at-minimum cells until validation finds a real blocker", async () => {
  const checked: string[] = [];
  const result = await findDemoGateError(entries, candidates, async (proposed) => {
    checked.push(proposed.find((entry) => entry.status === "LEAVE")?.date ?? "none");
    return proposed.some((entry) => entry.date === "2027-01-05" && entry.status === "LEAVE")
      ? [gapFor("2027-01-05", "p2")]
      : [];
  });

  assert.deepEqual(checked, ["none", "2027-01-04", "2027-01-05"]);
  assert.equal(result?.candidate.processId, "p2");
  assert.equal(result?.blocker.code, "UNDER_MIN_STAFF");
  assert.equal(entries.every((entry) => entry.status === "WORK"), true, "search must not mutate its input roster");
});

test("demo publish-gate search skips candidates that add unrelated hard errors", async () => {
  const result = await findDemoGateError(entries, candidates, async (proposed) => {
    const candidate = proposed.find((entry) => entry.status === "LEAVE");
    if (candidate?.date === "2027-01-04") return [
      gapFor("2027-01-04", "p1"),
      { ...gapFor("2027-01-04", "p1"), code: "WEEKLY_OFF_EXCEEDED", employee_id: "e1" }
    ];
    return candidate?.date === "2027-01-05" ? [gapFor("2027-01-05", "p2")] : [];
  });

  assert.equal(result?.candidate.date, "2027-01-05");
  assert.equal(result?.issues.filter((issue) => issue.severity === "ERROR").length, 1);
});

test("demo publish-gate search does not inject into a roster that already has hard errors", async () => {
  let validationCalls = 0;
  const result = await findDemoGateError(entries, candidates, async () => {
    validationCalls += 1;
    return [gapFor("2027-01-04", "p1")];
  });

  assert.equal(result, null);
  assert.equal(validationCalls, 1);
});

test("demo publish-gate search skips locked and non-working cells", async () => {
  const input: Entry[] = [
    { employee_id: "e1", date: "2027-01-04", status: "WORK", source: "GENERATED", locked: true },
    { employee_id: "e2", date: "2027-01-05", status: "LEAVE", source: "GENERATED", locked: false }
  ];
  let validationCalls = 0;
  const result = await findDemoGateError(input, candidates, async () => {
    validationCalls += 1;
    return [];
  });

  assert.equal(result, null);
  assert.equal(validationCalls, 0);
});
