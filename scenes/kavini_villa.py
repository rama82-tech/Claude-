import bpy, math, random, os, sys
from pathlib import Path
from mathutils import Vector
# Tropical villa exterior (Kavini Villa reference) - Poly Haven textures, HDRI sky and models.
# Run from Blender: Scripting > Open > Run Script. Needs internet on first run (assets are cached);
# every Poly Haven lookup falls back to the original flat colours / procedural geometry if offline.
random.seed(12)

# ------------------------------------------------------------------ settings
USE_POLYHAVEN = True
TEX_RES = '2k'            # texture resolution: 1k / 2k / 4k
HDRI_RES = '2k'
MODEL_RES = '1k'
ROOF_INDIVIDUAL_TILES = False   # True = original ~800 modelled tiles (slow); False = tiled roof texture
USE_PH_MODELS = True      # palms / shrubs / trees from Poly Haven instead of procedural ones

# ------------------------------------------------------------------ locate the helpers
def _pkg_dir():
    rel = Path('src') / 'polyhaven_blender_mcp'
    cands = []
    if os.environ.get('POLYHAVEN_MCP_DIR'): cands.append(Path(os.environ['POLYHAVEN_MCP_DIR']))
    try: cands.append(Path(__file__).resolve().parent.parent / rel)
    except NameError: pass
    if bpy.data.filepath: cands.append(Path(bpy.data.filepath).resolve().parent.parent / rel)
    cands.append(Path.cwd() / rel)
    for c in cands:
        if (c / 'polyhaven.py').exists(): return c
    raise RuntimeError('Cannot find src/polyhaven_blender_mcp - set POLYHAVEN_MCP_DIR to its path')
PKG = _pkg_dir()
sys.path.insert(0, str(PKG))
import polyhaven as ph, blender_helpers as bh
import importlib; importlib.reload(ph); importlib.reload(bh)
OUT_DIR = Path(os.environ.get('VILLA_OUT', PKG.parents[1] / 'output')); OUT_DIR.mkdir(parents=True, exist_ok=True)
USED = {}   # asset id -> what it was used for (printed at the end)

bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)

# ------------------------------------------------------------------ materials
def mat(name, color, rough=0.65, metallic=0.0):
    m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=(*color,1); p.inputs['Roughness'].default_value=rough; p.inputs['Metallic'].default_value=metallic
    return m

def pbr(name, fallback, queries, tile=2.0, tint=None, rough=0.65, metallic=0.0, rough_mult=1.0, bump=0.0):
    """Poly Haven PBR texture matched by search `queries`; flat colour fallback."""
    if USE_POLYHAVEN:
        try:
            aid = ph.find_best('textures', queries)
            if aid:
                m = bh.make_pbr_material(name, ph.download_texture(aid, TEX_RES), tile_m=tile, tint=tint,
                                         rough_mult=rough_mult, bump_strength=bump, metallic=metallic)
                USED[aid] = name; return m
            print(f'[polyhaven] no texture found for {queries} -> flat colour for {name}')
        except Exception as e:
            print(f'[polyhaven] {name}: {e} -> flat colour')
    return mat(name, fallback, rough, metallic)

plaster=pbr('Warm lime plaster',(0.78,0.68,0.53),['plaster','stucco','painted wall'],tile=2.5,tint=(1.0,0.86,0.66))
white=pbr('Boundary warm ivory',(0.82,0.78,0.68),['plaster','stucco'],tile=2.5,tint=(1.0,0.93,0.80))
brick=pbr('Terracotta brick',(0.30,0.095,0.045),['red brick','brick wall','brick'],tile=1.2)
mortar=mat('Mortar',(0.16,0.13,0.11))
wood=pbr('Oiled teak',(0.16,0.055,0.022),['dark wood','teak','wood planks','wood'],tile=1.5,tint=(0.55,0.32,0.20),rough_mult=0.8)
wood2=pbr('Timber highlights',(0.28,0.11,0.045),['wood planks','wood','plank'],tile=1.2,tint=(0.80,0.50,0.30))
roof=pbr('Terracotta roof tile',(0.38,0.105,0.045),['roof tiles','terracotta roof','roof','clay tiles'],tile=2.0,tint=(1.0,0.78,0.68),bump=0.4)
roof2=roof if ROOF_INDIVIDUAL_TILES is False else mat('Tile variation',(0.48,0.16,0.075))
glass=mat('Smoky architectural glass',(0.025,0.085,0.12),0.18,0.25)
black=mat('Dark steel',(0.018,0.024,0.03),0.3,0.65)
concrete=pbr('Granite and concrete',(0.22,0.23,0.22),['concrete','granite','stone pavement'],tile=2.0)
grass=pbr('Lawn',(0.025,0.095,0.035),['grass','lawn','grass ground'],tile=3.0)
leaf=mat('Tropical foliage',(0.035,0.19,0.065)); leaf2=mat('Leaf highlights',(0.12,0.28,0.075))
gold=mat('Warm metal',(0.35,0.18,0.045),0.25,0.65)
roadmat=pbr('Wet asphalt',(0.035,.045,.052),['asphalt','road'],tile=3.0,rough_mult=0.45)

