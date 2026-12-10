# Approach note

RosterIQ keeps the scheduling decision code in a pure Python engine. Calendar resolution, deterministic weekly-off generation, repair attempts, ranked cover suggestions, and the validator are independent of the React UI and Prisma client. The validator is called after generation and manual changes, and the publish gate checks its hard errors.

The generator fixes approved absences first, scores off days against coverage slack, preferences, and fairness, then tries bounded repair moves. A trace explains each selected off day and repair. If the rules cannot all be met, the result carries structured issues rather than hiding the conflict. The trade-off is that a greedy solver is easier to inspect than a global optimizer but can miss a feasible whole-month schedule.

The UI keeps humans responsible for leave decisions, resolution choices, locked cells, pod review, and final publication. The live app uses Auth.js Google OAuth and roster email/password accounts, with the workspace snapshot persisted in PostgreSQL. The trade-off is that workspace versions remain one JSON snapshot, and email delivery, password reset, and multi-tenant isolation are not configured.
