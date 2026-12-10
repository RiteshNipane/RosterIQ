# RosterIQ

**Rosters that prove their own coverage.**

RosterIQ is a roster planning prototype for teams that cover multiple brands and operating processes. Its deterministic scheduling engine is written in Python; the Next.js app is a thin browser UI and the Prisma schema describes the PostgreSQL persistence model.

**Live URL:** Not deployed. Deployment needs a hosted PostgreSQL database, a Python service host, and a Vercel project.

## Quick start

1. Install JavaScript dependencies: `npm install`.
2. Check Python 3.12+ is available (`python --version`). The engine runtime uses the standard library.
3. Run the UI: `npm run dev`. The Next API route starts the Python bridge for each engine request.
4. Open `http://localhost:3000`. The demo roster is for January 2027.
5. To run the engine tests: `npm test` or `python -m unittest discover -s engine/tests -v` (38 tests cover calendars, precedence, validation, generation, repairs, resolution, publishing, notifications, and the demo).

To run the standalone Python API instead, start it in another terminal with `npm run dev:engine`; the browser bridge used in development does not require that long-running server.

`.env.example` is a template only. Copy it to `.env`, then set `DATABASE_URL` to the PostgreSQL runtime URL and `DIRECT_URL` to the provider's direct connection URL. If the provider gives one URL, use it for both. Supabase's `NEXT_PUBLIC_SUPABASE_URL` and publishable key are optional client settings and do not replace those Prisma PostgreSQL URLs. Keep real credentials in ignored `.env` or the host's encrypted environment settings.

For PostgreSQL persistence, run `npm run db:deploy`, `npm run db:generate`, then `npm run db:seed`. The seed creates the demo workspace only when one does not already exist, so rerunning it will not overwrite live roster data. The app stores the workspace snapshot through Prisma; `/api/workspace-state` is writable only by an ops manager when authentication is enabled. Pod lead reviews are saved through a separate endpoint that checks the reviewer's linked employee and pod.

### Production authentication and deployment

Authentication uses Auth.js with Google OAuth. Create Google OAuth web credentials and register the deployed origin plus its `/api/auth/callback/google` callback URL. Set `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `AUTH_ALLOWED_EMAILS` (comma-separated Google account emails), `AUTH_OPS_MANAGER_EMAIL`, `AUTH_ENABLED=true`, and `AUTH_TRUST_HOST=true` in the hosting provider's encrypted environment settings. Use Team Setup's account-link form to match each employee record to their Google email; the pod lead assignment determines pod-lead access. Only the configured ops-manager email receives manager access.

Deploy the Next.js app to Vercel with the database and auth settings above. Vercel's Python runtime serves the engine through `api/bridge.py` in the same project, so no separate host is required; the Next.js route calls that function automatically on Vercel. Set `ROSTERIQ_ENGINE_API_KEY` as a secret in Vercel. For a separate engine host instead, set both `ROSTERIQ_ENGINE_URL` and `ROSTERIQ_ENGINE_API_KEY`; the repository also includes a Render blueprint (`render.yaml`) and `Dockerfile.engine`. Apply migrations with `npm run db:deploy` before seeding the first workspace. After deployment, add the production URL to Google OAuth's authorized origin and callback URL.

No production URL or auth secrets are committed. Local deployment is not complete until provider accounts, OAuth credentials, database URLs, and Vercel access have been configured.

## Architecture

```text
Browser (Next.js) ── HTTP/JSON ── Python engine server
        │                              ├─ calendar resolution
        │                              ├─ deterministic generation + validation
        │                              └─ ranked resolutions + regeneration
        └── Prisma schema / PostgreSQL persistence model
