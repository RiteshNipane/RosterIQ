# RosterIQ

**Rosters that prove their own coverage.**

RosterIQ is a roster planning prototype for teams that cover multiple brands and operating processes. Its deterministic scheduling engine is written in Python; the Next.js app is a thin browser UI and the Prisma schema describes the PostgreSQL persistence model.

## Quick start

1. Install JavaScript dependencies: `npm install`.
2. Run the Python engine server: `python -m engine.server` (Python 3.12+, standard library only).
3. In another terminal, run the UI: `npm run dev`.
4. Open `http://localhost:3000`. The demo roster is for January 2027.
5. To run the engine tests: `npm test` or `python -m unittest discover -s engine/tests -v`.

For PostgreSQL persistence, copy `.env.example` to `.env`, set `DATABASE_URL`, then run `npm run db:migrate`, `npm run db:generate`, and `npm run db:seed`. The seed script calls the Python generator and stores the generated draft through Prisma. A live database URL is required for those commands.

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
- `prisma/schema.prisma` defines the PostgreSQL model; auth is simulated and must be replaced by SSO or NextAuth in production.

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

## Known limitations

- The browser workspace is an early dashboard and is not yet a complete CRUD roster editor or approval centre.
- The Python engine is the source of truth, while the current UI demonstrates engine status and health rather than all grid interactions.
- The Prisma schema and seed are present, but database migration and seed execution need a configured PostgreSQL instance.
- Notifications, published-version diffs, email delivery, deployment, and the demo video are not completed.
- The greedy scheduler reports infeasibility; it does not run a global constraint solver or guarantee zero errors for arbitrary inputs.
