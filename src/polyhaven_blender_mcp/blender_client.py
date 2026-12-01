"""TCP client for the Blender bridge add-on (newline-delimited JSON)."""
from __future__ import annotations

import json
import os
import socket

HOST = os.environ.get("BLENDER_MCP_HOST", "127.0.0.1")
PORT = int(os.environ.get("BLENDER_MCP_PORT", "9877"))


class BlenderError(RuntimeError):
    pass


def send(command: str, params: dict | None = None, timeout: float = 300.0, host: str = HOST, port: int = PORT):
    payload = json.dumps({"type": command, "params": params or {}}).encode() + b"\n"
    try:
        with socket.create_connection((host, port), timeout=10) as s:
            s.settimeout(timeout)
            s.sendall(payload)
            buf = b""
            while not buf.endswith(b"\n"):
                chunk = s.recv(1 << 16)
                if not chunk:
                    break
                buf += chunk
    except OSError as e:
        raise BlenderError(
            f"Cannot reach the Blender bridge at {host}:{port} ({e}). In Blender open the 3D View "
            "sidebar (N) > 'MCP Bridge' tab and click 'Start server'."
        ) from e
    if not buf:
        raise BlenderError("Blender closed the connection without replying")
    reply = json.loads(buf)
    if reply.get("status") != "ok":
        raise BlenderError(reply.get("message", "unknown Blender error"))
    return reply.get("result")
