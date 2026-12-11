# RosterIQ v2 — Phase 0 diagnosis

## Phase 1 remeasurement

The preference KPI now measures honoured preferred weekly offs divided by eligible employee-weeks. It excludes a week only when no preferred date in that month can be scheduled as a weekly off (for example, all matching dates are fixed by approved leave, a non-working holiday, or a lock). Avoid weekdays remain separate soft rules. These results supersede the original daily-check percentages below; they are not directly comparable because the definition changed.

| Month / plan | Honoured | Eligible weeks | Preference satisfaction | Fairness | Hard errors |
|---|---:|---:|---:|---:|---:|
| January 2027 · fairness first | 14 | 43 | 33% | 64/100 | 1 |
| January 2027 · preference first | 28 | 43 | 65% | 76/100 | 0 |
| February 2027 · fairness first | 20 | 40 | 50% | 100/100 | 0 |
| February 2027 · preference first | 20 | 40 | 50% | 100/100 | 0 |

The January fairness-first plan starts the preference pass with one hard error when generated at those weights; the pass preserves that same hard-error set and does not add one. The default January seed generation still passes the existing zero-hard-error test. The bounded preference pass accepts within-week off-day moves only when they add no hard issue and keep the final fairness score within eight points of its pre-pass value. Preference-first is deterministic and is never lower than fairness-first on the seeded January comparison.

Misses remaining after the new pass are explained per employee and week. For example, January preference-first misses are mostly consecutive-day limits (7), fairness trade-offs (7), and a coverage-required date (1). The February plans each show 15 consecutive-day limits and 5 fairness trade-offs. This evidence supports both findings: the prior KPI was blurred by its daily-check definition, and the greedy generator had safe within-week moves that the new pass now finds.

## Baseline

- `npm install`: completed; 409 packages audited, with 7 reported vulnerabilities (1 moderate, 6 high). No audit fixes were applied during baseline.
- `npm test`: 42 tests passed.
- `npm run build`: passed on Next.js 15.5.29; Prisma client generation and production build completed.

## Metric definition found in the code

`calculate_metrics()` currently computes `preference_satisfaction_pct` as matching daily preference checks divided by daily preference checks. A preferred-off day matches only when its roster status is `WEEKLY_OFF`; an avoid-work day matches when the status is not `WORK`. The current seed has preferred-off days only, so its denominator is one preferred weekday occurrence per calendar week, not all 31/28 roster days. It does not exclude a fixed leave/holiday from the denominator even though that date cannot be changed into a weekly off.

## January and February evidence

### 2027-01

- Coverage: 100% · hard errors: 0 · fairness: 64/100 · current preference metric: 22% · warnings: 84 · comp-offs owed: 4.
- `calculate_metrics()` counted 45 preferred-off weekday occurrences for the seeded preference holders. The seed has no `avoid_weekdays`, so this denominator equals the preferred-off opportunities here.

Warnings by code:

| Code | Count |
|---|---|
| COMPOFF_OWED | 4 |
| LOW_SLACK | 45 |
| PREFERENCE_VIOLATED | 33 |
| UNFAIR_DISTRIBUTION | 2 |

Preference results by employee:

| ID | Employee | Preferred off | Honored / opportunities | Miss reason(s) |
|---|---|---|---|---|
| e01 | Aarav Mehta | Mon | 3/4 | GENERATOR_TRADEOFF (swap adds no hard error) (1) |
| e02 | Anaya Rao | Sun | 1/5 | GENERATOR_TRADEOFF (swap adds no hard error) (2), MAX_CONSECUTIVE_LIMIT (2) |
| e03 | Ishaan Shah | Mon | 0/4 | MAX_CONSECUTIVE_LIMIT (3), GENERATOR_TRADEOFF (swap adds no hard error) (1) |
| e04 | Diya Nair | Sun | 0/5 | GENERATOR_TRADEOFF (swap adds no hard error) (2), MAX_CONSECUTIVE_LIMIT (2), WEEKLY_OFF_ALREADY_FIXED_BY_HOLIDAY_OR_LEAVE (1) |
| e05 | Rohan Iyer | Mon | 4/4 | All opportunities honored |
| e06 | Mira Kapoor | Sun | 1/5 | GENERATOR_TRADEOFF (swap adds no hard error) (2), WEEKLY_OFF_ALREADY_FIXED_BY_HOLIDAY_OR_LEAVE (1), MAX_CONSECUTIVE_LIMIT (1) |
| e07 | Kabir Das | Mon | 0/4 | MAX_CONSECUTIVE_LIMIT (3), GENERATOR_TRADEOFF (swap adds no hard error) (1) |
| e08 | Sara Menon | Sun | 0/5 | MAX_CONSECUTIVE_LIMIT (3), COVERAGE_REQUIRED (1), GENERATOR_TRADEOFF (swap adds no hard error) (1) |
| e09 | Dev Patel | Mon | 0/4 | MAX_CONSECUTIVE_LIMIT (3), GENERATOR_TRADEOFF (swap adds no hard error) (1) |
| e10 | Nisha Sen | Sun | 1/5 | MAX_CONSECUTIVE_LIMIT (3), COVERAGE_REQUIRED (1) |

