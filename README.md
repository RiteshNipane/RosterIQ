# RosterIQ

**Rosters that prove their own coverage.**

[![RosterIQ v2 narrated demo · 4:22](docs/demo-poster.svg)](https://github.com/RiteshNipane/RosterIQ/blob/master/docs/demo-v2.mp4)

[▶ Open the narrated v2 demo in GitHub](https://github.com/RiteshNipane/RosterIQ/blob/master/docs/demo-v2.mp4) · [Download the MP4](https://raw.githubusercontent.com/RiteshNipane/RosterIQ/master/docs/demo-v2.mp4) · [English captions (SRT)](docs/demo-v2.en.srt)

RosterIQ is a roster planning prototype for teams that cover multiple brands and operating processes. Its deterministic scheduling engine is written in Python; the Next.js app is a thin browser UI and the Prisma schema describes the PostgreSQL persistence model.

**Live URL:** [roster-iq-ten.vercel.app](https://roster-iq-ten.vercel.app/)

## Reviewer quickstart (3 minutes)

1. Sign in at [/login](https://roster-iq-ten.vercel.app/login) with a Google account listed in `REVIEWER_EMAILS` or the Ops Manager demo credential. Reviewer accounts open a private sandbox; an email in `OWNER_EMAILS` opens the shared baseline.
2. Open **Roster workspace**. Review the coverage, hard-error, fairness, and preference KPIs, then expand **Why preferences are N%** to see the reasons behind missed preferred days.
3. Select **Single-owner Sunday leave** and inspect the Sunday capacity preview. Use **Apply and revalidate** to apply the absence and check the validator result and affected notices.
4. Compare **One of three on leave** with **Multi-brand employee absent**. The latter shows the complete brand/process blast radius and any trained cover candidates.
5. Use **Inject test error** to see the publish gate block a draft. Resolve the error, submit for review, get all four pod approvals (or use the audited demo override when `DEMO_MODE=true`), then publish.
6. Open Notifications and export the month as CSV.

The 4:22 narrated walkthrough is linked above. It is a montage of genuine captures from the local demo interface with an added title card, matching captions, and English voiceover; it is not a continuous screen recording. Demo mode is clearly badged and the test error never writes to production unless the Ops Manager explicitly chooses a live roster action.

## For reviewers

- **Google access:** the project owner must add a reviewer's Google address to the host's `REVIEWER_EMAILS` setting. Reviewer addresses are also accepted by the OAuth allowlist and are promoted to Ops Manager on each Google sign-in, including accounts that previously had the Employee role. Do not put passwords or OAuth secrets in the repository.
- **Private workspace:** reviewer Ops Manager accounts receive a personal sandbox cloned from the shared baseline. Roster edits, test errors, demo approvals, and sandbox leave requests stay in that account's workspace. The tag **Sandbox - changes are private to you** identifies this mode. It cannot publish to or overwrite the shared baseline.
- **Owner access:** configure the project owner's Google address in `OWNER_EMAILS`. Owners use the shared baseline and can see the **Reset demo data** control. Other reviewers cannot reset or edit that baseline.
- **Month selection:** the app always opens on January 2027 unless the viewer chooses another month. That choice is saved in the browser URL/local storage and does not update the shared workspace revision or audit history. January and February 2027 have seeded leaves and holidays. Other months remain viewable as **No seeded constraints** previews; their coverage health is not certified. Use **Back to Jan 2027** to return to the scored demo.
- **Reviewer sandbox reset:** select **Reset my sandbox** and confirm to copy the current shared baseline into your private workspace.
- **Shared demo reset:** only an owner should select **Reset demo data**. It restores January 2027 as published v1 with 100% coverage and zero hard errors, and clears shared leave requests, notifications, notification read receipts, and pod approvals. It preserves user accounts, password hashes, login history, and private reviewer sandboxes.
- **Login and audit history:** Ops Managers can open **Admin activity**. It shows the latest 100 Google/password sign-in attempts and roster audit events with times in IST. Passwords and IP addresses are not recorded; the browser user-agent string is retained for sign-in diagnostics.

### Hardening migration and operations

The migration adds login events, pod approval records, per-user notification read receipts, and removes the unused empty `ChangeLog` table. Vercel Production builds now run `prisma migrate deploy` before building and seed the initial roster only when the workspace and all roster tables are empty. Preview builds skip database operations. The seed refuses to replace partial roster data if the workspace snapshot is missing.

```powershell
npm run db:deploy
npm run db:generate
```

For local or manually managed databases, run `npm run db:deploy`, `npm run db:generate`, then `npm run db:seed`. The seed skips an existing workspace and refuses to overwrite orphaned roster records. To reset intentionally, use the owner control above, or locally run `npm run db:reset-demo -- --confirm` with the intended `DATABASE_URL`; that command also clears shared workflow records. The script never resets accounts, passwords, login history, or reviewer sandboxes.

Set `REVIEWER_EMAILS` and `OWNER_EMAILS` as comma-separated email lists in the host's encrypted environment settings. `OWNER_EMAILS` should contain the project owner's address. Blank examples are in `.env.example`; real addresses belong only in the hosting provider settings or ignored local `.env`.

## Local development quick start

1. Install JavaScript dependencies: `npm install`.
2. Check Python 3.12+ is available (`python --version`). The engine runtime uses the standard library.
3. Run the UI: `npm run dev`. The Next API route starts the Python bridge for each engine request.
4. Open `http://localhost:3000`. The demo roster is for January 2027.
5. To run the tests: `pytest engine/tests` and `npm test`; the final section below reports the counts from the current branch verification.

To run the standalone Python API instead, start it in another terminal with `npm run dev:engine`; the browser bridge used in development does not require that long-running server.

`.env.example` is a template only. Copy it to `.env`, then set `DATABASE_URL` to the PostgreSQL runtime URL and `DIRECT_URL` to the provider's direct connection URL. If the provider gives one URL, use it for both. Supabase's `NEXT_PUBLIC_SUPABASE_URL` and publishable key are optional client settings and do not replace those Prisma PostgreSQL URLs. Keep real credentials in ignored `.env` or the host's encrypted environment settings.

For PostgreSQL persistence, run `npm run db:deploy`, `npm run db:generate`, then `npm run db:seed`. The seed creates the demo workspace only when one does not already exist, so rerunning it will not overwrite live roster data. The app stores its current workspace snapshot through Prisma in `RosterWorkspaceState`; `/api/workspace-state` is writable only by an ops manager when authentication is enabled. Pod lead reviews are checked against the reviewer's linked employee and pod and committed to the database.

### Production authentication and deployment

Authentication uses Auth.js with Google OAuth and roster email/password credentials. Create Google OAuth web credentials and register the deployed origin plus its `/api/auth/callback/google` callback URL. Set `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `AUTH_ALLOWED_EMAILS` (comma-separated Google account emails), `AUTH_OPS_MANAGER_EMAIL`, `REVIEWER_EMAILS`, `OWNER_EMAILS`, `AUTH_ENABLED=true`, and `AUTH_TRUST_HOST=true` in the hosting provider's encrypted environment settings. `AUTH_ALLOWED_EMAILS` restricts ordinary Google sign-ins; reviewer and owner lists are accepted as well. Reviewer addresses are promoted to sandbox Ops Managers; owner addresses are promoted to shared-workspace owners. Link other Google users to employee records in Team Setup; the employee's pod-lead assignment grants pod-lead access.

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

The demo seed contains 38 employees, 4 pods, 25 brands, 51 processes, and 1,178 January entries. Twenty of 25 brands (80%) have one primary owner. The eight trained floaters are distributed across processes and each can be counted on at most two backup processes per date. The generated January 2027 draft reports 100% required coverage and zero hard errors. Warnings summarize preference trade-offs, process-level low slack, weekend fairness, and comp-off liabilities. Daily required-versus-working staffing counts are available in the coverage view, so managers can inspect exact dates behind a low-slack summary. The roster status chart breaks down work, weekly off, holiday, leave, and comp-off entries.

**Preference KPI:** `preference_satisfaction = honoured preferred weekly offs / eligible preferred-off weeks`, rounded to a whole percent. An employee-week is eligible when at least one configured preferred weekday falls in the selected month and can be scheduled as a weekly off; weeks where all matching dates are fixed by approved leave, a non-working holiday, or a lock are excluded and shown with a reason. Avoid weekdays are separate soft preferences and are not part of this KPI. Coverage is mandatory; preferences are soft and yield when a brand would be uncovered.

**Fairness KPI:** Sunday/holiday eligibility requires at least one assigned process-day that requires Sunday or applicable holiday coverage in the month. Each employee's duty count includes `WORK` dates that are Sundays or applicable holidays, counting a date once. The score is `max(0, 100 - 12 × largest within-pod (max duty - min duty))`; the validator warns when any pod's eligible max–min spread exceeds 1. Both use the same eligibility rule and count.

| Brief requirement | Review | Evidence and remaining gap |
|---|---|---|
| Pure deterministic scheduling engine, independent validator, hard-error publish gate | Met | Python engine in `engine/`; tests run with `pytest engine/tests` and `npm test`; generation, edits, resolutions, and publish use validation. The assessment permits any language and stack. |
| 30+ employees, 4 pods, 25 brands, 80% single-owner seed | Met | Demo seed contains 38 / 4 / 25; 20 of 25 brands have one primary owner. |
| Separate operating calendars and employee work/off entries | Met | Process calendars and coverage rules are distinct from employee roster entry statuses. |
| Explain conflicts and recommend trained backups | Met for implemented flows | Issues include code, date, explanation, and suggestions; applying a candidate revalidates. The greedy scheduler is not a global optimizer. |
| Team setup, monthly grid, filters, chart, CSV and XLSX export | Met | Exports include employee, pod, date, and status columns plus a separate issues section or worksheet. Ops Managers can create, edit, and remove employees, pods, brands, processes, assignments, coverage rules, and holidays. |
| Select a month, and show brand/process coverage by date | Met | Ops Managers can select a month. Generation and validation consume the prior month's last six roster days to continue work streaks and weekly-off counts. Brand/process views show each date's working/required staff count, including closed dates. |
| DRAFT → pod review → Ops Manager publish, with audit and in-app notices | Partial | Role-checked pod reviews, manager publish gate, database-backed workspace snapshot, and in-app notices are implemented. Workspace/version history is in a single snapshot; external email delivery and a fully normalized event log are not configured. |
| Authentication and hosted database | Met | Google OAuth plus password sign-in for roster employees; production workspace snapshot is stored in PostgreSQL. Demo `.local` names cannot receive reset emails. |
| Submission requirements: public app, repository, approach note, README answers, demo video, LinkedIn | Partial | The app, GitHub repository, approach note, README diagrams, all eight "Tell Us How You Think" answers, and the [narrated v2 demo](https://github.com/RiteshNipane/RosterIQ/blob/master/docs/demo-v2.mp4) are present. The profile URL is [linkedin.com/in/ritesh-nipane-302bbb246](https://www.linkedin.com/in/ritesh-nipane-302bbb246/); logged-out access currently redirects to LinkedIn's sign-up wall, so public visibility needs to be enabled or confirmed by the owner. |

The Python engine is served by a Vercel Python function in this deployment. The separate `engine/server.py` is for local or standalone hosting; it is not a required production service.

## Assumptions

- Scheduling weeks are Monday through Sunday; the default is one weekly off per employee.
- Operating calendars are independent of employee roster statuses.
- An employee is marked HOLIDAY only when every assigned process is closed that day.
- Approved leaves and comp-offs block work; working a required process on a holiday records `COMPOFF_OWED`.
- Assignment role and process membership define training; a backup can cover only assigned processes.
- Roster dates use the configured local business calendar; the demo uses Asia/Kolkata dates.
- Coverage minimum defaults to one on required operating days when no matching rule exists.
- The assessment does not define shift times or shift compatibility. The validator models daily process coverage and treats employee assignment totals above 100% as an over-allocation error.

## Included in this build

- Calendar and coverage-rule resolution, including date-range and weekday precedence.
- Separate validator with hard errors, warnings, explanations, and suggestions.
- Deterministic fixed-availability and greedy weekly-off generator with fairness and preference weights.
- Ranked process backup suggestions, manual resolution, minimal-diff regeneration, and plan comparison APIs.
- Deterministic demo fixture: 38 employees, four pods, 25 brands, process calendars, holidays, leaves, preferences, and a January 2027 draft.
- Prisma schema for roster versions, approvals, change logs, notifications, and compliance snapshots.
- Browser workspace with a month picker; Company, Pod, Brand, Process, and Employee filters; date-level process coverage counts; cell editing and locks; issue explanations and ranked cover choices; fairness panel; What if leave flow; approval pages; notification inbox; restorable month/version snapshots; full setup create/edit/remove flows; CSV and `.xlsx` exports with separate roster and issue sections/sheets.

## Optional features implemented

- **Fair distribution of weekly offs:** the generator scores weekend and holiday duty by pod, performs a bounded fairness pass, returns per-person counts and a fairness score, and the workspace displays those counts.
- **Backup recommendations:** `engine/resolution.py` ranks trained people by process assignment, backup role, pod, weekly load, and consecutive work; the issue panel shows reasons and comp-off cost and applies the selection through revalidation.
- **Approval workflow:** the demo state machine supports DRAFT → PENDING_APPROVAL → PUBLISHED, pod comments, manager publish, and the Python publish gate. Hard errors block submission and publish.
- **Change notifications:** `engine/workflow.py` builds event notifications; published-change fan-out targets affected employees and their pod leads with before/after cells. Workspace notification state is persisted in PostgreSQL; review and leave events also create `Notification` rows. External email delivery is not configured.
- **Demo controls:** with `DEMO_MODE=true`, Ops Managers can inject a reversible-by-resolution test coverage error and use the audited “Quick approve as pod lead” switch. The server rechecks both the deployment flag and Ops Manager role; each override writes `approved by Ops Manager (demo override)` to the audit log. Normal pod-lead approval remains the production path. Leave `DEMO_MODE=false` for normal use.

By-products include preference-aware scheduling, approved-leave regeneration, minimal-diff regeneration, plan comparison, and CSV export.

## What changed in v2

- Preference satisfaction is now honoured preferred weekly offs divided by eligible preferred-off weeks. The UI shows employee-level outcomes and reasons; coverage remains mandatory and preferences remain soft.
- Sunday and holiday fairness uses the same eligibility and duty-count rules in its score, warning, and per-pod chart. Low-slack warnings are explained as exactly-at-minimum days.
- What-if previews now include a data-driven Sunday absence, a three-employee Monday capacity check, and a multi-brand absence blast radius. Previews do not mutate the roster; applying a change revalidates it.
- Notifications identify the affected people, and the demo publish gate, audited pod-approval override, CSV, and Excel exports have explicit checks.
- Insights adds a coverage heatmap, slack timeline, fairness dot plot, and before/after roster diff. The optional 3D coverage terrain was dropped to keep the required views reliable and accessible.

## Seed changes

The v2 demo data is intentionally different from the inherited baseline. Changes are listed here rather than silently tuned:

- The employee seed grew from 34 to 38 by adding Nitin Desai (`e35`), Priya Kulkarni (`e36`), Aman Sethi (`e37`), and Rhea Kapoor (`e38`). The trained backup pool now spans `e31`–`e38`; backup process assignments were redistributed, capped at two processes per person per date, and a second Customer Support backup was removed from Aster Home while `e38` was added to the Customer Support process for brand 17.
- Aurum Beauty (`b21`) was reshaped into separate Customer Support, Retention, and NDR primary owners (`e21`, `e22`, `e23`) with cross-trained backups; Monday NDR minimum is two. Orbit Outdoors (`b22`) has the same three-process shape with `e24`–`e26` and Monday NDR minimum two.
- Juniper Foods (`b23`) and Studio Kasa (`b24`) now each have two distinct single-owner processes with cross-trained backups. True North Gear (`b25`) uses one shared Customer Support process with three assigned people, minimum two, and a minimum-three override for 20–26 January 2027.
- Allocation percentages for those reworked processes were set to 40% for Aurum Beauty, 50% for Orbit Outdoors, 80% for Juniper Foods and Studio Kasa, and 30% for True North Gear. Backup allocation percentages remain separate from the primary share.
- Four approved planned-leave dates moved: `e07` Jan 10 → Jan 29, `e21` Jan 3 → Jan 5, `e24` Jan 10 → Jan 12, and `e28` Jan 17 → Jan 19. Other seeded holidays and approved leave rows were retained.
- The first ten employees keep their preferred off weekdays, but their conflicting avoid weekdays were removed. This makes avoid-weekday preferences independent from the preferred-off outcome metric.

## Tell Us How You Think

**How did you model employees, brands, processes, pods, and their relationships?**

The workspace JSON is the source of truth for `Brand`, `Process`, `Assignment`, `CoverageRule`, `Holiday`, and active roster entries. `Employee` and `Pod` records are synchronized to relational Prisma rows for identity and authorization. The Prisma schema also defines normalized roster-version and roster-entry tables, but the current runtime does not write active roster rows there. The trade-off is a simple atomic workspace save instead of normalized roster queries. Assignment percentages are checked as a total; there is no hourly shift model, so over-allocation is reported as an error. “Incompatible shifts” are therefore interpreted as conflicting daily process assignments; the product does not model shift start/end times.

**How does your system generate a roster and determine whether it satisfies the required constraints?**

`engine/generate.py` places fixed leave, comp-off, and holiday statuses, greedily scores weekly-off candidates, repairs coverage gaps, then runs bounded fairness and preference improvements. The preference KPI is honoured preferred weekly offs divided by eligible employee-weeks with a preferred weekday available; avoid weekdays remain separate soft constraints. The preference pass accepts only deterministic within-week moves that add no hard error and keep fairness within an eight-point drop cap. The pure `validate()` function in `engine/validate.py` is separate and is used after generation, edits, resolutions, and at the publish gate. Hard rules become errors; preferences and fairness are warnings or weighted scores, and the health metrics report coverage, errors, fairness, and preference satisfaction. The greedy solver is deterministic and explainable, but it is not a global optimizer.

**How did you handle the difference between single-resource brands and brands with multiple employees?**

The generator scores coverage slack for each assigned process before placing an off day. A single owner gets an off day on a closed operating day where possible, while assigned backups and floaters can be considered during repair; `SINGLE_POINT_OF_FAILURE` warns when no backup exists. Multi-person processes use teammate swaps and available coverage slack. A trade-off is that the greedy order can affect fairness when several processes compete for the same floater.

**What happens when an employee manages all processes for a brand but is unavailable on a required working day?**

The validator emits one primary hard issue per process/date coverage gap: `NO_COVERAGE` when nobody is working and `UNDER_MIN_STAFF` when working staff is below the minimum. It does not duplicate the same gap as a separate leave-break error. The brand capacity check compares required staff with working staff before and after an absence, identifies eligible assigned cover and comp-off cost, and explains `CAN_COVER`, `CAN_COVER_WITH_COST`, or `CANNOT_COVER`. The blast-radius view lists every affected process across brands. The issue panel requests ranked candidates from `suggest_resolutions()` in `engine/resolution.py`, explains candidate fit and comp-off cost, then applies and revalidates the choice. The publish gate blocks hard errors; pod review checks the signed-in employee's assigned pod and writes the decision and an ops notification to PostgreSQL. A trade-off is that workspace state and version history are a JSON snapshot rather than normalized roster rows.

**How does your system handle conflicting requirements or insufficient staffing?**

Operating calendars and approved leave are treated as hard inputs, so preference scores cannot reopen a closed date or make an unavailable employee work. `validate()` returns structured issues with `why` and suggestions when minimum coverage cannot be met. The capacity check and multi-brand blast radius expose which required counts would change; the issue panel ranks trained cover and reports comp-off cost. The generator includes unresolved issues and repair trace instead of hiding them, and the publish gate rejects any roster with a hard error. A trade-off is that the greedy repair may leave an error even when a more global solver could find a feasible arrangement.

**Which parts of the process did you automate, and which did you leave under human control? Why?**

The system automates generation, validation, backup ranking, diffs, plan comparison, and notification fan-out. People request and decide leave, select a resolution, lock cells, review a pod, and publish. Those choices remain human-controlled because an operations manager must own coverage risk and pod leads need to review local workload. The trade-off is that workspace state and its history are persisted as one snapshot, and email delivery is not configured.

**If the company doubled its team and brand count, what would you change about your solution?**

I would move generation to CP-SAT or a queued worker and validate only the affected weeks after a targeted edit. I would migrate the active roster from `RosterWorkspaceState` JSON into the existing `RosterVersion` and indexed `RosterEntry` tables, then virtualize and paginate the grid. I would add tenant keys and persistent event delivery before sharing the service across customers. The trade-off is that normalization, a solver, and a queue add migration and operating complexity.

**If you had one additional week to work on this, what would you improve first?**

I would replace the greedy generator with a CP-SAT model that optimizes coverage, weekly offs, and pod-level weekend fairness together. That directly addresses the main limitation: a locally good off-day choice can make a later week harder even when the full month has a better solution. I would keep the existing `validate()` independent and require it to approve every solver result. The trade-off is more model code and solver dependency, so I would first benchmark realistic months and preserve the current generator as a fallback.

## Known limitations

- The live roster, setup records, and version history are stored as a JSON snapshot in PostgreSQL; the database schema includes normalized roster-version and entry tables, but the runtime has not migrated those rows yet.
- The generator has no shift/time model. An allocation total above 100% is a hard error because overlapping assignments cannot be justified by distinct shift times.
- Demo `.local` login names cannot receive mail or password-reset links.
- The greedy scheduler reports infeasibility; it does not run a global constraint solver or guarantee zero errors for arbitrary inputs.

## Verification

Verified on 2026-12-13: `pytest engine/tests` passes **59 tests**; `npm test` passes **59 Python tests and 19 TypeScript tests**; `npm run lint`, `npx tsc --noEmit`, and `npm run build` pass. The production build runs `prisma generate`, but verification did not connect to or modify a database. The new Prisma migration still needs to be applied in the intended deployment environment.

## Demo and approach notes

- See [DEMO.md](./DEMO.md) for the timed 4:22 walkthrough of setup, insights, all three absence scenarios, the publish gate, approvals, notifications, and export.
- See [APPROACH.md](./APPROACH.md) for the deterministic Python engine, separate validation, and human approval trade-offs.
- GitHub Actions runs Python tests, lint, and a production build on pushes and pull requests. This project is MIT licensed; see [LICENSE](./LICENSE).
