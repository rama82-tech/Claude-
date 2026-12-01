bl_info = {
    "name": "MCP Bridge (Poly Haven + Claude Code)",
    "author": "polyhaven-blender-mcp",
    "version": (0, 1, 0),
    "blender": (3, 6, 0),
    "location": "3D View > Sidebar (N) > MCP Bridge",
    "description": "Local socket bridge so an MCP server can drive this Blender session",
    "category": "Interface",
}

import io
import contextlib
import json
import queue
import socket
import threading
import traceback

import bpy

HOST = "127.0.0.1"  # never bind anything else: this socket can run arbitrary Python
_server = None


# ------------------------------------------------------------------ commands (main thread)
def _scene_info(_p):
    sc = bpy.context.scene
    return {
        "file": bpy.data.filepath,
        "scene": sc.name,
        "engine": sc.render.engine,
        "resolution": [sc.render.resolution_x, sc.render.resolution_y],
        "camera": sc.camera.name if sc.camera else None,
        "object_count": len(bpy.data.objects),
        "objects": [
            {"name": o.name, "type": o.type, "location": [round(v, 3) for v in o.location]}
            for o in list(bpy.data.objects)[:100]
        ],
        "materials": [m.name for m in bpy.data.materials][:100],
    }


def _execute_code(p):
    ns = {"bpy": bpy, "__name__": "__mcp__"}
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        exec(compile(p["code"], "<mcp>", "exec"), ns)
    result = ns.get("result")
    try:
        json.dumps(result)
    except TypeError:
        result = repr(result)
    return {"stdout": buf.getvalue(), "result": result}


def _render(p):
    sc = bpy.context.scene
    if p.get("filepath"):
        sc.render.filepath = p["filepath"]
    if p.get("samples") and sc.render.engine == "CYCLES":
        sc.cycles.samples = int(p["samples"])
    bpy.ops.render.render(write_still=True)
    return {"filepath": bpy.path.abspath(sc.render.filepath)}


COMMANDS = {
    "ping": lambda p: "pong",
    "scene_info": _scene_info,
    "execute_code": _execute_code,
    "render": _render,
}

_jobs: "queue.Queue" = queue.Queue()


def _pump():
    """Runs on Blender's main thread; bpy is not thread-safe so all work happens here."""
    while True:
        try:
            req, box, done = _jobs.get_nowait()
        except queue.Empty:
            break
        try:
            fn = COMMANDS.get(req.get("type"))
            if fn is None:
                raise ValueError(f"unknown command {req.get('type')!r}")
            box["reply"] = {"status": "ok", "result": fn(req.get("params") or {})}
        except Exception as e:  # noqa: BLE001 - report everything to the client
            box["reply"] = {"status": "error", "message": f"{e}\n{traceback.format_exc()}"}
        done.set()
    return 0.05 if _server else None


# ------------------------------------------------------------------ socket server (worker threads)
class _Server:
    def __init__(self, port):
        self.port = port
        self.running = True
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.sock.bind((HOST, port))
        self.sock.listen(4)
        self.sock.settimeout(0.5)
        self.thread = threading.Thread(target=self._loop, daemon=True)
        self.thread.start()

    def _loop(self):
        while self.running:
            try:
                conn, _ = self.sock.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            threading.Thread(target=self._client, args=(conn,), daemon=True).start()

    def _client(self, conn):
        with conn:
            buf = b""
            while not buf.endswith(b"\n"):
                chunk = conn.recv(1 << 16)
                if not chunk:
                    return
                buf += chunk
            box, done = {}, threading.Event()
            try:
                _jobs.put((json.loads(buf), box, done))
                if not done.wait(600):
                    box["reply"] = {"status": "error", "message": "timed out waiting for Blender"}
            except json.JSONDecodeError as e:
                box["reply"] = {"status": "error", "message": f"bad JSON: {e}"}
            conn.sendall(json.dumps(box["reply"]).encode() + b"\n")

    def stop(self):
        self.running = False
        try:
            self.sock.close()
        except OSError:
            pass


def start(port):
    global _server
    if _server:
        return
    _server = _Server(port)
    bpy.app.timers.register(_pump, persistent=True)


def stop():
    global _server
    if _server:
        _server.stop()
        _server = None


# ------------------------------------------------------------------ UI
class MCPBRIDGE_OT_toggle(bpy.types.Operator):
    bl_idname = "mcpbridge.toggle"
    bl_label = "Start / stop server"

    def execute(self, context):
        if _server:
            stop()
            self.report({"INFO"}, "MCP bridge stopped")
        else:
            try:
                start(context.scene.mcpbridge_port)
            except OSError as e:
                self.report({"ERROR"}, f"Could not start: {e}")
                return {"CANCELLED"}
            self.report({"INFO"}, f"MCP bridge listening on {HOST}:{context.scene.mcpbridge_port}")
        return {"FINISHED"}


class MCPBRIDGE_PT_panel(bpy.types.Panel):
    bl_label = "MCP Bridge"
    bl_idname = "MCPBRIDGE_PT_panel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "MCP Bridge"

    def draw(self, context):
        col = self.layout.column()
        col.prop(context.scene, "mcpbridge_port")
        col.operator("mcpbridge.toggle", text="Stop server" if _server else "Start server")
        col.label(text=("Running on %s:%d" % (HOST, _server.port)) if _server else "Stopped")
        col.label(text="Lets local MCP clients run Python in Blender", icon="ERROR")


_classes = (MCPBRIDGE_OT_toggle, MCPBRIDGE_PT_panel)


def register():
    bpy.types.Scene.mcpbridge_port = bpy.props.IntProperty(name="Port", default=9877, min=1024, max=65535)
    for c in _classes:
        bpy.utils.register_class(c)


def unregister():
    stop()
    for c in reversed(_classes):
        bpy.utils.unregister_class(c)
    del bpy.types.Scene.mcpbridge_port


if __name__ == "__main__":
    register()