Preference results by employee and calendar week:

| ID | Employee | Week starts | Opportunity date | Honored | Reason | Evidence |
|---|---|---|---|---|---|---|
| e01 | Aarav Mehta | 2027-01-04 | 2027-01-04 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-01-10; new errors: none |
| e01 | Aarav Mehta | 2027-01-11 | 2027-01-11 | Yes | HONORED | — |
| e01 | Aarav Mehta | 2027-01-18 | 2027-01-18 | Yes | HONORED | — |
| e01 | Aarav Mehta | 2027-01-25 | 2027-01-25 | Yes | HONORED | — |
| e02 | Anaya Rao | 2026-12-28 | 2027-01-03 | Yes | HONORED | — |
| e02 | Anaya Rao | 2027-01-04 | 2027-01-10 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-01-08; new errors: none |
| e02 | Anaya Rao | 2027-01-11 | 2027-01-17 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-15; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e02 | Anaya Rao | 2027-01-18 | 2027-01-24 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-22; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e02 | Anaya Rao | 2027-01-25 | 2027-01-31 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-01-30; new errors: none |
| e03 | Ishaan Shah | 2027-01-04 | 2027-01-04 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-10; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e03 | Ishaan Shah | 2027-01-11 | 2027-01-11 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-17; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e03 | Ishaan Shah | 2027-01-18 | 2027-01-18 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-24; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e03 | Ishaan Shah | 2027-01-25 | 2027-01-25 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-01-31; new errors: none |
| e04 | Diya Nair | 2026-12-28 | 2027-01-03 | No | WEEKLY_OFF_ALREADY_FIXED_BY_HOLIDAY_OR_LEAVE | LEAVE |
| e04 | Diya Nair | 2027-01-04 | 2027-01-10 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-01-09; new errors: none |
| e04 | Diya Nair | 2027-01-11 | 2027-01-17 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-16; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e04 | Diya Nair | 2027-01-18 | 2027-01-24 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-23; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e04 | Diya Nair | 2027-01-25 | 2027-01-31 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-01-29; new errors: none |
| e05 | Rohan Iyer | 2027-01-04 | 2027-01-04 | Yes | HONORED | — |
| e05 | Rohan Iyer | 2027-01-11 | 2027-01-11 | Yes | HONORED | — |
| e05 | Rohan Iyer | 2027-01-18 | 2027-01-18 | Yes | HONORED | — |
| e05 | Rohan Iyer | 2027-01-25 | 2027-01-25 | Yes | HONORED | — |
| e06 | Mira Kapoor | 2026-12-28 | 2027-01-03 | Yes | HONORED | — |
| e06 | Mira Kapoor | 2027-01-04 | 2027-01-10 | No | WEEKLY_OFF_ALREADY_FIXED_BY_HOLIDAY_OR_LEAVE | COMPOFF |
| e06 | Mira Kapoor | 2027-01-11 | 2027-01-17 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-01-14; new errors: none |
| e06 | Mira Kapoor | 2027-01-18 | 2027-01-24 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-21; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e06 | Mira Kapoor | 2027-01-25 | 2027-01-31 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-01-28; new errors: none |
| e07 | Kabir Das | 2027-01-04 | 2027-01-04 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-10; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e07 | Kabir Das | 2027-01-11 | 2027-01-11 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-17; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e07 | Kabir Das | 2027-01-18 | 2027-01-18 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-24; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e07 | Kabir Das | 2027-01-25 | 2027-01-25 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-01-31; new errors: none |
| e08 | Sara Menon | 2026-12-28 | 2027-01-03 | No | COVERAGE_REQUIRED | WEEKLY_OFF was on 2027-01-01; new errors: NO_COVERAGE |
| e08 | Sara Menon | 2027-01-04 | 2027-01-10 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-06; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e08 | Sara Menon | 2027-01-11 | 2027-01-17 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-13; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e08 | Sara Menon | 2027-01-18 | 2027-01-24 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-20; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e08 | Sara Menon | 2027-01-25 | 2027-01-31 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-01-27; new errors: none |
| e09 | Dev Patel | 2027-01-04 | 2027-01-04 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-10; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e09 | Dev Patel | 2027-01-11 | 2027-01-11 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-17; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e09 | Dev Patel | 2027-01-18 | 2027-01-18 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-24; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e09 | Dev Patel | 2027-01-25 | 2027-01-25 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-01-31; new errors: none |
| e10 | Nisha Sen | 2026-12-28 | 2027-01-03 | No | COVERAGE_REQUIRED | WEEKLY_OFF was on 2027-01-02; new errors: NO_COVERAGE |
| e10 | Nisha Sen | 2027-01-04 | 2027-01-10 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-05; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e10 | Nisha Sen | 2027-01-11 | 2027-01-17 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-12; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e10 | Nisha Sen | 2027-01-18 | 2027-01-24 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-01-19; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e10 | Nisha Sen | 2027-01-25 | 2027-01-31 | Yes | HONORED | — |

