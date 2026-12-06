#!/usr/bin/env python3
"""Deductive reasoner: local web app. Run: ANTHROPIC_API_KEY=... python3 server.py
Open http://localhost:8000. Standard library only."""
import json, os, sys, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = int(os.environ.get("PORT", "8000"))
MODEL = os.environ.get("MODEL", "claude-sonnet-5-5")
HERE = Path(__file__).parent
SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", "dist", "build"}
MAX_FILE, MAX_TOTAL = 40_000, 250_000

SYSTEM = (HERE / "method.md").read_text()


def gather(folder):
    """Read text files under folder. Returns (evidence_text, files_read, skipped)."""
    root = Path(folder).expanduser()
    if not root.is_dir():
        return "", [], [f"{folder}: not a folder"]
    out, read, skipped, total = [], [], [], 0
    for dp, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS and not d.startswith("."))
        for name in sorted(files):
            p = Path(dp) / name
            rel = str(p.relative_to(root))
            try:
                data = p.read_bytes()
            except OSError:
                skipped.append(rel + " (unreadable)"); continue
            if b"\0" in data[:2000]:
                skipped.append(rel + " (binary)"); continue
            text = data.decode("utf-8", "replace")
            if len(text) > MAX_FILE:
                text = text[:MAX_FILE] + "\n...[truncated]"
            if total + len(text) > MAX_TOTAL:
                skipped.append(rel + " (size budget reached)"); continue
            total += len(text)
            read.append(rel)
            out.append(f"=== FILE: {rel} ===\n{text}")
    return "\n\n".join(out), read, skipped


def ask_claude(question, evidence):
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        raise RuntimeError("ANTHROPIC_API_KEY is not set. Start the server with it set.")
    body = json.dumps({
        "model": MODEL, "max_tokens": 4096, "system": SYSTEM,
        "messages": [{"role": "user", "content":
            f"QUESTION:\n{question}\n\nEVIDENCE (everything gathered):\n{evidence or '(none provided)'}"}],
    }).encode()
    req = urllib.request.Request("https://api.anthropic.com/v1/messages", body, {
        "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            res = json.load(r)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"API error {e.code}: {e.read().decode()[:500]}")
    return "".join(b.get("text", "") for b in res.get("content", []))


class H(BaseHTTPRequestHandler):
    def _send(self, code, body, ctype="application/json"):
        b = body if isinstance(body, bytes) else body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path in ("/", "/index.html"):
            self._send(200, (HERE / "index.html").read_bytes(), "text/html; charset=utf-8")
        else:
            self._send(404, json.dumps({"error": "not found"}))

    def do_POST(self):
        if self.path != "/api/investigate":
            return self._send(404, json.dumps({"error": "not found"}))
        try:
            req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
            question = (req.get("question") or "").strip()
            if not question:
                return self._send(400, json.dumps({"error": "Enter a question."}))
            evidence, read, skipped = "", [], []
            if (req.get("folder") or "").strip():
                evidence, read, skipped = gather(req["folder"].strip())
            if (req.get("notes") or "").strip():
                evidence += f"\n\n=== PASTED BY USER ===\n{req['notes']}"
            answer = ask_claude(question, evidence)
            self._send(200, json.dumps({"answer": answer, "files_read": read, "skipped": skipped}))
        except Exception as e:
            self._send(500, json.dumps({"error": str(e)}))

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    print(f"Deductive reasoner on http://localhost:{PORT}"
          + ("" if os.environ.get("ANTHROPIC_API_KEY") else "  (WARNING: ANTHROPIC_API_KEY not set)"))
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
