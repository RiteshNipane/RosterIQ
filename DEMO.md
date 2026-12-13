# RosterIQ v2 narrated demo (4:22)

[Open the demo in GitHub's video player](https://github.com/RiteshNipane/RosterIQ/blob/master/docs/demo-v2.mp4) · [Download the MP4](https://raw.githubusercontent.com/RiteshNipane/RosterIQ/master/docs/demo-v2.mp4) · [English captions (SRT)](docs/demo-v2.en.srt)

The 1920×1080 MP4 has a three-second title card, 26 captioned scenes, and an English voiceover that reads the captions. It is a montage of genuine captures from the local demo interface, not a continuous screen recording; no production roster changes are part of the recording.

## Reviewer quick path

1. Sign in as an Ops Manager. A Google account in `REVIEWER_EMAILS` opens a private sandbox; an account in `OWNER_EMAILS` opens the shared baseline. Open **Roster workspace**.
2. Review the January KPIs and the **Why preferences are N%** explanation.
3. Inspect **Single-owner Sunday leave**, apply and revalidate it, and check the affected notices.
4. Compare the three-employee and multi-brand capacity previews.
5. Inject the demo error, confirm the publish gate is blocked, resolve and revalidate it, then submit, approve all pods, and publish.
6. Review notifications and export the roster CSV.

## Timed walkthrough and narration

### 0:00–0:19 — Intro and promise

**Screen:** Three-second RosterIQ title card, then the workspace and product context.

**Voiceover/captions:** “RosterIQ. A single missed shift can uncover a customer queue, and a spreadsheet rarely shows the full risk. RosterIQ connects employees, pods, processes, operating calendars, and minimum staffing before managers approve the roster.”

### 0:19–0:45 — Seed and operating rules

**Screen:** Seed summary, operating calendars, minimum coverage, and Aurum Beauty's role-specific team.

**Voiceover/captions:** “The seed includes 38 employees, four pods, 25 brands, and 51 processes. Each process has its own operating calendar and coverage minimum. Aster Home support runs every day; other queues close on Sundays or holidays. Aurum Beauty has three role-specific employees and a higher Monday NDR minimum.”

### 0:45–1:28 — Generate, preferences, and insights

**Screen:** January KPIs; preference outcomes; coverage heatmap; slack timeline; fairness view.

**Voiceover/captions:** “Generate January and review coverage, hard errors, fairness, and preference satisfaction together. The KPI row makes trade-offs visible. Preference satisfaction is honoured preferred weekly offs divided by eligible preferred-off weeks. Coverage is mandatory; preferences are soft. The heatmap distinguishes met, at-minimum, gap, and not-required process-days. The slack timeline highlights dates with no spare staffing. The fairness view compares eligible Sunday and holiday duty inside each pod. Employees whose processes close on those days are listed separately.”

### 1:28–1:59 — Single-owner Sunday absence

**Screen:** January 10 scenario, read-only capacity preview, then applied and revalidated outcome.

**Voiceover/captions:** “On Sunday, January tenth, Aarav is the primary owner of Aster Home's 365-day customer support process. The read-only preview checks coverage after the absence. Sana Qureshi is trained backup, leaving one working assignee for the one-person minimum. Apply and revalidate changes the local demo roster only. The validator returns to zero hard errors, and the before-and-after change remains reviewable.”

### 1:59–2:47 — Brand capacity and blast radius

**Screen:** Aurum Beauty's three-person Monday check; Riya Sharma's multi-brand absence; affected processes and ranked candidates.

**Voiceover/captions:** “Aurum Beauty's Monday check starts with three employees in separate roles. Its NDR minimum rises to two on Mondays. The selected absence leaves two working on NDR, so the remaining assigned staff can meet the requirement. For Riya Sharma on January twentieth, the blast-radius table checks every assigned process, not only the first brand. Aurum Beauty stays covered. True North Gear needs three during its sale week and has only two after the absence, so the validator flags the gap. The ranked candidate list names trained staff with allocation headroom. This preview does not change the roster until a manager applies a choice.”

### 2:47–3:30 — Publish gate, resolution, and review

**Screen:** Inject one demo-only hard error; show blocked submission; resolve and revalidate; submit; record demo approvals.

**Voiceover/captions:** “The demo-only action creates exactly one hard coverage error on a process-day at minimum. Submission and publishing stay blocked with the specific issue listed. The issue panel explains the trade-off and ranks available cover. The weekly-off swap assigns Rahul Arora, costs one comp-off, and clears the error. The clean draft is submitted to pod leads. In demo mode, quick approvals are recorded as an Ops Manager override, never as a pod lead impersonation.”

### 3:30–3:52 — All-pod approval, versioning, and notices

**Screen:** Four approvals and final gate; published change forks a new draft; notification centre.

**Voiceover/captions:** “All four pods have approved. The final gate rechecks the Python validator before enabling Publish. After publication, a cell edit forks version one into a new draft version two and resets the approvals for review. The notification centre shows event types, unread state, and links to the related roster or issue. Published-cell notices target only changed employees and their pod leads.”

### 3:52–4:22 — Export, diff, and trade-offs

**Screen:** CSV and Excel controls, before-and-after change view, closing summary.

**Voiceover/captions:** “CSV and Excel export controls are available in the workspace. The roster and issue records stay reviewable before a download. The before-and-after view makes changed cells explicit. Tests verify that published edits notify the exact affected recipient set. The engine is deterministic and greedy, not a global optimizer. Warnings remain visible, and people own the final publish decision.”

## Recording notes

- January is the seeded month. The first qualifying Sunday is selected from the generated roster; with the current seed it is 10 January 2027.
- Reviewer walkthrough changes remain in that reviewer's private sandbox; use **Reset my sandbox** to copy a fresh baseline before another walkthrough.
- Use an owner account only when explicitly demonstrating the shared baseline reset. Owner reset also clears shared leaves, notifications, and approvals while preserving accounts and login history.
- January and February 2027 have seeded holidays and leaves. Other months are previews without seeded constraints; coverage health is not certified there.
- Capacity previews are read-only. Roster state changes only after **Apply and revalidate** or another explicit manager action.
- The test error and quick pod approvals exist only when `DEMO_MODE=true`. The override is explicitly logged as “approved by Ops Manager (demo override)”.
- The four required 2D Insights views are included. The optional 3D coverage terrain was intentionally dropped.