Sunday/holiday fairness eligibility:

| ID | Employee | Pod | Eligibility | Reason |
|---|---|---|---|---|
| e01 | Aarav Mehta | pod1 | Eligible | Required Sunday/holiday coverage: p01-cs |
| e02 | Anaya Rao | pod1 | Eligible | Required Sunday/holiday coverage: p02-cs, p02-ret |
| e03 | Ishaan Shah | pod1 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e04 | Diya Nair | pod1 | Eligible | Required Sunday/holiday coverage: p04-ret |
| e05 | Rohan Iyer | pod1 | Eligible | Required Sunday/holiday coverage: p05-cs |
| e06 | Mira Kapoor | pod1 | Eligible | Required Sunday/holiday coverage: p06-ret |
| e07 | Kabir Das | pod1 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e08 | Sara Menon | pod1 | Eligible | Required Sunday/holiday coverage: p08-cs, p08-ret |
| e09 | Dev Patel | pod1 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e10 | Nisha Sen | pod2 | Eligible | Required Sunday/holiday coverage: p10-ret |
| e11 | Arjun Bose | pod2 | Eligible | Required Sunday/holiday coverage: p11-cs |
| e12 | Tara Kulkarni | pod2 | Eligible | Required Sunday/holiday coverage: p12-ret |
| e13 | Neil Thomas | pod2 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e14 | Aditi Jain | pod2 | Eligible | Required Sunday/holiday coverage: p14-cs, p14-ret |
| e15 | Veer Sethi | pod2 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e16 | Leela Roy | pod2 | Eligible | Required Sunday/holiday coverage: p16-ret |
| e17 | Karan Pillai | pod2 | Eligible | Required Sunday/holiday coverage: p17-cs |
| e18 | Ira Dutta | pod2 | Eligible | Required Sunday/holiday coverage: p18-ret |
| e19 | Adil Khan | pod3 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e20 | Maya Reddy | pod3 | Eligible | Required Sunday/holiday coverage: p20-cs, p20-ret |
| e21 | Riya Sharma | pod3 | Eligible | Required Sunday/holiday coverage: p25-cs |
| e22 | Sahil Verma | pod3 | Eligible | Required Sunday/holiday coverage: p25-cs |
| e23 | Kavya Joshi | pod3 | Eligible | Required Sunday/holiday coverage: p25-cs |
| e24 | Rehan Ali | pod3 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e25 | Meera Ghosh | pod3 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e26 | Vikram Rao | pod3 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e27 | Ishita Paul | pod3 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e28 | Om Malhotra | pod4 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e29 | Zoya Fernandes | pod4 | Eligible | Required Sunday/holiday coverage: p24-cs |
| e30 | Krish Bhat | pod4 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e31 | Sana Qureshi | pod4 | Eligible | Required Sunday/holiday coverage: p01-cs, p04-ret, p05-cs, p08-ret, p12-ret, p16-ret, p17-cs, p20-ret |
| e32 | Ankit Rao | pod4 | Eligible | Required Sunday/holiday coverage: p04-ret, p05-cs, p08-ret, p12-ret, p16-ret, p17-cs, p20-ret |
| e33 | Pooja Nambiar | pod4 | Eligible | Required Sunday/holiday coverage: p02-cs, p14-cs |
| e34 | Rahul Arora | pod4 | Eligible | Required Sunday/holiday coverage: p02-cs, p14-cs |
| e35 | Nitin Desai | pod4 | Eligible | Required Sunday/holiday coverage: p02-ret, p06-ret, p10-ret, p11-cs, p14-ret, p18-ret |
| e36 | Priya Kulkarni | pod4 | Eligible | Required Sunday/holiday coverage: p02-ret, p06-ret, p10-ret, p11-cs, p14-ret, p18-ret |
| e37 | Aman Sethi | pod4 | Eligible | Required Sunday/holiday coverage: p08-cs, p20-cs, p24-cs |
| e38 | Rhea Kapoor | pod4 | Eligible | Required Sunday/holiday coverage: p08-cs, p17-cs, p20-cs, p24-cs |