# ------------------------------------------------------------------ helpers (unchanged geometry code)
def cube(name, loc, scale, material, bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc); o=bpy.context.object; o.name=name; o.dimensions=scale; bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if material:o.data.materials.append(material)
    if bevel:
        mod=o.modifiers.new('Soft finished edges','BEVEL'); mod.width=bevel; mod.segments=2
        o.modifiers.new('Weighted corner normals','WEIGHTED_NORMAL')
    return o

def mesh_obj(name, verts, faces, material):
    me=bpy.data.meshes.new(name+'Mesh'); me.from_pydata(verts,[],faces); me.materials.append(material); ob=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(ob); return ob

def beam(name,a,b,width,material):
    mid=(Vector(a)+Vector(b))/2; d=Vector(b)-Vector(a)
    ob=cube(name,mid,(width,width,d.length),material,width*.08); ob.rotation_mode='QUATERNION'; ob.rotation_quaternion=d.to_track_quat('Z','Y'); return ob

def roof_plane(name, corners, material):
    return mesh_obj(name,corners,[(0,1,2,3)],material)

def point_light(name,loc,power,color=(1.0,.48,.2),size=1.0):
    ld=bpy.data.lights.new(name,'POINT'); ld.energy=power; ld.color=color; ld.shadow_soft_size=size; ob=bpy.data.objects.new(name,ld); bpy.context.collection.objects.link(ob); ob.location=loc

# Poly Haven model placement (imported once per spot; cached on disk after the first download)
def ph_model(queries, loc, scale=1.0, rot=None, label='model'):
    if not (USE_POLYHAVEN and USE_PH_MODELS): return None
    try:
        aid = ph.find_best('models', queries)
        if not aid: return None
        root = bh.import_gltf(ph.download_model(aid, MODEL_RES), loc, random.uniform(0,360) if rot is None else rot, scale, f'{label}_{aid}')
        USED[aid] = label; return root
    except Exception as e:
        print(f'[polyhaven] model {queries}: {e}'); return None

# Ground, road and lawn
cube('Site lawn',(0,0,-.22),(42,34,.35),grass)
cube('Wet asphalt road',(0,-11.0,-.08),(42,5,.18),roadmat,.04)
# House ground floor mass
cube('Ground floor main volume',(0,0,1.72),(11.2,8.0,3.45),plaster,.08)
# Side extension to right
cube('Right wing',(4.45,.25,1.55),(2.2,7.0,3.1),plaster,.06)
# upper storey mass
cube('Upper storey',(0,.45,4.45),(6.7,5.7,2.25),plaster,.05)
# rear/front glazing and door openings represented by dark glass panels + timber frames
for x,w in [(-4.25,1.45),(-2.55,1.45),(-.85,1.15),(2.5,1.0)]:
    cube('Front glazed opening',(x,-4.035,1.75),(w,.07,2.0),glass,.015)
    for xx in [x-w/2,x+w/2]: cube('Window mullion',(xx,-4.09,1.75),(.055,.09,2.05),black)
    cube('Window sill',(x,-4.11,.72),(w+.12,.18,.12),wood)
# main entrance door
cube('Entrance timber door',(1.15,-4.09,1.48),(1.05,.12,2.35),wood,.025)
for z in [.85,1.35,1.85,2.35]: cube('Door inset',(1.15,-4.16,z),(.78,.025,.34),wood2,.015)
# upper clerestory band
for x in [-2.5,-1.25,0,1.25,2.5]:
    cube('Upper clerestory glass',(x,-2.425,4.55),(1.05,.06,.85),glass,.01)
    cube('Clerestory mullion',(x-.56,-2.47,4.55),(.045,.07,.95),black)
# upper balcony/veranda rail on front
for x in [-2.7,2.7]: cube('Upper timber post',(x,-2.65,4.0),(.16,.16,1.2),wood)
beam('Balcony handrail',(-2.8,-2.68,3.85),(2.8,-2.68,3.85),.12,wood)
for i in range(17):
    x=-2.65+i*.33; beam('Balcony baluster',(x,-2.68,3.15),(x,-2.68,3.82),.045,wood2)
