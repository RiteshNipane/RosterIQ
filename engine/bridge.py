from __future__ import annotations

import json
import base64
import sys
from dataclasses import asdict, is_dataclass, replace
from typing import Any

from .cli import demo_json
from .demo import create_demo_data
from .compare import compare_plans
from .generate import calculate_metrics, generate_roster
from .exports import export_roster_csv, export_roster_xlsx
from .regenerate import regenerate
from .resolution import Candidate, apply_resolution, suggest_resolutions
from .scenarios import absence_impact, evaluate_brand_capacity, find_scenarios, preview_absence
from .validate import EngineIndex, effective_working_by_day
from .types import Issue, config_from_dict, entry_from_dict
from .validate import validate
from .workflow import can_publish, notify, publish_blockers


def _plain(value: Any) -> Any:
    if is_dataclass(value):
        return asdict(value)
    if isinstance(value, list):
        return [_plain(item) for item in value]
    if isinstance(value, dict):
        return {key: _plain(item) for key, item in value.items()}
    return value


def _issue(data: dict[str, Any]) -> Issue:
    return Issue(
        code=data["code"],
        severity=data["severity"],
        date=data["date"],
        message=data["message"],
        why=data["why"],
        suggestions=list(data.get("suggestions") or []),
        employee_id=data.get("employee_id"),
        brand_id=data.get("brand_id"),
        process_id=data.get("process_id"),
    )


def _candidate(data: dict[str, Any]) -> Candidate:
    return Candidate(
        employee_id=data["employee_id"],
        employee_name=data["employee_name"],
        score=int(data["score"]),
        reasons=list(data.get("reasons") or []),
        costs_comp_off=bool(data.get("costs_comp_off")),
        action=data.get("action") or "ASSIGN_WORK",
    )


def run(payload: dict[str, Any]) -> dict[str, Any]:
    op = str(payload.get("op") or "")
    history = [entry_from_dict(row) for row in payload.get("history_entries", [])]
    if op == "demo":
        return demo_json(str(payload["month"]) if payload.get("month") else None)
    if op == "month_preview":
        month = str(payload["month"])
        config = config_from_dict(payload["config"])
        canonical_config, _brands, _pods = create_demo_data(month)
        next_config = replace(
            config,
            month=month,
            coverage_rules=[
                rule for rule in config.coverage_rules
                if not rule.date_from and not rule.date_to
            ] + [
                rule for rule in canonical_config.coverage_rules
                if rule.date_from or rule.date_to
            ],
            holidays=canonical_config.holidays,
            leaves=canonical_config.leaves,
        )
        generated = generate_roster(
            next_config,
            history_entries=history,
            preference_weight=float(payload.get("preference_weight", 1)),
            fairness_weight=float(payload.get("fairness_weight", 1)),
        )
        return {
            "config": _plain(next_config),
            "entries": _plain(generated["entries"]),
            "unresolved_issues": _plain(generated["unresolved_issues"]),
            "metrics": _plain(generated["metrics"]),
            "trace": generated["trace"],
            "demo_gap": _plain(find_scenarios(next_config, generated["entries"])["single_owner_sunday"]),
        }
    if op == "generate":
        return _plain(generate_roster(
            config_from_dict(payload["config"]),
            preference_weight=float(payload.get("preference_weight", 1)),
            fairness_weight=float(payload.get("fairness_weight", 1)),
            history_entries=history,
        ))
    if op == "metrics":
        config = config_from_dict(payload["config"])
        entries = [entry_from_dict(row) for row in payload.get("entries", [])]
        return {"metrics": _plain(calculate_metrics(entries, config, history_entries=history))}
    if op == "coverage":
        config = config_from_dict(payload["config"])
        entries = [entry_from_dict(row) for row in payload.get("entries", [])]
        idx = EngineIndex(config, history)
        coverage = []
        for day in idx.dates:
            effective, _ = effective_working_by_day(entries, idx, day)
            for process in idx.active_processes:
                working_ids = sorted(effective[process.id])
                coverage.append({
                    "process_id": process.id,
                    "date": day,
                    "required_staff": idx.req_cache[(process.id, day)],
                    "working_staff": len(working_ids),
                    "working_employee_ids": working_ids,
                })
        return {"coverage": coverage}
    if op == "validate":
        config = config_from_dict(payload["config"])
        entries = [entry_from_dict(row) for row in payload.get("entries", [])]
        return {"issues": _plain(validate(entries, config, history_entries=history))}
    if op == "resolve":
        config = config_from_dict(payload["config"])
        entries = [entry_from_dict(row) for row in payload.get("entries", [])]
        return {"candidates": _plain(suggest_resolutions(_issue(payload["issue"]), entries, config, history_entries=history))}
    if op == "scenario_options":
        config = config_from_dict(payload["config"])
        entries = [entry_from_dict(row) for row in payload.get("entries", [])]
        return {"scenarios": _plain(find_scenarios(config, entries))}
    if op == "scenario_preview":
        config = config_from_dict(payload["config"])
        entries = [entry_from_dict(row) for row in payload.get("entries", [])]
        return _plain(preview_absence(entries, config, str(payload["employee_id"]), str(payload["date"]), history_entries=history))
    if op == "brand_capacity":
        config = config_from_dict(payload["config"])
        entries = [entry_from_dict(row) for row in payload.get("entries", [])]
        return _plain(evaluate_brand_capacity(entries, config, str(payload["brand_id"]), str(payload["employee_id"]), str(payload["date"])))
    if op == "absence_impact":
        config = config_from_dict(payload["config"])
        entries = [entry_from_dict(row) for row in payload.get("entries", [])]
        return {"impact": _plain(absence_impact(entries, config, str(payload["employee_id"]), str(payload["date"]), history_entries=history)) }
    if op == "apply":
        config = config_from_dict(payload["config"])
        entries = [entry_from_dict(row) for row in payload.get("entries", [])]
        return _plain(apply_resolution(_candidate(payload["candidate"]), _issue(payload["issue"]), entries, config, history_entries=history))
    if op == "regenerate":
        config = config_from_dict(payload["config"])
        entries = [entry_from_dict(row) for row in payload.get("entries", [])]
        return _plain(regenerate(entries, config, employee_ids=payload.get("employee_ids"), dates=payload.get("dates"), history_entries=history))
    if op == "compare":
        return _plain(compare_plans(config_from_dict(payload["config"]), history_entries=history))
    if op == "notify":
        return {"notices": notify(str(payload.get("event")), dict(payload.get("payload") or {}))}
    if op in {"export_csv", "export_xlsx"}:
        config = config_from_dict(payload["config"])
        entries = [entry_from_dict(row) for row in payload.get("entries", [])]
        issues = [_issue(row) for row in payload.get("issues", [])]
        pods = payload.get("pods", [])
        brands = payload.get("brands", [])
        if op == "export_csv":
            return {"csv": export_roster_csv(config, entries, issues, pods, brands)}
        workbook = export_roster_xlsx(config, entries, issues, pods, brands)
        return {"xlsx_base64": base64.b64encode(workbook).decode("ascii")}
    if op == "publish_gate":
        issues = [_issue(row) for row in payload.get("issues", [])]
        blockers = publish_blockers(issues)
        return {"allowed": can_publish(issues), "blockers": _plain(blockers)}
    raise ValueError(f"Unknown engine operation: {op}")


def main() -> None:
    payload = json.load(sys.stdin)
    try:
        json.dump(run(payload), sys.stdout)
    except (KeyError, TypeError, ValueError) as error:
        json.dump({"error": str(error)}, sys.stdout)
        raise SystemExit(1) from error


if __name__ == "__main__":
    main()