Plan comparison (current weights):

| Plan | Coverage | Hard errors | Fairness | Preference satisfaction | Warnings |
|---|---|---|---|---|---|
| Fairness first | 100 | 1 | 64 | 16 | 86 |
| Preference first | 100 | 0 | 76 | 24 | 84 |

### 2027-02

- Coverage: 100% · hard errors: 0 · fairness: 100/100 · current preference metric: 20% · warnings: 72 · comp-offs owed: 0.
- `calculate_metrics()` counted 40 preferred-off weekday occurrences for the seeded preference holders. The seed has no `avoid_weekdays`, so this denominator equals the preferred-off opportunities here.

Warnings by code:

| Code | Count |
|---|---|
| LOW_SLACK | 40 |
| PREFERENCE_VIOLATED | 32 |

Preference results by employee:

| ID | Employee | Preferred off | Honored / opportunities | Miss reason(s) |
|---|---|---|---|---|
| e01 | Aarav Mehta | Mon | 4/4 | All opportunities honored |
| e02 | Anaya Rao | Sun | 0/4 | MAX_CONSECUTIVE_LIMIT (3), FAIRNESS_TRADEOFF (1) |
| e03 | Ishaan Shah | Mon | 0/4 | MAX_CONSECUTIVE_LIMIT (3), GENERATOR_TRADEOFF (swap adds no hard error) (1) |
| e04 | Diya Nair | Sun | 0/4 | MAX_CONSECUTIVE_LIMIT (3), FAIRNESS_TRADEOFF (1) |
| e05 | Rohan Iyer | Mon | 4/4 | All opportunities honored |
| e06 | Mira Kapoor | Sun | 0/4 | MAX_CONSECUTIVE_LIMIT (3), FAIRNESS_TRADEOFF (1) |
| e07 | Kabir Das | Mon | 0/4 | MAX_CONSECUTIVE_LIMIT (3), GENERATOR_TRADEOFF (swap adds no hard error) (1) |
| e08 | Sara Menon | Sun | 0/4 | MAX_CONSECUTIVE_LIMIT (3), FAIRNESS_TRADEOFF (1) |
| e09 | Dev Patel | Mon | 0/4 | MAX_CONSECUTIVE_LIMIT (3), GENERATOR_TRADEOFF (swap adds no hard error) (1) |
| e10 | Nisha Sen | Sun | 0/4 | MAX_CONSECUTIVE_LIMIT (3), FAIRNESS_TRADEOFF (1) |

Preference results by employee and calendar week:

