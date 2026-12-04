"""Single hero can with the procedural worn-paint smart material (blender_scripts/smart_worn_material.py), in Cycles.

xvfb-run -a blender -b -P src/blender_can_worn.py -- out.png [W H samples] [--shot hero|lid]

Two-tone split at the can's 64 mm line (silver paint above, navy below), crevice dirt from AO, curvature highlights
from Pointiness, ragged bare-metal edges from Bevel, and the label print (mark, type, pinstripes) kept as a decal
under the wear.
"""
import os
import sys

import bpy

ROOT_S = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
_pos = [x for x in _a if not x.startswith("--")]
_shot = _a[_a.index("--shot") + 1] if "--shot" in _a else "hero"
if _shot in _pos:
    _pos.remove(_shot)
OUT_S = os.path.abspath(_pos[0]) if _pos else os.path.join(ROOT_S, "out", "RedBull_can_worn.png")
RX = int(_pos[1]) if len(_pos) > 1 else 1600
RY = int(_pos[2]) if len(_pos) > 2 else 2000
SMP = int(_pos[3]) if len(_pos) > 3 else 256

os.environ.setdefault("RB_LABELS", "labels_v2")
sys.argv = [sys.argv[0], "--", _shot, "/dev/null", "64", "100", "--norender"]
G = {"__name__": "__main__", "__file__": os.path.join(ROOT_S, "src", "blender_cans.py")}
try:
    exec(compile(open(G["__file__"]).read(), G["__file__"], "exec"), G)
except SystemExit as e:
    if str(e) != "__built__":
        raise
LAB = G["LAB"]

SW = {"__name__": "lib", "SMART_WORN_LIB": True}
_sp = os.path.join(os.path.dirname(ROOT_S), "blender_scripts", "smart_worn_material.py")
exec(compile(open(_sp).read(), _sp, "exec"), SW)


def lin(c8):
    def f(c):
        c /= 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(f(v) for v in c8)


sc = bpy.context.scene
can = bpy.data.objects["SM_Can_energy"]
decal = bpy.data.images.load(os.path.join(LAB, "energy", "color.png"))
mat = SW["build_worn_material"](
    "MAT_Can_SmartWorn",
    top=lin((214, 216, 222)),          # silver paint above the split (label SILVER)
    bottom=lin((24, 36, 78)),          # navy below (label NAVY)
    split_z=0.064,                     # object Z in metres: the label's 64 mm split
    dirt=(0.035, 0.022, 0.012),        # darker brownish crevice grime
    bare_metal=(0.32, 0.32, 0.34),     # medium-dark gray exposed aluminium
    edge_width=0.004,
    edge_from=0.975,                   # a little wider scuffing at the shoulder and chime
    curv_stops=(0.53, 0.58),           # SEG-192 cylinder wall sits near 0.51: only shoulders/rims highlight
    paint_rough=(0.26, 0.48),          # glossy can enamel, rougher in the grime
    decal_image=decal,
    decal_threshold=0.10,
    seed=4.0,
)
can.data.materials[0] = mat
if os.environ.get("RB_WORN_DEBUG"):
    # masks as emission: R curvature, G edge (bare metal), B AO dirt
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    edge = bsdf.inputs["Metallic"].links[0].from_socket
    aom = [n for n in nt.nodes if n.type == "BUMP"][0].inputs["Height"].links[0].from_socket
    curv = [n for n in nt.nodes if n.type == "MATH" and n.operation == "MULTIPLY"][0].outputs[0]
    cc = nt.nodes.new("ShaderNodeCombineColor")
    for i, so in enumerate((curv, edge, aom)):
        nt.links.new(so, cc.inputs[i])
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(cc.outputs[0], em.inputs[0])
    nt.links.new(em.outputs[0], nt.nodes["Material Output"].inputs["Surface"])

# ---------------------------------------------------------------- Cycles (Pointiness, Bevel, AO need it)
sc.render.engine = "CYCLES"
cy = sc.cycles
cy.device = "CPU"
cy.samples = SMP
cy.use_adaptive_sampling = True
cy.adaptive_threshold = 0.01
cy.max_bounces = 8
cy.glossy_bounces = 4
cy.diffuse_bounces = 3
cy.transmission_bounces = 4
cy.sample_clamp_indirect = 10.0
cy.caustics_reflective = False
cy.caustics_refractive = False
OIDN = bool(getattr(bpy.app.build_options, "openimagedenoise", False))
cy.use_denoising = OIDN
if OIDN:
    cy.denoiser = "OPENIMAGEDENOISE"
print("OIDN", OIDN)
sc.render.resolution_x, sc.render.resolution_y = RX, RY
sc.render.resolution_percentage = 100
sc.render.film_transparent = False
sc.render.filepath = OUT_S
sc.frame_set(1)
bpy.ops.render.render(write_still=True)
print("done", OUT_S)
