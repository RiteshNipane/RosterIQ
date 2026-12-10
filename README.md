# RosterIQ

**Rosters that prove their own coverage.**

RosterIQ is a roster planning prototype for teams that cover multiple brands and operating processes. Its deterministic scheduling engine is written in Python; the Next.js app is a thin browser UI and the Prisma schema describes the PostgreSQL persistence model.

**Live URL:** [roster-iq-ten.vercel.app](https://roster-iq-ten.vercel.app/)

## Quick start

1. Install JavaScript dependencies: `npm install`.
2. Check Python 3.12+ is available (`python --version`). The engine runtime uses the standard library.
3. Run the UI: `npm run dev`. The Next API route starts the Python bridge for each engine request.
4. Open `http://localhost:3000`. The demo roster is for January 2027.
5. To run the engine tests: `npm test` or `python -m unittest discover -s engine/tests -v` (38 Python tests cover calendars, precedence, validation, generation, repairs, resolution, publishing, notifications, and the demo).

To run the standalone Python API instead, start it in another terminal with `npm run dev:engine`; the browser bridge used in development does not require that long-running server.

`.env.example` is a template only. Copy it to `.env`, then set `DATABASE_URL` to the PostgreSQL runtime URL and `DIRECT_URL` to the provider's direct connection URL. If the provider gives one URL, use it for both. Supabase's `NEXT_PUBLIC_SUPABASE_URL` and publishable key are optional client settings and do not replace those Prisma PostgreSQL URLs. Keep real credentials in ignored `.env` or the host's encrypted environment settings.

For PostgreSQL persistence, run `npm run db:deploy`, `npm run db:generate`, then `npm run db:seed`. The seed creates the demo workspace only when one does not already exist, so rerunning it will not overwrite live roster data. The app stores its current workspace snapshot through Prisma in `RosterWorkspaceState`; `/api/workspace-state` is writable only by an ops manager when authentication is enabled. Pod lead reviews are checked against the reviewer's linked employee and pod and committed to the database.

### Production authentication and deployment

Authentication uses Auth.js with Google OAuth and roster email/password credentials. Create Google OAuth web credentials and register the deployed origin plus its `/api/auth/callback/google` callback URL. Set `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `AUTH_ALLOWED_EMAILS` (comma-separated Google account emails), `AUTH_OPS_MANAGER_EMAIL`, `AUTH_ENABLED=true`, and `AUTH_TRUST_HOST=true` in the hosting provider's encrypted environment settings. `AUTH_ALLOWED_EMAILS` restricts Google sign-ins. Link Google users to employee records in Team Setup; the employee's pod-lead assignment grants pod-lead access. The configured manager email and the separately provisioned demo manager credential receive Ops Manager access.

### Demo sign-ins

Use the **roster email and password** form at [/login](https://roster-iq-ten.vercel.app/login). These demo handles are real accounts in the hosted roster database:

| Role | Login email | Pod |
|---|---|---|
| Pod Lead | `e01@demo.rosteriq.local` | Evergreen |
| Pod Lead | `e10@demo.rosteriq.local` | Tidepool |
| Pod Lead | `e19@demo.rosteriq.local` | Canopy |
| Pod Lead | `e28@demo.rosteriq.local` | Orbit |
| Ops Manager | `ops.manager@demo.rosteriq.local` | All pods |

Temporary passwords are shared with the project owner outside this repository. The Ops Manager login can change and publish the live demo roster, so keep its password private. The `.local` addresses are sign-in names only and cannot receive email or password-reset links. Employee passwords are stored as scrypt hashes; sign-in locks an account for 15 minutes after eight failed attempts.

Deploy the Next.js app to Vercel with the database and auth settings above. Vercel's Python runtime serves the engine through `api/bridge.py` in the same project, so no separate host is required; the Next.js route calls that function automatically on Vercel. Set `ROSTERIQ_ENGINE_API_KEY` as a secret in Vercel. For a separate engine host instead, set both `ROSTERIQ_ENGINE_URL` and `ROSTERIQ_ENGINE_API_KEY`; the repository also includes a Render blueprint (`render.yaml`) and `Dockerfile.engine`. Apply migrations with `npm run db:deploy` before seeding the first workspace. After deployment, add the production URL to Google OAuth's authorized origin and callback URL.

The hosted application is deployed and the production sign-in route, database-backed workspace, and engine endpoint have been smoke-checked. OAuth credentials, passwords, and database URLs are not committed.

## Architecture

```text
Browser (Next.js) ── HTTP/JSON ── Python engine server
        │                              ├─ calendar resolution
        │                              ├─ deterministic generation + validation
        │                              └─ ranked resolutions + regeneration
        └── Prisma schema / PostgreSQL persistence model
```

![RosterIQ architecture diagram](docs/diagrams/architecture.svg)

![RosterIQ roster workflow diagram](docs/diagrams/workflow.svg)

- `engine/` contains pure Python scheduling logic; it imports no UI, database, or web framework modules.
- `engine/server.py` is a small standard-library HTTP adapter on `127.0.0.1:8000`.
- `src/app/` contains the Next.js interface.
- `prisma/schema.prisma` defines the PostgreSQL model, snapshot persistence, and Auth.js adapter tables.
- `docs/diagrams/` contains the architecture and workflow SVGs embedded above.

## Review against the original brief

The roster seed contains 34 employees, 4 pods, 25 brands, 51 processes, 148 assignments, and 1,054 January entries. Twenty of 25 brands (80%) have one primary owner. With the seed's now-feasible single weekly-off preferences, the generated January 2027 draft reports 100% required coverage and zero hard errors, with 43 warnings (19 preference violations, 20 low-slack dates, and 4 comp-offs owed), fairness 88/100, and 53% preference satisfaction. The low-slack warnings identify dates staffed exactly at minimum; comp-off warnings record holiday duty that must be repaid. Both remain visible because they are real trade-offs rather than coverage failures. The workspace's roster status mix chart breaks down work, weekly off, holiday, leave, and comp-off entries. Snapshot values change when the roster is edited.

| Brief requirement | Review | Evidence and remaining gap |
|---|---|---|
| Pure deterministic scheduling engine, independent validator, hard-error publish gate | Met | Python engine in `engine/`; 38 unit tests; generation, edits, resolutions, and publish use validation. The assessment permits any language and stack. |
| 30+ employees, 4 pods, 25 brands, 80% single-owner seed | Met | Hosted workspace contains 34 / 4 / 25; 20 of 25 brands have one primary owner. |
| Separate operating calendars and employee work/off entries | Met | Process calendars and coverage rules are distinct from employee roster entry statuses. |
| Explain conflicts and recommend trained backups | Met for implemented flows | Issues include code, date, explanation, and suggestions; applying a candidate revalidates. The greedy scheduler is not a global optimizer. |
| Team setup, monthly grid, filters, chart, CSV/Excel-compatible export | Met for roster/assignment flows | Main views, filters, entry editing, status chart, and exports work. Ops Managers can add, edit, and remove employee-to-process assignments; other setup entities still use add flows. |
| Select a month, and show brand/process coverage by date | Met | Ops Managers can generate a draft for a selected month. The prior month is archived and can be restored from Versions and audit. Brand/process views show each date's working/required staff count, including closed dates. |
| DRAFT → pod review → Ops Manager publish, with audit and in-app notices | Partial | Role-checked pod reviews, manager publish gate, database-backed workspace snapshot, and in-app notices are implemented. Workspace/version history is in a single snapshot; external email delivery and a fully normalized event log are not configured. |
| Authentication and hosted database | Met | Google OAuth plus password sign-in for roster employees; production workspace snapshot is stored in PostgreSQL. Demo `.local` names cannot receive reset emails. |
| Submission requirements: public app, repository, approach note, README answers, demo video, LinkedIn | Partial | The app, GitHub repository, approach note, README diagrams, and all eight "Tell Us How You Think" answers are present. A 3–5 minute recording and accessible LinkedIn profile link still need to be supplied. |

The Python engine is served by a Vercel Python function in this deployment. The separate `engine/server.py` is for local or standalone hosting; it is not a required production service.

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
- Browser workspace with a month picker; Company, Pod, Brand, Process, and Employee filters; date-level process coverage counts; cell editing and locks; issue explanations and ranked cover choices; fairness panel; What if leave flow; approval pages; notification inbox; restorable month/version snapshots; assignment add/edit/remove; setup forms; CSV and Excel-compatible export.

## Optional features implemented

- **Fair distribution of weekly offs:** the generator scores weekend and holiday duty by pod, performs a bounded fairness pass, returns per-person counts and a fairness score, and the workspace displays those counts.
- **Backup recommendations:** `engine/resolution.py` ranks trained people by process assignment, backup role, pod, weekly load, and consecutive work; the issue panel shows reasons and comp-off cost and applies the selection through revalidation.
- **Approval workflow:** the demo state machine supports DRAFT → PENDING_APPROVAL → PUBLISHED, pod comments, manager publish, and the Python publish gate. Hard errors block submission and publish.
- **Change notifications:** `engine/workflow.py` builds event notifications; published-change fan-out targets affected employees and their pod leads with before/after cells. Workspace notification state is persisted in PostgreSQL; review and leave events also create `Notification` rows. External email delivery is not configured.

By-products include preference-aware scheduling, approved-leave regeneration, minimal-diff regeneration, plan comparison, and CSV export.

## Tell Us How You Think

**How did you model employees, brands, processes, pods, and their relationships?**

`Pod`, `Employee`, `Brand`, and `Process` are separate Prisma models, while `Assignment` links employees to processes with a role and allocation percentage. This lets one employee cover several processes and each process have several trained people. `Process.calendarType` and `CoverageRule` describe when the brand needs coverage; `RosterEntry` describes an employee's actual work or off status. The trade-off is that assignment percentages are checked as a total and do not yet represent hourly shifts.

**How does your system generate a roster and determine whether it satisfies the required constraints?**

`engine/generate.py` places fixed leave, comp-off, and holiday statuses, greedily scores weekly-off candidates, repairs coverage gaps, then runs bounded fairness improvements. The pure `validate()` function in `engine/validate.py` is separate and is used after generation, edits, resolutions, and at the publish gate. Hard rules become errors; preferences and fairness are warnings or weighted scores, and the health metrics report coverage, errors, fairness, and preference satisfaction. The greedy solver is deterministic and explainable, but it is not a global optimizer.

**How did you handle the difference between single-resource brands and brands with multiple employees?**

The generator scores coverage slack for each assigned process before placing an off day. A single owner gets an off day on a closed operating day where possible, while assigned backups and floaters can be considered during repair; `SINGLE_POINT_OF_FAILURE` warns when no backup exists. Multi-person processes use teammate swaps and available coverage slack. A trade-off is that the greedy order can affect fairness when several processes compete for the same floater.

**What happens when an employee manages all processes for a brand but is unavailable on a required working day?**

The validator emits `NO_COVERAGE`, `UNDER_MIN_STAFF`, and when applicable `LEAVE_BREAKS_COVERAGE`, with the date and process attached. The issue panel requests ranked candidates from `suggest_resolutions()` in `engine/resolution.py`, explains candidate fit and comp-off cost, then applies and revalidates the choice. The publish gate blocks hard errors; pod review checks the signed-in employee's assigned pod and writes the decision and an ops notification to PostgreSQL. A trade-off is that the workspace, version history, and some notification fan-out are stored in one JSON snapshot rather than separate normalized event records.

**How does your system handle conflicting requirements or insufficient staffing?**

Operating calendars and approved leave are treated as hard inputs, so preference scores cannot reopen a closed date or make an unavailable employee work. `validate()` returns structured issues with `why` and suggestions when minimum coverage cannot be met, and the generator includes unresolved issues and repair trace instead of hiding them. The publish gate rejects any roster with a hard error. A trade-off is that the greedy repair may leave an error even when a more global solver could find a feasible arrangement.

**Which parts of the process did you automate, and which did you leave under human control? Why?**

The system automates generation, validation, backup ranking, diffs, plan comparison, and notification fan-out. People request and decide leave, select a resolution, lock cells, review a pod, and publish. Those choices remain human-controlled because an operations manager must own coverage risk and pod leads need to review local workload. The trade-off is that workspace state and its history are persisted as one snapshot, and email delivery is not configured.

**If the company doubled its team and brand count, what would you change about your solution?**

I would move generation to CP-SAT or a queued worker and validate only the affected weeks after a targeted edit. The table in `RosterEntry` already has indexes on `(rosterVersionId, date)` and `(employeeId, date)`, while the grid would need virtualization and pagination. I would add tenant keys, real SSO, and persistent event delivery before sharing the service across customers. The trade-off is operating a solver and queue adds deployment complexity and needs load monitoring.

**If you had one additional week to work on this, what would you improve first?**

I would replace the greedy generator with a CP-SAT model that optimizes coverage, weekly offs, and pod-level weekend fairness together. That directly addresses the main limitation: a locally good off-day choice can make a later week harder even when the full month has a better solution. I would keep the existing `validate()` independent and require it to approve every solver result. The trade-off is more model code and solver dependency, so I would first benchmark realistic months and preserve the current generator as a fallback.

## Known limitations

- Setup currently provides add forms for brands, processes, assignments, coverage rules, holidays, and leave; employee/pod editing and editing/deleting existing setup rows need more UI.
- The single demo workspace snapshot is stored as JSON in PostgreSQL, with employee, pod, credential, and Auth.js records in relational tables. A multi-tenant deployment should replace the fixed workspace key with a tenant and authorization model.
- Password reset/email delivery and the demo video are not completed. Demo `.local` handles cannot receive mail.
- Some setup entities can be added but do not yet have full edit/delete CRUD. The workspace/version history is stored as JSON rather than fully normalized roster-version and entry rows.
- The greedy scheduler reports infeasibility; it does not run a global constraint solver or guarantee zero errors for arbitrary inputs.

## Demo and approach notes

- See [DEMO.md](./DEMO.md) for a 3–5 minute walkthrough of generation, the single-owner Sunday leave, ranked cover, validation, approvals, and export.
- See [APPROACH.md](./APPROACH.md) for the deterministic Python engine, separate validation, and human approval trade-offs.
