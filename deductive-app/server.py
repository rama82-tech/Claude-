#!/usr/bin/env python3
"""Deductive reasoner agent: local web app. Run: python3 server.py
Open http://localhost:8000."""
import asyncio, json, os, secrets, socket
from agent import investigate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = int(os.environ.get("PORT", "8000"))
HERE = Path(__file__).parent
HOST = os.environ.get("HOST", "0.0.0.0")      # 0.0.0.0 = reachable from your phone on the same Wi-Fi
TOKEN = os.environ.get("TOKEN") or secrets.token_urlsafe(6)   # phone must present this


def lan_ip():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1)); return s.getsockname()[0]
    except OSError:
        return "localhost"



class H(BaseHTTPRequestHandler):
    def _send(self, code, body, ctype="application/json"):
        b = body if isinstance(body, bytes) else body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _authed(self):
        from urllib.parse import urlparse, parse_qs
        q = parse_qs(urlparse(self.path).query).get("t", [""])[0]
        return secrets.compare_digest(q or self.headers.get("X-Token", ""), TOKEN)

    def do_GET(self):
        if not self._authed():
            return self._send(403, "Open the link printed in the terminal (it contains ?t=...).", "text/plain")
        if self.path.split("?")[0] in ("/", "/index.html"):
            self._send(200, (HERE / "index.html").read_bytes(), "text/html; charset=utf-8")
        else:
            self._send(404, json.dumps({"error": "not found"}))

    def do_POST(self):
        if not self._authed():
            return self._send(403, json.dumps({"error": "bad token"}))
        if self.path.split("?")[0] != "/api/investigate":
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
    print(f"On this computer: http://localhost:{PORT}/?t={TOKEN}")
    print(f"On your phone (same Wi-Fi): http://{lan_ip()}:{PORT}/?t={TOKEN}")
    ThreadingHTTPServer((HOST, PORT), H).serve_forever()
