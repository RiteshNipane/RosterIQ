from __future__ import annotations

import hmac
import json
import os
from http.server import BaseHTTPRequestHandler
from typing import Any

from engine.bridge import run


class handler(BaseHTTPRequestHandler):
    def _send(self, status: int, payload: Any) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        self._send(200, {"name": "RosterIQ Python Engine", "status": "ok"})

    def do_POST(self) -> None:
        expected = os.environ.get("ROSTERIQ_ENGINE_API_KEY", "")
        if not expected:
            self._send(503, {"error": "The Python engine API key is not configured."})
            return

        supplied = self.headers.get("Authorization", "")
        if not hmac.compare_digest(supplied, f"Bearer {expected}"):
            self._send(401, {"error": "Unauthorized."})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length > 5_000_000:
                self._send(413, {"error": "Request exceeds the 5 MB limit."})
                return
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                self._send(400, {"error": "Request body must be a JSON object."})
                return
            self._send(200, run(payload))
        except (KeyError, TypeError, ValueError, json.JSONDecodeError) as error:
            self._send(400, {"error": str(error)})

    def log_message(self, format: str, *args: object) -> None:
        print(f"[RosterIQ Vercel engine] {format % args}")