# Veranda columns
for x in [-4.5,-1.8,1.0,4.1]: cube('Polished teak veranda column',(x,-4.15,1.75),(.22,.22,3.35),wood,.025)
# Low sloped front roof as a deep mono-pitch canopy
roof_plane('Large low sloped front roof',[(-6.8,-5.45,4.05),(6.8,-5.45,4.05),(6.8,-.8,5.35),(-6.8,-.8,5.35)],roof)
beam('Front carved fascia',(-6.85,-5.48,4.03),(6.85,-5.48,4.03),.28,wood)
# Upper gable roof two slopes, ridge along X
roof_plane('Upper roof front slope',[(-4.15,-3.0,5.35),(4.15,-3.0,5.35),(4.15,.45,7.35),(-4.15,.45,7.35)],roof)
roof_plane('Upper roof rear slope',[(-4.15,.45,7.35),(4.15,.45,7.35),(4.15,3.9,5.35),(-4.15,3.9,5.35)],roof)
beam('Upper ridge cap',(-4.2,.45,7.38),(4.2,.45,7.38),.22,wood)
# Individual modelled tiles: optional now, because the Poly Haven roof texture already carries tile detail
if ROOF_INDIVIDUAL_TILES:
  for side in ['front','rear','canopy']:
    if side=='front': y0,y1,z0,z1,xmin,xmax=-3.0,-.85,5.42,7.25,-4.0,4.0
    elif side=='rear': y0,y1,z0,z1,xmin,xmax=.55,3.8,7.25,5.42,-4.0,4.0
    else: y0,y1,z0,z1,xmin,xmax=-5.35,-.9,4.12,5.30,-6.6,6.6
    for r in range(8 if side!='canopy' else 10):
        t=(r+.5)/(8 if side!='canopy' else 10); y=y0+(y1-y0)*t; z=z0+(z1-z0)*t
        for c in range(26 if side!='canopy' else 42):
            x=xmin+(xmax-xmin)*(c+.5)/(26 if side!='canopy' else 42)
            ob=cube('Individual clay roof tile',(x,y,z+.035),((xmax-xmin)/(26 if side!='canopy' else 42)*.96,.38,.07),roof2 if random.random()<.22 else roof,.015)
            slope=(z1-z0)/(y1-y0); ob.rotation_euler[0]=math.atan(slope)
# exposed rafter tails under canopy
for x in [i*.55-6.5 for i in range(24)]: beam('Exposed rafter end',(x,-5.42,3.86),(x,-5.05,4.0),.10,wood2)
# Pergola right side
for x in [5.0,7.9]:
    for y in [-3.2,.6]: cube('Pergola teak post',(x,y,1.65),(.18,.18,3.3),wood,.02)
for y in [-3.2,.6]: beam('Pergola side beam',(5.0,y,3.25),(7.9,y,3.25),.18,wood)
for x in [5.0+i*.36 for i in range(9)]: beam('Pergola slat',(x,-3.35,3.35),(x,.75,3.35),.12,wood2)
# Boundary wall: brick plinth and white upper band, front with centered dark gate
for xa,xb in [(-9,-2.15),(1.15,9)]:
    length=xb-xa; cx=(xa+xb)/2
    cube('Boundary brick plinth',(cx,-7.0,.48),(length,.42,.95),brick,.025)
    cube('Boundary white upper band',(cx,-7.0,1.48),(length,.42,1.05),white,.025)
    # modelled mortar lines only when brick is the flat-colour fallback (the Poly Haven brick has its own)
    if brick.name not in USED.values():
        for z in [.12,.34,.56,.78]: cube('Brick horizontal mortar',(cx,-7.225,z),(length,.018,.025),mortar)
        for x in [xa+i*.48 for i in range(int(length/.48)+1)]:
            for z in [.23,.45,.67]: cube('Brick vertical mortar',(x+(.24 if int(z*10)%2 else 0),-7.23,z),(.018,.02,.19),mortar)
cube('Dark sliding entrance gate',(-.5,-7.02,1.15),(2.95,.16,2.3),black,.025)
# stone path stepping slabs
for i in range(7): cube('Stone stepping path',(-.5,-8.0-i*.52,.02),(1.8,.42,.10),concrete,.035)
# granite skirting at base of house
cube('Granite house skirting',(0,-4.06,.18),(11.3,.16,.25),concrete,.02)
# sconces and wall uplights
for x in [-3.3,-.1,2.7]:
    cube('Wall sconce',(x,-4.19,2.35),(.16,.12,.34),black,.03); point_light('Warm wall sconce',(x,-4.38,2.25),65,size=.5)
for x in [-7.6,-5.8,-2.0,2.0,5.5,7.7]: point_light('Boundary wall uplight',(x,-7.45,.18),90,size=.45)

