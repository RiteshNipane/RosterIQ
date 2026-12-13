from __future__ import annotations

import json
from dataclasses import asdict
from .demo import create_demo_data
from .generate import generate_roster
from .scenarios import find_scenarios


def demo_json(month: str | None = None) -> dict[str, object]:
    config, brands, pods = create_demo_data(month) if month else create_demo_data()
    generated = generate_roster(config)
    demo_gap = find_scenarios(config, generated["entries"])["single_owner_sunday"]
    return {
        "month": config.month,
        "brands": brands,
        "pods": pods,
        "config": asdict(config),
        "demo_gap": demo_gap,
        "generated": {
            "entries": [asdict(entry) for entry in generated["entries"]],
            "issues": [asdict(issue) for issue in generated["unresolved_issues"]],
            "metrics": asdict(generated["metrics"]),
            "trace": generated["trace"],
        },
    }


if __name__ == "__main__":
    print(json.dumps(demo_json(), separators=(",", ":")))
