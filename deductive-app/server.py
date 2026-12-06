#!/usr/bin/env python3
"""Deductive reasoner agent: local web app. Run: python3 server.py
Open http://localhost:8000."""
import asyncio, json, os
from agent import investigate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = int(os.environ.get("PORT", "8000"))
HERE = Path(__file__).parent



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
            report, trace = asyncio.run(investigate(question, (req.get("folder") or "").strip() or None, (req.get("notes") or "").strip() or None))
            self._send(200, json.dumps({"answer": report, "steps": trace}))
        except Exception as e:
            self._send(500, json.dumps({"error": str(e)}))

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    print(f"Deductive reasoner on http://localhost:{PORT}"
          + "  (agent uses your Claude login or ANTHROPIC_API_KEY)")
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