# planting beds: Poly Haven shrubs/ferns if available, else the original procedural foliage
for x in [-7.4,-6.1,-4.6,-3.0,2.0,3.6,5.1,6.8,8.0]:
    cube('Planting bed',(x,-7.85,.05),(1.05,.85,.16),concrete,.06)
    if ph_model(['fern','shrub','plant','bush'],(x+random.uniform(-.2,.2),-7.85,.12),scale=random.uniform(.8,1.3),label='bed_plant'): continue
    for j in range(4):
        px=x+random.uniform(-.35,.35); py=-7.8+random.uniform(-.25,.25); h=random.uniform(.55,1.15)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=1, location=(px,py,.18+h*.48)); ob=bpy.context.object; ob.name='Heliconia tropical foliage'; ob.scale=(.12,.10,h*.55); ob.data.materials.append(leaf if j%2 else leaf2)
        ob.rotation_euler[1]=random.uniform(-.6,.6)

# palms: Poly Haven palm model if found, otherwise trunk + radial fronds
for px,py,height in [(-10,-1,8.5),(10,3,9.5),(-8,5,7.5),(8,7,8)]:
    if ph_model(['palm','coconut','palm tree'],(px,py,0),scale=height/8.0,label='palm'): continue
    beam('Coconut palm trunk',(px,py,0),(px+.15,py,height),.32,wood2)
    top=Vector((px+.15,py,height))
    for k in range(9):
        ang=2*math.pi*k/9; end=top+Vector((math.cos(ang)*2.6,math.sin(ang)*2.6,-1.25+random.uniform(-.25,.25)))
        beam('Palm frond stem',top,end,.055,leaf2)
        for q in range(1,9):
            t=q/9; p=top.lerp(end,t); side=Vector((-math.sin(ang),math.cos(ang),0))
            for sign in [-1,1]:
                tip=p+side*sign*(.45*(1-t)) + Vector((0,0,-.18))
                beam('Palm leaflet',p,tip,.035,leaf)
# leafy tree left foreground: Poly Haven tree if found, otherwise the simple blob canopy
if not ph_model(['tree','jacaranda','tropical tree'],(-11,1.5,0),scale=1.3,label='tree'):
    for i in range(38):
        x=-11+random.uniform(-2,2); y=random.uniform(-1,4); z=random.uniform(3.5,7.0)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1,radius=random.uniform(.35,.75),location=(x,y,z)); ob=bpy.context.object; ob.name='Tree canopy leaves'; ob.scale=(1.0,.8,.85); ob.data.materials.append(leaf if i%3 else leaf2)
# the black SUV parked under the porch in the reference (only if Poly Haven has a car model)
ph_model(['car','suv','vehicle'],(.2,-5.6,0),scale=1.0,rot=90,label='car')
# warm interior glow behind glass
for x in [-4.2,-2.55,-.85]: point_light('Interior warm glow',(x,-3.5,1.9),110,color=(1,.58,.28),size=1.0)

# ------------------------------------------------------------------ sky + lighting
scene=bpy.context.scene
sky=None
if USE_POLYHAVEN:
    try:
        sky_id=ph.find_best('hdris',['sunset','evening','dusk','golden hour','sunrise'])
        if sky_id:
            bh.set_hdri(ph.download_hdri(sky_id,HDRI_RES),strength=1.0,rotation_z_deg=200); sky=sky_id; USED[sky_id]='sky HDRI'
    except Exception as e: print(f'[polyhaven] HDRI: {e}')
if not sky:
    world=scene.world or bpy.data.worlds.new('Sunset world'); scene.world=world; world.use_nodes=True
    bg=world.node_tree.nodes.get('Background'); bg.inputs['Color'].default_value=(.19,.25,.42,1); bg.inputs['Strength'].default_value=.35
ld=bpy.data.lights.new('Sunset area light','AREA'); ld.energy=900 if sky else 1800; ld.shape='DISK'; ld.size=8; sun=bpy.data.objects.new('Sunset area light',ld); bpy.context.collection.objects.link(sun); sun.location=(-8,-3,11); sun.rotation_euler=(math.radians(25),0,math.radians(-28))
# camera
bpy.ops.object.camera_add(location=(14,-22,8.0)); cam=bpy.context.object; cam.name='Hero architectural camera'; target=Vector((0,-1.0,3.0)); cam.rotation_euler=(target-Vector(cam.location)).to_track_quat('-Z','Y').to_euler(); cam.data.lens=30; scene.camera=cam
# render settings
scene.render.engine='CYCLES'; scene.cycles.samples=64
scene.render.resolution_x=1600; scene.render.resolution_y=1000; scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'; scene.render.filepath=str(OUT_DIR/'Kavini_Villa_Render.png')
scene.view_settings.view_transform='AgX'; scene.render.film_transparent=False
bpy.ops.object.select_all(action='DESELECT')
out=str(OUT_DIR/'Kavini_Villa.blend'); bpy.ops.wm.save_as_mainfile(filepath=out)
print('Created Kavini Villa scene:',out)
print('Poly Haven assets used (CC0, attribution optional):')
for k,v in USED.items(): print(f'  https://polyhaven.com/a/{k}  <- {v}')
