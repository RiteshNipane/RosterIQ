from __future__ import annotations

from .generate import generate_roster
from .types import EngineConfig, RosterEntry


def compare_plans(config: EngineConfig, *, history_entries: list[RosterEntry] | None = None) -> dict[str, object]:
    fairness = generate_roster(config, preference_weight=0.5, fairness_weight=2, history_entries=history_entries)
    preference = generate_roster(config, preference_weight=2, fairness_weight=0.5, history_entries=history_entries)
    fairness_metrics = fairness["metrics"]
    preference_metrics = preference["metrics"]
    fairness_score = fairness_metrics.error_count * 10000 + (100 - fairness_metrics.coverage_pct) * 100 + (100 - fairness_metrics.fairness_score) + (100 - fairness_metrics.preference_satisfaction_pct)
    preference_score = preference_metrics.error_count * 10000 + (100 - preference_metrics.coverage_pct) * 100 + (100 - preference_metrics.fairness_score) + (100 - preference_metrics.preference_satisfaction_pct)
    winner = "FAIRNESS_FIRST" if fairness_score < preference_score else "PREFERENCE_FIRST" if preference_score < fairness_score else "TIE"
    return {"fairness_first": fairness, "preference_first": preference, "winner": winner}