| ID | Employee | Week starts | Opportunity date | Honored | Reason | Evidence |
|---|---|---|---|---|---|---|
| e01 | Aarav Mehta | 2027-02-01 | 2027-02-01 | Yes | HONORED | — |
| e01 | Aarav Mehta | 2027-02-08 | 2027-02-08 | Yes | HONORED | — |
| e01 | Aarav Mehta | 2027-02-15 | 2027-02-15 | Yes | HONORED | — |
| e01 | Aarav Mehta | 2027-02-22 | 2027-02-22 | Yes | HONORED | — |
| e02 | Anaya Rao | 2027-02-01 | 2027-02-07 | No | FAIRNESS_TRADEOFF | WEEKLY_OFF was on 2027-02-06; new errors: none |
| e02 | Anaya Rao | 2027-02-08 | 2027-02-14 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-13; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e02 | Anaya Rao | 2027-02-15 | 2027-02-21 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-20; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e02 | Anaya Rao | 2027-02-22 | 2027-02-28 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-27; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e03 | Ishaan Shah | 2027-02-01 | 2027-02-01 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-07; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e03 | Ishaan Shah | 2027-02-08 | 2027-02-08 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-14; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e03 | Ishaan Shah | 2027-02-15 | 2027-02-15 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-21; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e03 | Ishaan Shah | 2027-02-22 | 2027-02-22 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-02-28; new errors: none |
| e04 | Diya Nair | 2027-02-01 | 2027-02-07 | No | FAIRNESS_TRADEOFF | WEEKLY_OFF was on 2027-02-05; new errors: none |
| e04 | Diya Nair | 2027-02-08 | 2027-02-14 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-12; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e04 | Diya Nair | 2027-02-15 | 2027-02-21 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-19; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e04 | Diya Nair | 2027-02-22 | 2027-02-28 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-26; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e05 | Rohan Iyer | 2027-02-01 | 2027-02-01 | Yes | HONORED | — |
| e05 | Rohan Iyer | 2027-02-08 | 2027-02-08 | Yes | HONORED | — |
| e05 | Rohan Iyer | 2027-02-15 | 2027-02-15 | Yes | HONORED | — |
| e05 | Rohan Iyer | 2027-02-22 | 2027-02-22 | Yes | HONORED | — |
| e06 | Mira Kapoor | 2027-02-01 | 2027-02-07 | No | FAIRNESS_TRADEOFF | WEEKLY_OFF was on 2027-02-04; new errors: none |
| e06 | Mira Kapoor | 2027-02-08 | 2027-02-14 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-11; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e06 | Mira Kapoor | 2027-02-15 | 2027-02-21 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-18; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e06 | Mira Kapoor | 2027-02-22 | 2027-02-28 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-25; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e07 | Kabir Das | 2027-02-01 | 2027-02-01 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-07; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e07 | Kabir Das | 2027-02-08 | 2027-02-08 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-14; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e07 | Kabir Das | 2027-02-15 | 2027-02-15 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-21; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e07 | Kabir Das | 2027-02-22 | 2027-02-22 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-02-28; new errors: none |
| e08 | Sara Menon | 2027-02-01 | 2027-02-07 | No | FAIRNESS_TRADEOFF | WEEKLY_OFF was on 2027-02-03; new errors: none |
| e08 | Sara Menon | 2027-02-08 | 2027-02-14 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-10; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e08 | Sara Menon | 2027-02-15 | 2027-02-21 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-17; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e08 | Sara Menon | 2027-02-22 | 2027-02-28 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-24; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e09 | Dev Patel | 2027-02-01 | 2027-02-01 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-07; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e09 | Dev Patel | 2027-02-08 | 2027-02-08 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-14; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e09 | Dev Patel | 2027-02-15 | 2027-02-15 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-21; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e09 | Dev Patel | 2027-02-22 | 2027-02-22 | No | GENERATOR_TRADEOFF (swap adds no hard error) | WEEKLY_OFF was on 2027-02-28; new errors: none |
| e10 | Nisha Sen | 2027-02-01 | 2027-02-07 | No | FAIRNESS_TRADEOFF | WEEKLY_OFF was on 2027-02-02; new errors: none |
| e10 | Nisha Sen | 2027-02-08 | 2027-02-14 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-09; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e10 | Nisha Sen | 2027-02-15 | 2027-02-21 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-16; new errors: MAX_CONSECUTIVE_EXCEEDED |
| e10 | Nisha Sen | 2027-02-22 | 2027-02-28 | No | MAX_CONSECUTIVE_LIMIT | WEEKLY_OFF was on 2027-02-23; new errors: MAX_CONSECUTIVE_EXCEEDED |

Sunday/holiday fairness eligibility:

