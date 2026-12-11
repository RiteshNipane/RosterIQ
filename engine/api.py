from __future__ import annotations

from dataclasses import asdict
from typing import Any
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from .compare import compare_plans
from .demo import create_demo_data
from .generate import calculate_metrics, generate_roster
from .regenerate import regenerate
from .resolution import apply_resolution, suggest_resolutions
from .types import config_from_dict, entry_from_dict, Issue
from .validate import validate

app = FastAPI(title="RosterIQ Python Engine", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"], allow_methods=["*"], allow_headers=["*"])


class ConfigRequest(BaseModel):
    config: dict[str, Any]
    history_entries: list[dict[str, Any]] = Field(default_factory=list)


class RosterRequest(ConfigRequest):
    entries: list[dict[str, Any]] = []


class ResolutionRequest(RosterRequest):
    issue: dict[str, Any]
    candidate: dict[str, Any] | None = None


@app.get("/health")
def health() -> dict[str, str]:
    return {"name": "RosterIQ Python Engine", "status": "ok"}


@app.get("/demo")
def demo() -> dict[str, object]:
    config, brands, pods = create_demo_data()
    result = generate_roster(config)
    return {"month": config.month, "brands": brands, "pods": pods, "config": asdict(config),
            "result": {"entries": [asdict(item) for item in result["entries"]],
                       "issues": [asdict(item) for item in result["unresolved_issues"]],
                       "metrics": asdict(result["metrics"]), "trace": result["trace"]}}


@app.post("/roster/generate")
def generate(request: ConfigRequest) -> dict[str, object]:
    history = [entry_from_dict(item) for item in request.history_entries]
    result = generate_roster(config_from_dict(request.config), history_entries=history)
    return {"entries": [asdict(item) for item in result["entries"]],
            "unresolved_issues": [asdict(item) for item in result["unresolved_issues"]],
            "metrics": asdict(result["metrics"]), "trace": result["trace"]}


@app.post("/roster/validate")
def validate_roster(request: RosterRequest) -> dict[str, object]:
    history = [entry_from_dict(item) for item in request.history_entries]
    issues = validate([entry_from_dict(item) for item in request.entries], config_from_dict(request.config), history_entries=history)
    return {"issues": [asdict(issue) for issue in issues]}


@app.post("/roster/metrics")
def roster_metrics(request: RosterRequest) -> dict[str, object]:
    history = [entry_from_dict(item) for item in request.history_entries]
    metrics = calculate_metrics(
        [entry_from_dict(item) for item in request.entries],
        config_from_dict(request.config),
        history_entries=history,
    )
    return {"metrics": asdict(metrics)}


@app.post("/roster/resolve")
def resolve(request: ResolutionRequest) -> dict[str, object]:
    config = config_from_dict(request.config)
    entries = [entry_from_dict(item) for item in request.entries]
    history = [entry_from_dict(item) for item in request.history_entries]
    issue: Issue = Issue(**request.issue)
    if request.candidate:
        from .resolution import Candidate
        result = apply_resolution(Candidate(**request.candidate), issue, entries, config, history_entries=history)
        return {"entries": [asdict(item) for item in result["entries"]], "issues": [asdict(item) for item in result["issues"]]}
    return {"candidates": [asdict(item) for item in suggest_resolutions(issue, entries, config, history_entries=history)]}


@app.post("/roster/regenerate")
def regenerate_roster(request: RosterRequest) -> dict[str, object]:
    config = config_from_dict(request.config)
    entries = [entry_from_dict(item) for item in request.entries]
    history = [entry_from_dict(item) for item in request.history_entries]
    return regenerate(entries, config, history_entries=history)


@app.post("/roster/compare")
def compare(request: ConfigRequest) -> dict[str, object]:
    history = [entry_from_dict(item) for item in request.history_entries]
    return compare_plans(config_from_dict(request.config), history_entries=history)
