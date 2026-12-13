"""Home Tour runtime: style switch, time of day, dollhouse / walk views, guided tour,
code-generated music and mute. Embedded in the .blend as a registered text block, so
the 'Home Tour' tab appears in the 3D Viewport sidebar (N) when the file is opened
with Python auto-run allowed. Also exec'd by the build / render scripts."""
import bpy, math, os, struct, tempfile, wave
from mathutils import Vector

STYLES = ("modern", "scandinavian", "luxury")
STYLE_NAMES = {"modern": "Modern", "scandinavian": "Scandinavian", "luxury": "Warm Luxury"}
FT = 0.3048


# ---------------------------------------------------------------- style ---
def apply_style(style):
    style = style.lower()
    for s in STYLES:
        c = bpy.data.collections.get(f"Style_{s}")
        if c:
            c.hide_render = c.hide_viewport = (s != style)
    for ob in bpy.data.objects:
        slots = ob.get("style_slots")
        if not slots:
            continue
        for i, slot in enumerate(str(slots).split(",")):
            m = bpy.data.materials.get(f"{slot}__{style}")
            if m and i < len(ob.material_slots):
                ob.material_slots[i].link = "OBJECT"
                ob.material_slots[i].material = m
    bpy.context.scene["home_style"] = style


# ------------------------------------------------------------ time of day ---
def _smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def _lerp(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def sun_state(h):
    """h = hour 6..21. Plot faces east (road side); world -Y = east, -X = south, +Y = west."""
    day = (h - 6.0) / 12.5                       # 0 at sunrise, 1 at ~18:30
    elev = math.radians(-8 + 78 * math.sin(math.pi * min(max(day, 0), 1))) if day <= 1 else math.radians(-8 - (h - 18.5) * 6)
    az = math.pi * min(max(day, 0), 1)           # 0 east -> pi/2 south -> pi west
    d = Vector((-math.sin(az) * 0.35, -math.cos(az), 0)).normalized()  # Dec sun sits a little south
    d = Vector((d.x * math.cos(elev), d.y * math.cos(elev), math.sin(elev)))
    return d, math.degrees(elev)


def apply_time(h):
    sc = bpy.context.scene
    h = float(h)
    sc["home_time"] = h
    d, elev = sun_state(h)
    sun = bpy.data.objects.get("FP_Sun")
    if sun:
        sun.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
        warm = 1 - _smooth(4, 30, elev)            # golden when low
        sun.data.color = _lerp((1.0, 0.97, 0.92), (1.0, 0.56, 0.24), warm)
        sun.data.energy = 4.2 * _smooth(-3, 10, elev)
        sun.data.angle = math.radians(1.2 + 2.5 * warm)
    # world: blend four Poly Haven skies
    w = sc.world
    if w and w.node_tree:
        nt = w.node_tree
        wm = {"m": 1 - _smooth(8.5, 10.5, h),
              "n": _smooth(8.5, 10.5, h) * (1 - _smooth(15.5, 17.2, h)),
              "s": _smooth(15.5, 17.2, h) * (1 - _smooth(18.6, 19.6, h)),
              "x": _smooth(18.6, 19.6, h)}
        if "MixMN" in nt.nodes:
            a = wm["m"] + wm["n"]
            nt.nodes["MixMN"].inputs[0].default_value = wm["n"] / a if a > 1e-4 else 0
            b = a + wm["s"]
            nt.nodes["MixS"].inputs[0].default_value = wm["s"] / b if b > 1e-4 else 1
            nt.nodes["MixX"].inputs[0].default_value = wm["x"]
            nt.nodes["SkyStrength"].inputs[1].default_value = 0.85 * (1 - wm["x"]) + 0.1 * wm["x"]
            for key, node in (("m", "SkyM"), ("n", "SkyN"), ("s", "SkyS"), ("x", "SkyX")):
                mp = nt.nodes.get(node + "_map")
                if mp and node + "_az" in w:
                    tgt = math.atan2(d.y, -d.x)
                    mp.inputs["Rotation"].default_value[2] = tgt - w[node + "_az"]
    # interior lights: lamps on from late afternoon; room fill follows the sky (bounce light)
    night = max(_smooth(16.8, 19.0, h), 1 - _smooth(6.0, 7.0, h))
    sky = _smooth(-6, 12, elev)
    warm = 1 - _smooth(3, 25, elev)
    for ob in bpy.data.objects:
        if ob.type == "LIGHT" and "fill" in ob:
            ob.data.energy = ob["fill"] * (0.5 * sky * (1 - 0.45 * warm) + 0.12 * night)
            ob.data.color = _lerp(_lerp((0.96, 0.98, 1.0), (1.0, 0.66, 0.4), warm * sky), (1.0, 0.78, 0.55), night)
    for ob in bpy.data.objects:
        if ob.type == "LIGHT" and "day_power" in ob:
            ob.data.energy = ob["day_power"] + (ob["night_power"] - ob["day_power"]) * night
    for m in bpy.data.materials:
        if "glow" in m and m.node_tree and "Glow" in m.node_tree.nodes:
            m.node_tree.nodes["Glow"].inputs[1].default_value = m["glow"] * night
    sc.view_settings.exposure = 0.25 * night


# ------------------------------------------------------------------ views ---
def _hide(names, hidden):
    for n in names:
        c = bpy.data.collections.get(n)
        if c:
            c.hide_render = c.hide_viewport = hidden


def set_view(mode):
    """'dollhouse' = roof, ceilings and fixtures off, walls cut at 8'; 'walk' = full house."""
    # The tour timeline already keys the dollhouse state (roof, ceilings and
    # fixtures hidden, walls swapped to the 8' cut) on its last frame, so the
    # views just jump the timeline instead of toggling collections.
    doll = mode == "dollhouse"
    _hide(["Roof", "FP_Ceilings", "CeilingFixtures", "FP_Walls", "FP_PlanWalls"], False)
    sc = bpy.context.scene
    sc.frame_set(sc.frame_end if doll else sc.frame_start)
    cam = bpy.data.objects.get("Cam_Tour") or bpy.data.objects.get("Cam_Dollhouse")
    if cam:
        sc.camera = cam
    sc["home_view"] = mode


def _view3d():
    for win in bpy.context.window_manager.windows:
        for area in win.screen.areas:
            if area.type == "VIEW_3D":
                return win, area, next(r for r in area.regions if r.type == "WINDOW"), area.spaces.active
    return None, None, None, None


# ----------------------------------------------------------------- music ---
def make_music(seconds, path=None, sr=32000):
    """Soft ambient piano-pad loop, synthesised here (no sound files shipped)."""
    path = path or os.path.join(tempfile.gettempdir(), "home_tour_music.wav")
    try:
        import numpy as np
    except ImportError:
        return None
    n = int(seconds * sr)
    t = np.arange(n) / sr
    out = np.zeros((n, 2))
    chords = [(57, 60, 64, 67, 71), (53, 57, 60, 64, 69), (48, 52, 55, 59, 64), (55, 59, 62, 64, 67)]  # Am9 Fmaj7 Cmaj7 G6
    bar = 4.0
    f = lambda m: 440 * 2 ** ((m - 69) / 12)
    for k in range(int(seconds / bar) + 1):
        notes = chords[k % len(chords)]
        s0 = int(k * bar * sr)
        L = int((bar + 2.0) * sr)
        s1 = min(n, s0 + L)
        if s1 <= s0:
            break
        tt = np.arange(s1 - s0) / sr
        env = np.minimum(1, tt / 1.2) * np.exp(-np.maximum(0, tt - bar) * 2.0)
        for j, m in enumerate(notes):                     # pad: detuned sines
            for det, pan in ((-0.12, 0.3), (0.12, 0.7)):
                sig = np.sin(2 * np.pi * (f(m) + det) * tt) * 0.035 * env
                out[s0:s1, 0] += sig * (1 - pan)
                out[s0:s1, 1] += sig * pan
        bass = np.sin(2 * np.pi * f(notes[0] - 12) * tt) * 0.06 * env
        out[s0:s1] += bass[:, None]
        for i in range(8):                                # gentle bell arpeggio
            a0 = s0 + int(i * bar / 8 * sr)
            m = notes[(i * 3 + k) % len(notes)] + 12
            a1 = min(n, a0 + int(1.6 * sr))
            if a1 <= a0:
                continue
            ta = np.arange(a1 - a0) / sr
            bell = (np.sin(2 * np.pi * f(m) * ta) + 0.3 * np.sin(2 * np.pi * f(m) * 2.01 * ta)) * np.exp(-ta * 3.2) * 0.05
            pan = 0.3 + 0.4 * ((i * 5) % 8) / 7
            out[a0:a1, 0] += bell * (1 - pan)
            out[a0:a1, 1] += bell * pan
    for dly, g in ((0.29, 0.35), (0.47, 0.25), (0.83, 0.18)):   # cheap stereo echo
        dn = int(dly * sr)
        out[dn:, 0] += out[:-dn, 1] * g
        out[dn:, 1] += out[:-dn, 0] * g
    fade = np.minimum(1, np.minimum(t / 2.0, (seconds - t) / 3.0))[:, None]
    out = out * fade
    out = out / max(1e-6, np.abs(out).max()) * 0.6
    pcm = (out * 32767).astype("<i2")
    with wave.open(path, "wb") as wv:
        wv.setnchannels(2)
        wv.setsampwidth(2)
        wv.setframerate(sr)
        wv.writeframes(pcm.tobytes())
    return path


def attach_music(scene=None):
    sc = scene or bpy.context.scene
    secs = (sc.frame_end - sc.frame_start + 1) / sc.render.fps + 1
    path = make_music(secs)
    if not path:
        return None
    if not sc.sequence_editor:
        sc.sequence_editor_create()
    seqs = sc.sequence_editor.sequences
    for s in list(seqs):
        if s.name == "TourMusic":
            seqs.remove(s)
    snd = seqs.new_sound("TourMusic", path, 1, sc.frame_start)
    snd.volume = 0.8
    return path


# ----------------------------------------------------------------- UI ---
class HOME_OT_style(bpy.types.Operator):
    bl_idname = "home.style"
    bl_label = "Style"
    style: bpy.props.StringProperty()

    def execute(self, ctx):
        apply_style(self.style)
        return {"FINISHED"}


class HOME_OT_view(bpy.types.Operator):
    bl_idname = "home.view"
    bl_label = "View"
    mode: bpy.props.StringProperty()

    def execute(self, ctx):
        set_view(self.mode)
        win, area, region, space = _view3d()
        if not space:
            return {"FINISHED"}
        rv = space.region_3d
        if self.mode == "dollhouse":
            rv.view_perspective = "CAMERA"
        else:  # first-person walk from the wicket gate (WASD + mouse, gravity on)
            nav = ctx.preferences.inputs.walk_navigation
            nav.use_gravity = True
            nav.view_height = 1.6
            nav.walk_speed = 1.6
            nav.mouse_speed = 0.8
            start = bpy.data.objects.get("Walk_Start")
            rv.view_perspective = "PERSP"
            if start:
                rv.view_rotation = start.matrix_world.to_quaternion()
                rv.view_distance = 0.05
                rv.view_location = start.matrix_world.translation + start.matrix_world.to_quaternion() @ Vector((0, 0, -0.05))
            space.lens = 20
            space.clip_start = 0.02
            with ctx.temp_override(window=win, area=area, region=region):
                bpy.ops.view3d.walk("INVOKE_DEFAULT")
        return {"FINISHED"}


class HOME_OT_tour(bpy.types.Operator):
    bl_idname = "home.tour"
    bl_label = "Start Tour"

    def execute(self, ctx):
        sc = ctx.scene
        set_view("walk")
        sc.camera = bpy.data.objects["Cam_Tour"]
        attach_music(sc)
        sc.frame_set(sc.frame_start)
        win, area, region, space = _view3d()
        if space:
            space.region_3d.view_perspective = "CAMERA"
            with ctx.temp_override(window=win, area=area, region=region):
                if ctx.screen.is_animation_playing:
                    bpy.ops.screen.animation_cancel(restore_frame=False)
                bpy.ops.screen.animation_play()
        return {"FINISHED"}


class HOME_OT_mute(bpy.types.Operator):
    bl_idname = "home.mute"
    bl_label = "Mute"

    def execute(self, ctx):
        ctx.scene.use_audio = not ctx.scene.use_audio   # True = muted
        return {"FINISHED"}


def _time_update(self, ctx):
    apply_time(self.home_time_slider)


class HOME_PT_panel(bpy.types.Panel):
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Home Tour"
    bl_label = "Home Tour"

    def draw(self, ctx):
        sc = ctx.scene
        col = self.layout.column(align=True)
        col.label(text="Interior style")
        row = col.row(align=True)
        for s in STYLES:
            op = row.operator("home.style", text=STYLE_NAMES[s], depress=sc.get("home_style") == s)
            op.style = s
        self.layout.prop(sc, "home_time_slider", text="Time of day (h)", slider=True)
        row = self.layout.row(align=True)
        row.operator("home.view", text="Walk (WASD)", icon="OUTLINER_OB_ARMATURE").mode = "walk"
        row.operator("home.view", text="Dollhouse", icon="HOME").mode = "dollhouse"
        row = self.layout.row(align=True)
        row.operator("home.tour", text="Start Tour", icon="PLAY")
        row.operator("home.mute", text="Unmute" if sc.use_audio else "Mute",
                     icon="MUTE_IBEAM" if sc.use_audio else "PLAY_SOUND")


CLASSES = (HOME_OT_style, HOME_OT_view, HOME_OT_tour, HOME_OT_mute, HOME_PT_panel)


def register():
    bpy.types.Scene.home_time_slider = bpy.props.FloatProperty(
        name="Time of day", min=6.0, max=21.0, default=10.0, update=_time_update,
        description="6 = sunrise, 17.5 = golden sunset, 21 = night with lamps on")
    for c in CLASSES:
        try:
            bpy.utils.register_class(c)
        except ValueError:
            bpy.utils.unregister_class(c)
            bpy.utils.register_class(c)


if True:  # runs when Blender loads the registered text block, and when exec'd
    try:
        register()
    except Exception as e:  # background builds
        print("home_tour UI not registered:", e)