| ID | Employee | Pod | Eligibility | Reason |
|---|---|---|---|---|
| e01 | Aarav Mehta | pod1 | Eligible | Required Sunday/holiday coverage: p01-cs |
| e02 | Anaya Rao | pod1 | Eligible | Required Sunday/holiday coverage: p02-cs, p02-ret |
| e03 | Ishaan Shah | pod1 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e04 | Diya Nair | pod1 | Eligible | Required Sunday/holiday coverage: p04-ret |
| e05 | Rohan Iyer | pod1 | Eligible | Required Sunday/holiday coverage: p05-cs |
| e06 | Mira Kapoor | pod1 | Eligible | Required Sunday/holiday coverage: p06-ret |
| e07 | Kabir Das | pod1 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e08 | Sara Menon | pod1 | Eligible | Required Sunday/holiday coverage: p08-cs, p08-ret |
| e09 | Dev Patel | pod1 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e10 | Nisha Sen | pod2 | Eligible | Required Sunday/holiday coverage: p10-ret |
| e11 | Arjun Bose | pod2 | Eligible | Required Sunday/holiday coverage: p11-cs |
| e12 | Tara Kulkarni | pod2 | Eligible | Required Sunday/holiday coverage: p12-ret |
| e13 | Neil Thomas | pod2 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e14 | Aditi Jain | pod2 | Eligible | Required Sunday/holiday coverage: p14-cs, p14-ret |
| e15 | Veer Sethi | pod2 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e16 | Leela Roy | pod2 | Eligible | Required Sunday/holiday coverage: p16-ret |
| e17 | Karan Pillai | pod2 | Eligible | Required Sunday/holiday coverage: p17-cs |
| e18 | Ira Dutta | pod2 | Eligible | Required Sunday/holiday coverage: p18-ret |
| e19 | Adil Khan | pod3 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e20 | Maya Reddy | pod3 | Eligible | Required Sunday/holiday coverage: p20-cs, p20-ret |
| e21 | Riya Sharma | pod3 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e22 | Sahil Verma | pod3 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e23 | Kavya Joshi | pod3 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e24 | Rehan Ali | pod3 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e25 | Meera Ghosh | pod3 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e26 | Vikram Rao | pod3 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e27 | Ishita Paul | pod3 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e28 | Om Malhotra | pod4 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e29 | Zoya Fernandes | pod4 | Eligible | Required Sunday/holiday coverage: p24-cs |
| e30 | Krish Bhat | pod4 | Not eligible | No assigned process requires work on a Sunday or applicable holiday this month. |
| e31 | Sana Qureshi | pod4 | Eligible | Required Sunday/holiday coverage: p01-cs, p04-ret, p05-cs, p08-ret, p12-ret, p16-ret, p17-cs, p20-ret |
| e32 | Ankit Rao | pod4 | Eligible | Required Sunday/holiday coverage: p04-ret, p05-cs, p08-ret, p12-ret, p16-ret, p17-cs, p20-ret |
| e33 | Pooja Nambiar | pod4 | Eligible | Required Sunday/holiday coverage: p02-cs, p14-cs |
| e34 | Rahul Arora | pod4 | Eligible | Required Sunday/holiday coverage: p02-cs, p14-cs |
| e35 | Nitin Desai | pod4 | Eligible | Required Sunday/holiday coverage: p02-ret, p06-ret, p10-ret, p11-cs, p14-ret, p18-ret |
| e36 | Priya Kulkarni | pod4 | Eligible | Required Sunday/holiday coverage: p02-ret, p06-ret, p10-ret, p11-cs, p14-ret, p18-ret |
| e37 | Aman Sethi | pod4 | Eligible | Required Sunday/holiday coverage: p08-cs, p20-cs, p24-cs |
| e38 | Rhea Kapoor | pod4 | Eligible | Required Sunday/holiday coverage: p08-cs, p17-cs, p20-cs, p24-cs |

Plan comparison (current weights):

| Plan | Coverage | Hard errors | Fairness | Preference satisfaction | Warnings |
|---|---|---|---|---|---|
| Fairness first | 100 | 0 | 100 | 10 | 76 |
| Preference first | 100 | 0 | 100 | 20 | 72 |

## Verdict

**Initial verdict: (a), a generator weakness, with a secondary metric-definition caveat.** The current seed expresses one preferred off weekday for ten employees, with no avoid-day preferences; it does not create an obvious structural conflict by itself. The daily preferred-off opportunity denominator is appropriate for this seed, but fixed leave/holiday occurrences are currently counted as misses, and the generic `PREFERENCE_VIOLATED` explanation does not explain the actual blocker. The week-swap analysis above distinguishes mandatory coverage/other hard-rule blocks from swaps that add no hard error; the latter are evidence that the weighted greedy/local choice left feasible preference wins unused.

January and February seed metrics reproduce as 22% / 20% preference satisfaction. Under the existing comparison weights, fairness-first vs preference-first are 16% / 24% in January and 10% / 20% in February. Phase 1 will use these results as the baseline and must not weaken coverage or fairness limits.

## Reproduction

The tables were generated from `create_demo_data()`, `generate_roster()`, `validate()`, `calculate_metrics()`, and `compare_plans()` with no database access or seed edits. January uses the seeded month; February changes only `config.month` to `2027-02`.
