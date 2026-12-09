# RosterIQ demo script (3–5 minutes)

## Before recording

1. Run `npm install` if dependencies are not installed.
2. Run `npm run dev` and open `http://localhost:3000` in a private browser window.
3. Confirm the January 2027 draft loads with 100% coverage and zero hard errors.

## Walkthrough

1. **Problem and promise (0:00–0:20):** explain that 34 people cover 25 brands with different process calendars. Introduce RosterIQ: every generated roster is checked before it can be published.
2. **Setup (0:20–0:55):** open Team setup. Show an ALL_365 single-owner brand, the shared NDR process, a coverage rule, and the approved leaves. Mention the difference between an operating calendar and a person's weekly off.
3. **Generate and inspect (0:55–1:35):** return to the roster workspace. Show coverage, fairness, preferences, company grid, and a brand/process filter. Open the Generate dialog and compare fairness-first and preference-first plans.
4. **Create the conflict (1:35–2:15):** switch to Employee view for the demo single-owner employee and press What if? to apply the scripted leave on a required Sunday. Point out the `NO_COVERAGE` issue, its date, and the explanation.
5. **Resolve it (2:15–2:55):** show the ranked trained candidates and their reasons/comp-off cost. Apply a candidate and show validation updating the hard-error count.
6. **Follow the notifications (2:55–3:15):** open Notifications. Show the coverage-gap notice and, when editing a published version in the session, the affected employee/pod-lead before/after notice.
7. **Approval and publish gate (3:15–4:05):** submit the clean roster for approval. Switch to each Pod Lead role and approve the pod with a comment. Switch back to Ops Manager and publish. To demonstrate the gate, inject a hard error via a cell edit and show the exact blocking issue.
8. **Audit and export (4:05–4:35):** open Versions and audit, point out the snapshot and change log, return to the grid, and export `rosteriq-2027-01.csv`.
9. **Trade-off close (4:35–4:50):** explain that scheduling is deterministic and independently validated, while authentication, database-backed runtime state, and hosted deployment remain future work.

The demo state is session-backed. Refreshing the page resets the demo; do not describe the current approval or notification state as durable storage.
