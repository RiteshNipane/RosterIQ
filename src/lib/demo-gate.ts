import type { Entry, Issue } from "./types";

export type DemoGateCandidate = {
  employeeId: string;
  date: string;
  processId: string;
};

export async function findDemoGateError(
  entries: Entry[],
  candidates: DemoGateCandidate[],
  validate: (entries: Entry[]) => Promise<Issue[]>
) {
  const eligibleCandidates = candidates.filter((candidate) => {
    const current = entries.find((entry) => entry.employee_id === candidate.employeeId && entry.date === candidate.date);
    return current?.status === "WORK" && !current.locked;
  });
  if (eligibleCandidates.length === 0) return null;

  const baselineErrors = (await validate(entries)).filter((issue) => issue.severity === "ERROR");
  if (baselineErrors.length > 0) return null;

  for (const candidate of eligibleCandidates) {
    const current = entries.find((entry) => entry.employee_id === candidate.employeeId && entry.date === candidate.date);
    if (!current || current.status !== "WORK" || current.locked) continue;

    const nextEntries = entries.map((entry) => entry.employee_id === candidate.employeeId && entry.date === candidate.date
      ? { ...entry, status: "LEAVE" as const, source: "MANUAL" as const }
      : entry);
    const issues = await validate(nextEntries);
    const errors = issues.filter((issue) => issue.severity === "ERROR");
    const blocker = errors.find((issue) => issue.severity === "ERROR"
      && issue.date === candidate.date && issue.process_id === candidate.processId);
    const isCoverageBlocker = blocker?.code === "NO_COVERAGE" || blocker?.code === "UNDER_MIN_STAFF";
    if (isCoverageBlocker && errors.length === 1) return { candidate, entries: nextEntries, issues, blocker };
  }
  return null;
}