```

- `engine/` contains pure Python scheduling logic; it imports no UI, database, or web framework modules.
- `engine/server.py` is a small standard-library HTTP adapter on `127.0.0.1:8000`.
- `src/app/` contains the Next.js interface.
- `prisma/schema.prisma` defines the PostgreSQL model, snapshot persistence, and Auth.js adapter tables.

## Assumptions

- Scheduling weeks are Monday through Sunday; the default is one weekly off per employee.
- Operating calendars are independent of employee roster statuses.
- An employee is marked HOLIDAY only when every assigned process is closed that day.
- Approved leaves and comp-offs block work; working a required process on a holiday records `COMPOFF_OWED`.
- Assignment role and process membership define training; a backup can cover only assigned processes.
- Roster dates use the configured local business calendar; the demo uses Asia/Kolkata dates.
- Coverage minimum defaults to one on required operating days when no matching rule exists.

## Included in this build

- Calendar and coverage-rule resolution, including date-range and weekday precedence.
- Separate validator with hard errors, warnings, explanations, and suggestions.
- Deterministic fixed-availability and greedy weekly-off generator with fairness and preference weights.
- Ranked process backup suggestions, manual resolution, minimal-diff regeneration, and plan comparison APIs.
- Deterministic demo fixture: 34 employees, four pods, 25 brands, process calendars, holidays, leaves, preferences, and a January 2027 draft.
- Prisma schema for roster versions, approvals, change logs, notifications, and compliance snapshots.
- Browser workspace with Company, Pod, Brand, Process, and Employee filters; cell editing and locks; issue explanations and ranked cover choices; fairness panel; What if leave flow; approval pages; notification inbox; version and audit pages; setup forms; CSV and Excel-compatible export.

## Optional features implemented

- **Fair distribution of weekly offs:** the generator scores weekend and holiday duty by pod, performs a bounded fairness pass, returns per-person counts and a fairness score, and the workspace displays those counts.
- **Backup recommendations:** `engine/resolution.py` ranks trained people by process assignment, backup role, pod, weekly load, and consecutive work; the issue panel shows reasons and comp-off cost and applies the selection through revalidation.
- **Approval workflow:** the demo state machine supports DRAFT → PENDING_APPROVAL → PUBLISHED, pod comments, manager publish, and the Python publish gate. Hard errors block submission and publish.
- **Change notifications:** `engine/workflow.py` builds event notifications; published-change fan-out targets affected employees and their pod leads with before/after cells. The UI centre is session-backed.

By-products include preference-aware scheduling, approved-leave regeneration, minimal-diff regeneration, plan comparison, and CSV export.

## Tell Us How You Think

**How did you model employees, brands, processes, pods, and their relationships?**

`Pod`, `Employee`, `Brand`, and `Process` are separate Prisma models, while `Assignment` links employees to processes with a role and allocation percentage. This lets one employee cover several processes and each process have several trained people. `Process.calendarType` and `CoverageRule` describe when the brand needs coverage; `RosterEntry` describes an employee's actual work or off status. The trade-off is that assignment percentages are checked as a total and do not yet represent hourly shifts.

**How does your system generate a roster and determine whether it satisfies the required constraints?**

`engine/generate.py` places fixed leave, comp-off, and holiday statuses, greedily scores weekly-off candidates, repairs coverage gaps, then runs bounded fairness improvements. The pure `validate()` function in `engine/validate.py` is separate and is used after generation, edits, resolutions, and at the publish gate. Hard rules become errors; preferences and fairness are warnings or weighted scores, and the health metrics report coverage, errors, fairness, and preference satisfaction. The greedy solver is deterministic and explainable, but it is not a global optimizer.

**How did you handle the difference between single-resource brands and brands with multiple employees?**

The generator scores coverage slack for each assigned process before placing an off day. A single owner gets an off day on a closed operating day where possible, while assigned backups and floaters can be considered during repair; `SINGLE_POINT_OF_FAILURE` warns when no backup exists. Multi-person processes use teammate swaps and available coverage slack. A trade-off is that the greedy order can affect fairness when several processes compete for the same floater.

**What happens when an employee manages all processes for a brand but is unavailable on a required working day?**

The validator emits `NO_COVERAGE`, `UNDER_MIN_STAFF`, and when applicable `LEAVE_BREAKS_COVERAGE`, with the date and process attached. The issue panel requests ranked candidates from `suggest_resolutions()` in `engine/resolution.py`, explains candidate fit and comp-off cost, then applies and revalidates the choice. The publish gate blocks hard errors, and the workflow can notify the ops manager and affected pod lead. A trade-off is that notifications and role selection are simulated in browser session state rather than backed by production auth and persistent delivery.

**How does your system handle conflicting requirements or insufficient staffing?**

Operating calendars and approved leave are treated as hard inputs, so preference scores cannot reopen a closed date or make an unavailable employee work. `validate()` returns structured issues with `why` and suggestions when minimum coverage cannot be met, and the generator includes unresolved issues and repair trace instead of hiding them. The publish gate rejects any roster with a hard error. A trade-off is that the greedy repair may leave an error even when a more global solver could find a feasible arrangement.

**Which parts of the process did you automate, and which did you leave under human control? Why?**

The system automates generation, validation, backup ranking, diffs, plan comparison, and notification fan-out. People request and decide leave, select a resolution, lock cells, review a pod, and publish. Those choices remain human-controlled because an operations manager must own coverage risk and pod leads need to review local workload. The trade-off is that session-backed approvals are suitable for a demo but not an auditable production workflow.

**If the company doubled its team and brand count, what would you change about your solution?**

I would move generation to CP-SAT or a queued worker and validate only the affected weeks after a targeted edit. The table in `RosterEntry` already has indexes on `(rosterVersionId, date)` and `(employeeId, date)`, while the grid would need virtualization and pagination. I would add tenant keys, real SSO, and persistent event delivery before sharing the service across customers. The trade-off is operating a solver and queue adds deployment complexity and needs load monitoring.

**If you had one additional week to work on this, what would you improve first?**

I would replace the greedy generator with a CP-SAT model that optimizes coverage, weekly offs, and pod-level weekend fairness together. That directly addresses the main limitation: a locally good off-day choice can make a later week harder even when the full month has a better solution. I would keep the existing `validate()` independent and require it to approve every solver result. The trade-off is more model code and solver dependency, so I would first benchmark realistic months and preserve the current generator as a fallback.

## Known limitations

- Setup currently provides add forms for brands, processes, assignments, coverage rules, holidays, and leave; employee/pod editing and editing/deleting existing setup rows need more UI.
- The single demo workspace snapshot is stored as JSON alongside normalized setup, roster, and compliance rows. A multi-tenant deployment should replace the fixed workspace key with a tenant and authorization model.
- Optional Resend delivery, hosted deployment, and the demo video are not completed.
- The greedy scheduler reports infeasibility; it does not run a global constraint solver or guarantee zero errors for arbitrary inputs.

## Demo and approach notes

- See [DEMO.md](./DEMO.md) for a 3–5 minute walkthrough of generation, the single-owner Sunday leave, ranked cover, validation, approvals, and export.
- See [APPROACH.md](./APPROACH.md) for the deterministic Python engine, separate validation, and human approval trade-offs.
