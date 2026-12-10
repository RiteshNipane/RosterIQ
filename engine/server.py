from __future__ import annotations

import json
import hmac
import os
from dataclasses import asdict, is_dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from .cli import demo_json
from .bridge import run as run_bridge
from .compare import compare_plans
from .generate import generate_roster
from .regenerate import regenerate
from .resolution import Candidate, apply_resolution, suggest_resolutions
from .types import Issue, config_from_dict, entry_from_dict
from .validate import validate


def _plain(value: Any) -> Any:
    if is_dataclass(value):
        return asdict(value)
    if isinstance(value, list):
        return [_plain(item) for item in value]
    if isinstance(value, dict):
        return {key: _plain(item) for key, item in value.items()}
    return value


class Handler(BaseHTTPRequestHandler):
    def _authorized(self) -> bool:
        expected = os.environ.get("ROSTERIQ_ENGINE_API_KEY", "")
        if not expected:
            return True
        supplied = self.headers.get("Authorization", "")
        return hmac.compare_digest(supplied, f"Bearer {expected}")

    def _send(self, status: int, payload: object) -> None:
        body = json.dumps(_plain(payload), separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "http://localhost:3000")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self._send(204, {})

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send(200, {"name": "RosterIQ Python Engine", "status": "ok"})
        elif self.path == "/demo":
            self._send(200, demo_json())
        else:
            self._send(404, {"error": "Route not found."})

    def do_POST(self) -> None:
        try:
            if not self._authorized():
                self._send(401, {"error": "Unauthorized."})
                return
            length = int(self.headers.get("Content-Length", "0"))
            if length > 5_000_000:
                self._send(413, {"error": "Request exceeds the 5 MB limit."})
                return
            payload = json.loads(self.rfile.read(length))
            if self.path == "/bridge":
                self._send(200, run_bridge(payload))
                return
            config = config_from_dict(payload["config"])
            entries = [entry_from_dict(row) for row in payload.get("entries", [])]
            history = [entry_from_dict(row) for row in payload.get("history_entries", [])]
            if self.path == "/roster/generate":
                self._send(200, generate_roster(config, history_entries=history))
            elif self.path == "/roster/validate":
                self._send(200, {"issues": validate(entries, config, history_entries=history)})
            elif self.path == "/roster/regenerate":
                self._send(200, regenerate(entries, config, employee_ids=payload.get("employee_ids"), dates=payload.get("dates"), history_entries=history))
            elif self.path == "/roster/compare":
                self._send(200, compare_plans(config, history_entries=history))
            elif self.path == "/roster/resolve":
                issue = Issue(**payload["issue"])
                if payload.get("candidate"):
                    result = apply_resolution(Candidate(**payload["candidate"]), issue, entries, config, history_entries=history)
                    self._send(200, result)
                else:
                    self._send(200, {"candidates": suggest_resolutions(issue, entries, config, history_entries=history)})
            else:
                self._send(404, {"error": "Route not found."})
        except (KeyError, TypeError, ValueError, json.JSONDecodeError) as error:
            self._send(400, {"error": str(error)})

    def log_message(self, format: str, *args: object) -> None:
        print(f"[RosterIQ engine] {format % args}")


def main() -> None:
    address = (os.environ.get("HOST", "0.0.0.0"), int(os.environ.get("PORT", "8000")))
    print(f"RosterIQ Python engine listening at http://{address[0]}:{address[1]}")
    ThreadingHTTPServer(address, Handler).serve_forever()


if __name__ == "__main__":
    main()
