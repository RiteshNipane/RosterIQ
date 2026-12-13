# Reviewer safety hardening diagnosis

Reviewed the workspace persistence routes, roster context, Auth.js callbacks, Prisma schema, version/audit screen, seed, and Python demo data before implementation.

## Findings confirmed in code

| Review finding | Code path and diagnosis |
|---|---|
| Month selection changes shared state | `setMonth()` in `src/lib/roster-context.tsx` changes `config.month`, generates a new roster, archives the previous month, increments the roster version, adds a month-change audit item, and the persistence effect sends the entire snapshot to `PUT /api/workspace-state`. The route always reads/writes `workspaceId: "default"`, so this is shared across users. |
| Writes increment a shared revision | The workspace `PUT` increments `RosterWorkspaceState.revision` on every save. `POST/PATCH /api/leaves`, pod review, and notification read-state updates also increment it. Because month changes enter the normal snapshot save path, they also cause revision increments. The initial Prisma seed creates revision 1 and its existing-workspace upsert increments the revision. |
| Google role resolution omits reviewers | `auth.ts` allows Google accounts using `AUTH_ALLOWED_EMAILS`. The JWT callback promotes only an existing Ops Manager credential or `AUTH_OPS_MANAGER_EMAIL`; otherwise it looks up the employee by email and assigns POD_LEAD/EMPLOYEE. An allowed recruiter not present as an employee therefore gets EMPLOYEE. |
| No login attempt history | The credentials providers update failed-attempt counters, but no sign-in callback writes an event for Google or password attempts. There is no login-event model or activity page. Passwords and IPs are not needed for such a record. |
| `ChangeLog` table is unused | `prisma/schema.prisma` defines `ChangeLog` related to `RosterVersion`, and `prisma/seed.ts` deletes its rows, but runtime audit reads and writes `changelog` inside the JSON `RosterWorkspaceState`. No runtime `changeLog.create*` exists. This model is dead code for the current snapshot design. |
| Audit actor is not consistently an account identity | The client-side `log()` helper stores a UI role label (`Ops Manager`, `Pod lead ...`, or employee ID). Only the pod-review API writes an email into a snapshot audit item. Audit changes do not have a normalized actor email or auth method. |
| Out-of-range dates lack seeded fixtures | `engine/demo.py` hard-codes January 2027 holidays and leave. The UI allows changing to any syntactically valid month, and generation still applies the general required-coverage rules without corresponding seeded absence/holiday fixtures. |

## Implementation decisions

- Keep the existing version history and change log in the workspace snapshot, because that is what the application currently reads and writes. Remove the unused relational `ChangeLog` model and relation rather than maintain two competing audit sources.
- Make the visible month a per-viewer preference, independent from the shared persisted workspace. Opening the app starts at January 2027. Roster edits remain shared only for configured owners; reviewer Ops Managers receive an isolated workspace copy.
- Persist LoginEvent rows for both successful and failed provider attempts, recording email, role when known, provider method, success, timestamp, and user agent only. Never record passwords, IP addresses, or token values.
- Keep schema changes in a migration file and provide a deliberate reset command. Do not run migrations, reset scripts, seed against, or otherwise write to the connected live database during this task.
