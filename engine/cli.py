from __future__ import annotations

import json
from dataclasses import asdict
from .demo import DEMO_GAP, create_demo_data
from .generate import generate_roster


def demo_json() -> dict[str, object]:
    config, brands, pods = create_demo_data()
    generated = generate_roster(config)
    return {
        "month": config.month,
        "brands": brands,
        "pods": pods,
        "config": asdict(config),
        "demo_gap": DEMO_GAP,
        "generated": {
            "entries": [asdict(entry) for entry in generated["entries"]],
            "issues": [asdict(issue) for issue in generated["unresolved_issues"]],
            "metrics": asdict(generated["metrics"]),
            "trace": generated["trace"],
        },
    }


if __name__ == "__main__":
    print(json.dumps(demo_json(), separators=(",", ":")))
