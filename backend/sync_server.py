#!/usr/bin/env python3
"""Lightweight Remote State Sync API for botskytrax/trax/progress.json."""

import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PROGRESS_FILE = os.environ.get("TRAX_PROGRESS_FILE", "/opt/botskytrax/trax/progress.json")
EMAIL_FILE = os.environ.get("TRAX_EMAIL_FILE", "/opt/botskytrax/trax/email.json")
SYNC_TOKEN = os.environ.get("TRAX_SYNC_TOKEN", "")
HOST = os.environ.get("TRAX_SYNC_HOST", "127.0.0.1")
PORT = int(os.environ.get("TRAX_SYNC_PORT", "4002"))

_lock = threading.Lock()


def read_progress() -> dict:
    default_state = {
        "next_index": 0,
        "last_email": None,
        "last_line_number": None,
        "total_emails_used": 0,
        "total_votes_sent": 0,
        "updated_at": None,
    }
    if os.path.exists(PROGRESS_FILE):
        try:
            with open(PROGRESS_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):
                default_state.update(data)
        except Exception:
            pass

    total_emails = 0
    if os.path.exists(EMAIL_FILE):
        try:
            with open(EMAIL_FILE, "r", encoding="utf-8") as f:
                raw = json.load(f)
            if isinstance(raw, list):
                total_emails = len(raw)
        except Exception:
            pass

    default_state["total_emails"] = total_emails
    default_state["remaining_emails"] = max(0, total_emails - int(default_state.get("next_index") or 0))
    return default_state


def write_progress(payload: dict) -> dict:
    allowed_keys = {
        "next_index",
        "last_email",
        "last_line_number",
        "total_emails_used",
        "total_votes_sent",
        "updated_at",
    }
    clean = {k: payload[k] for k in allowed_keys if k in payload}
    with _lock:
        current = {}
        if os.path.exists(PROGRESS_FILE):
            try:
                with open(PROGRESS_FILE, "r", encoding="utf-8") as f:
                    current = json.load(f)
            except Exception:
                current = {}
        if not isinstance(current, dict):
            current = {}
        current.update(clean)
        tmp_path = PROGRESS_FILE + ".tmp"
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(current, f, indent=2)
        os.replace(tmp_path, PROGRESS_FILE)
    return read_progress()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def _send_json(self, status: int, body: dict) -> None:
        raw = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _authorized(self) -> bool:
        if not SYNC_TOKEN:
            return True
        return self.headers.get("X-Sync-Token", "") == SYNC_TOKEN

    def do_GET(self) -> None:
        if not self._authorized():
            self._send_json(401, {"error": "Unauthorized"})
            return
        if self.path.startswith("/api/progress"):
            with _lock:
                self._send_json(200, read_progress())
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        if not self._authorized():
            self._send_json(401, {"error": "Unauthorized"})
            return
        if not self.path.startswith("/api/progress"):
            self._send_json(404, {"error": "Not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(min(length, 65536))
            payload = json.loads(raw.decode("utf-8"))
            if not isinstance(payload, dict):
                raise ValueError("JSON object required")
            updated = write_progress(payload)
            self._send_json(200, updated)
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"[botskytrax-sync] listening on http://{HOST}:{PORT}", flush=True)
    server.serve_forever()
