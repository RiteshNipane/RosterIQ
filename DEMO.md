# RosterIQ demo script (3–5 minutes)

The narrated walkthrough with a three-second intro is available as a [direct MP4 download (3:43)](https://github.com/RiteshNipane/RosterIQ/raw/refs/heads/master/docs/demo.mp4?download=1). The captions remain on screen while an English voiceover reads them aloud.

## Before recording

1. Run `npm install` if dependencies are not installed.
2. Open the [live app](https://roster-iq-ten.vercel.app/) or run `npm run dev` and open `http://localhost:3000`.
3. Sign in at `/login` with one of the demo roster email/password accounts listed in the README. The Ops Manager account can edit and publish; each Pod Lead can review their pod.
4. Confirm the January 2027 draft loads with 100% coverage and zero hard errors; show the Roster status mix chart and its counts.

## Walkthrough

1. **Problem and promise (0:00–0:20):** explain that 38 people cover 25 brands with different process calendars. Introduce RosterIQ: every generated roster is checked before it can be published.
2. **Setup (0:20–0:55):** open Team setup. Show an ALL_365 single-owner brand, the shared NDR process, a coverage rule, and the approved leaves. Mention the difference between an operating calendar and a person's weekly off.
3. **Generate and inspect (0:55–1:35):** return to the roster workspace. Show coverage, fairness, preferences, company grid, and a brand/process filter. Open the Generate dialog and compare fairness-first and preference-first plans.
4. **Preview the absence (1:35–2:15):** in the What-if panel, choose **Single-owner Sunday leave**. The date is selected from the generated January roster (currently Sunday 10 January 2027). Point out the one primary-owner gap and explain that the assigned floater currently keeps the required count covered; the preview is read-only until **Apply and revalidate** is pressed.
5. **Resolve it (2:15–2:55):** show the ranked trained candidates and their reasons/comp-off cost. Apply a candidate and show validation updating the hard-error count.
6. **Follow the notifications (2:55–3:15):** open Notifications. Show the coverage-gap notice and the affected employee/pod-lead before/after notice for a published roster change.
7. **Approval and publish gate (3:15–4:05):** submit the clean roster for approval. Sign in with each Pod Lead demo account and approve its pod with a comment. Sign back in as Ops Manager and publish. To demonstrate the gate, inject a hard error via a cell edit and show the exact blocking issue.
8. **Audit and export (4:05–4:35):** open Versions and audit, point out the snapshot and change log, return to the grid, and export `rosteriq-2027-01.csv`.
9. **Trade-off close (4:35–4:50):** explain that scheduling is deterministic and independently validated, while the live workspace is stored as a single database snapshot. Password reset, external email delivery, and multi-tenant isolation remain future work.

The demo's roster workspace and account credentials persist in PostgreSQL. Keep the Ops Manager demo password private because it can edit and publish the shared live roster.
