// Zod schema for Strata scene files. Structure only; references, keyframe
// order and value shapes are checked in validate.js.
import { z } from 'zod';
import { BLEND_MODES, EASES, WARP_STYLES } from './catalog.js';

export { BLEND_MODES, EASES };

const num = z.number();
const vec2 = z.tuple([num, num]);
const vec3 = z.tuple([num, num, num]);
const color = z.string().min(1).describe('CSS color; hex (#rgb, #rrggbb, #rrggbbaa) interpolates when animated');
const ease = z.union([z.enum(EASES), z.tuple([num, num, num, num])]);

/** A constant value, or {keyframes:[{t, v, ease?}]} with t in layer frames. */
const animCache = new Map();
export function anim(inner) {
  // One shared instance per value type, so the JSON Schema can reference it.
  if (!animCache.has(inner)) {
    const keyframe = z.strictObject({ t: num, v: inner, ease: ease.optional() });
    const keyframes = z.array(keyframe).min(1);
    const expression = z.strictObject({
      expr: z.string().min(1).describe('formula for the value; sees value, time, frame, wiggle(), loopOut(), layer("id")... (see the Expressions guide)'),
      value: inner.optional().describe('the value the formula starts from (when there are no keyframes)'),
      keyframes: keyframes.optional(),
    });
    animCache.set(inner, z.union([inner, z.strictObject({ keyframes }), expression]));
  }
  return animCache.get(inner);
}

const transform = z.strictObject({
  anchor: anim(vec2).optional(),
  position: anim(vec2).optional(),
  scale: anim(vec2).optional().describe('percent, [100,100] = natural size'),
  rotation: anim(num).optional().describe('degrees, clockwise'),
  opacity: anim(num).optional().describe('0-100'),
  motionPath: z.strictObject({
    d: z.string().describe('SVG path data, in the parent\'s space (comp space with no parent)'),
    progress: anim(num).describe('0-100: how far along the path (by length) the layer is'),
    orient: z.boolean().optional().describe('turn the layer to face along the path (adds to rotation)'),
  }).optional().describe('the layer rides along a path; takes the place of position'),
  rotationX: anim(num).optional().describe('3D tilt in degrees: positive leans the top edge away, about the anchor'),
  rotationY: anim(num).optional().describe('3D turn in degrees: positive swings the right edge away, about the anchor'),
  perspective: anim(z.number().positive()).optional().describe('px from the viewer for rotationX/Y (default 1.39 x comp width; smaller = stronger)'),
});


const effect = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('blur'), radius: anim(num) }),
  z.strictObject({ type: z.literal('dropShadow'), offset: anim(vec2).optional(), blur: anim(num).optional(), color: anim(color).optional() }),
  z.strictObject({ type: z.literal('glow'), radius: anim(num).optional(), color: anim(color).optional(), intensity: anim(num).optional() }),
  z.strictObject({
    type: z.literal('adjust'),
    brightness: anim(num).optional().describe('percent, 100 = unchanged'),
    contrast: anim(num).optional().describe('percent, 100 = unchanged'),
    saturation: anim(num).optional().describe('percent, 100 = unchanged'),
    hueRotate: anim(num).optional().describe('degrees'),
  }),
  z.strictObject({ type: z.literal('fill'), color: anim(color) }),
  z.strictObject({
    type: z.literal('noise'),
    amount: anim(num).optional().describe('0-100: how far each pixel is pushed lighter or darker (default 10); new grain every frame'),
    colored: z.boolean().optional().describe('separate grain per colour channel (default false: grey grain)'),
  }),
  z.strictObject({
    type: z.literal('turbulentDisplace'),
    amount: anim(num).optional().describe('px the picture is pushed around, at most about this far (default 50)'),
    size: anim(num).optional().describe('px across one swirl of the turbulence (default 100); small = fine ripples'),
    complexity: anim(num).optional().describe('1-10 layers of detail (default 1)'),
    evolution: anim(num).optional().describe('degrees: turning it changes the turbulence smoothly; animate it (e.g. { "expr": "time * 360" }) to make it boil'),
  }),
  z.strictObject({
    type: z.literal('roughenEdges'),
    border: anim(num).optional().describe('px: how deep into and out of the edge the roughness reaches (default 8)'),
    sharpness: anim(num).optional().describe('0-10: soft to crisp ragged edges (default 1)'),
    size: anim(num).optional().describe('px across one bump of the edge (default 30); small = fine, gritty edges'),
    complexity: anim(num).optional().describe('1-10 layers of detail (default 3)'),
    evolution: anim(num).optional().describe('degrees; animate it to make the edges crawl'),
  }),
  z.strictObject({
    type: z.literal('halftone'),
    size: anim(num).optional().describe('px between dot centres (default 10)'),
    angle: anim(num).optional().describe('degrees the dot grid is turned (default 45)'),
    source: z.enum(['luma', 'alpha']).optional().describe('luma (default): dots as big as the picture is dark; alpha: as big as it is solid'),
    color: anim(color).optional().describe('ink colour of the dots (default: the picture\'s own colour under each dot)'),
  }),
  z.strictObject({
    type: z.literal('rgbSplit'),
    offset: anim(vec2).optional().describe('px the red is pushed (and the blue pulled the other way), default [6, 0]: out-of-register print'),
  }),
  z.strictObject({
    type: z.literal('warp'),
    style: z.enum(WARP_STYLES).optional().describe('shape of the bend (default arc)'),
    bend: anim(num).optional().describe('-100..100: how far, and which way (default 50)'),
    horizontal: z.boolean().optional().describe('bend along the width (default true) or, false, along the height'),
  }),
  z.strictObject({
    type: z.literal('venetianBlinds'),
    completion: anim(num).optional().describe('0-100: how much of each stripe is cut away (0 = none, 100 = all)'),
    direction: anim(num).optional().describe('degrees: 0 cuts horizontal stripes, 90 vertical, 45 diagonal'),
    width: anim(num).optional().describe('px per stripe (default 20)'),
    feather: anim(num).optional().describe('px of soft edge on each cut (default 0)'),
  }),
  z.strictObject({
    type: z.literal('plugin'),
    plugin: z.string().describe('id of an "effect" asset (a plugin .json file)'),
    params: z.record(z.string(), z.unknown()).optional().describe('values for the plugin\'s parameters (animatable); unset ones use the plugin defaults'),
  }),
  z.strictObject({
    type: z.literal('chromaKey'),
    color: anim(color).optional().describe('screen color to remove, hex (default #00ff00)'),
    tolerance: anim(num).optional().describe('0-100: how much of the screen is removed (default 30)'),
    softness: anim(num).optional().describe('0-100: width of the soft edge (default 20)'),
    spill: anim(num).optional().describe('0-100: removes screen-colored fringes from what is kept (default 50)'),
  }),
  z.strictObject({
    type: z.literal('lumaKey'),
    remove: z.enum(['dark', 'light']).optional().describe('which end to make transparent (default dark)'),
    threshold: anim(num).optional().describe('0-100 brightness where the cut sits (default 50)'),
    softness: anim(num).optional().describe('0-100 width of the soft edge (default 10)'),
  }),
]);

// The outline of a shape layer, and of each shape that cuts it.
const geomFields = {
  kind: z.enum(['rect', 'ellipse', 'path', 'star', 'polygon']),
  size: anim(vec2).optional().describe('rect/ellipse width,height; centered on layer origin'),
  radius: anim(num).optional().describe('rect corner radius'),
  d: anim(z.string()).optional().describe('SVG path data, for kind "path"'),
  points: anim(z.number().min(2)).optional().describe('star: number of points (default 5); polygon: number of corners (min 3)'),
  outerRadius: anim(z.number().min(0)).optional().describe('star/polygon: px from the centre to each point or corner (default 50)'),
  innerRadius: anim(z.number().min(0)).optional().describe('star: px from the centre to the dips between points (default 40% of outerRadius)'),
  roundness: anim(num).optional().describe('star/polygon: 0-100, bows the outline through the points into curves'),
  innerRoundness: anim(num).optional().describe('star: 0-100, the same for the inner dips'),
};
const cutter = z.strictObject({
  mode: z.enum(['add', 'subtract', 'intersect', 'exclude']).optional().describe('default subtract'),
  ...geomFields,
  position: anim(vec2).optional().describe('centre of this shape in the layer, px'),
  rotation: anim(num).optional().describe('degrees, clockwise'),
  scale: anim(vec2).optional().describe('percent'),
});
const shapeGeom = z.strictObject({
  ...geomFields,
  combine: z.array(cutter).min(1).optional().describe('shapes that add to, cut away from, intersect or exclude this one, in order'),
  roundCorners: anim(z.number().min(0)).optional().describe('px: rounds every sharp corner'),
  wiggle: z.strictObject({
    amount: anim(num).optional().describe('px the outline moves in and out (default 10)'),
    detail: z.number().positive().optional().describe('wiggle points per 100 px of outline (default 6)'),
    speed: anim(z.number().min(0)).optional().describe('wiggles per second (default 2; 0 holds still)'),
    seed: z.int().optional(),
  }).optional().describe('a hand-drawn, moving outline'),
});
const repeat = z.strictObject({
  copies: anim(z.number().min(1)).describe('how many copies, the first in front'),
  offset: anim(num).optional().describe('shifts which step the first copy is at (default 0)'),
  transform: z.strictObject({
    anchor: anim(vec2).optional().describe('point copies turn and scale about, layer px (default 0,0)'),
    position: anim(vec2).optional().describe('px each copy moves from the one before'),
    scale: anim(vec2).optional().describe('percent each copy scales from the one before'),
    rotation: anim(num).optional().describe('degrees each copy turns from the one before'),
  }).optional(),
  startOpacity: anim(num).optional().describe('0-100, the first copy (default 100)'),
  endOpacity: anim(num).optional().describe('0-100, the last copy (default 100)'),
});

const mask = z.strictObject({
  path: z.union([anim(z.string()), z.strictObject({
    kind: z.enum(['rect', 'ellipse']),
    size: anim(vec2),
    position: anim(vec2).optional().describe('center, in layer space'),
    radius: anim(num).optional(),
  })]),
  mode: z.enum(['add', 'subtract', 'intersect']).optional(),
  feather: anim(num).optional(),
  opacity: anim(num).optional(),
  inverted: z.boolean().optional(),
});

// A gradient goes wherever a fill or stroke colour does. Points are in layer space; left out, they span the
// layer's own box (left to right for linear; centred, reaching the far side, for radial).
const gradientStop = z.strictObject({
  at: anim(num).describe('0 to 100, percent along the gradient'),
  color: anim(color),
});
export const gradient = z.strictObject({
  gradient: z.enum(['linear', 'radial']),
  stops: z.array(gradientStop).min(2).describe('two or more, in order of `at`'),
  start: anim(vec2).optional().describe('linear: where the first stop sits, layer px'),
  end: anim(vec2).optional().describe('linear: where the last stop sits, layer px'),
  center: anim(vec2).optional().describe('radial: centre, layer px'),
  radius: anim(num).optional().describe('radial: px from the centre to the last stop'),
}).describe('linear or radial gradient');
const paint = z.union([anim(color), gradient]);

const stroke = z.strictObject({
  color: paint,
  width: anim(num).optional(),
  trimStart: anim(num).optional().describe('0-100 percent of path length'),
  trimEnd: anim(num).optional().describe('0-100 percent of path length'),
  dash: z.array(z.number().min(0)).min(1).optional().describe('px on, px off, ... repeating along the stroke'),
  dashOffset: anim(num).optional().describe('px the dashes slide along the stroke'),
  cap: z.enum(['butt', 'round', 'square']).optional(),
  join: z.enum(['miter', 'round', 'bevel']).optional(),
});

const textAnimator = z.strictObject({
  name: z.string().optional(),
  based: z.enum(['chars', 'words', 'lines']).optional().describe('unit the selector steps through (chars skips spaces); default chars'),
  stagger: z.strictObject({
    from: num.optional().describe('layer frame the first unit starts (default 0)'),
    duration: num.positive().describe('frames each unit takes'),
    delay: num.optional().describe('frames between one unit starting and the next (default 2)'),
    order: z.enum(['forward', 'reverse', 'center', 'edges', 'random']).optional(),
    seed: z.int().optional().describe('for order "random"'),
    ease: ease.optional().describe('per unit (default easeOut)'),
    direction: z.enum(['in', 'out']).optional().describe('in (default): units start with the properties applied and ease to normal; out: the reverse'),
  }).optional().describe('time-based selector: units animate one after another'),
  range: z.strictObject({
    start: anim(num).optional().describe('percent of units (default 0)'),
    end: anim(num).optional().describe('percent of units (default 100)'),
    offset: anim(num).optional().describe('percent added to start and end (default 0); animate it to sweep'),
    shape: z.enum(['square', 'rampUp', 'rampDown', 'triangle', 'round', 'smooth']).optional(),
    order: z.enum(['forward', 'reverse', 'random']).optional(),
    seed: z.int().optional(),
  }).optional().describe('range selector: units between start and end are affected'),
  amount: anim(num).optional().describe('percent strength of the whole animator (default 100)'),
  position: anim(vec2).optional().describe('offset in px at full selection'),
  scale: anim(vec2).optional().describe('percent at full selection'),
  rotation: anim(num).optional().describe('degrees at full selection'),
  opacity: anim(num).optional().describe('0-100 at full selection'),
  color: anim(color).optional().describe('fill color at full selection'),
  tracking: anim(num).optional().describe('extra px after each selected unit'),
  blur: anim(num).optional().describe('px at full selection'),
});

const timeRemap = anim(num).describe('seconds of the footage or composition shown at each layer frame: keyframe it to slow, speed up, freeze or reverse; { "keyframes": [...], "expr": "loopOut()" } loops it');

const common = {
  id: z.string().min(1),
  name: z.string().optional(),
  in: num.optional().describe('first comp frame the layer is visible (inclusive)'),
  out: num.optional().describe('comp frame the layer stops (exclusive)'),
  startOffset: num.optional().describe('layer time 0 happens at this comp frame; keyframes use layer time'),
  parent: z.string().optional(),
  visible: z.boolean().optional(),
  transform: transform.optional(),
  blendMode: z.enum(BLEND_MODES).optional(),
  effects: z.array(effect).optional(),
  masks: z.array(mask).optional(),
  matte: z.strictObject({ layer: z.string(), mode: z.enum(['alpha', 'alphaInverted', 'luma', 'lumaInverted']) }).optional(),
  posterizeTime: z.number().min(0).optional().describe('this layer animates at this many new pictures a second, holding each (12 = on twos at 24 fps); 0 = every frame, even in a posterized composition'),
  adjustment: z.boolean().optional().describe('adjustment layer: its effects apply to everything below it, where the layer has content (a full-frame solid covers all)'),
  motionBlur: z.boolean().optional().describe('when the composition has motionBlur: false opts this layer out (default true)'),
  puppet: z.strictObject({
    pins: z.array(z.strictObject({
      id: z.string().optional(),
      at: vec2.describe('where the pin is stuck, in layer space (e.g. image pixels)'),
      position: anim(vec2).optional().describe('where that point is moved to, in layer space (default: at)'),
    })).min(1),
    mesh: num.min(2).optional().describe('mesh cell size in layer px (default 16; smaller = smoother bends, slower)'),
    rigidity: num.min(0.5).max(4).optional().describe('how local each pin\'s pull is (default 1)'),
  }).optional().describe('bend the layer by moving pins stuck into it'),
};

// ---- 3D (scene3d layer). World units, y up, rotations in degrees (XYZ order).
const geometry3d = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('box'), size: anim(vec3).optional(), radius: anim(num).optional().describe('rounded-edge radius') }),
  z.strictObject({ type: z.literal('sphere'), radius: anim(num).optional() }),
  z.strictObject({ type: z.literal('plane'), size: anim(vec2).optional() }),
  z.strictObject({ type: z.literal('torus'), radius: anim(num).optional(), tube: anim(num).optional(), arc: anim(num).optional().describe('degrees, 360 = full ring') }),
  z.strictObject({ type: z.literal('cylinder'), radiusTop: anim(num).optional(), radiusBottom: anim(num).optional(), height: anim(num).optional() }),
  z.strictObject({ type: z.literal('capsule'), radius: anim(num).optional(), length: anim(num).optional() }),
  z.strictObject({
    type: z.literal('text'), text: anim(z.string()), font: z.string().optional().describe('font asset id (.ttf/.otf); omit for the built-in font'),
    size: anim(num).optional(), depth: anim(num).optional(), bevel: anim(num).optional(), align: z.enum(['left', 'center', 'right']).optional(),
  }),
  z.strictObject({ type: z.literal('svg'), asset: z.string().describe('image asset with an .svg file'), width: anim(num).optional(), depth: anim(num).optional(), bevel: anim(num).optional() }),
  z.strictObject({ type: z.literal('model'), asset: z.string().describe('model asset (.glb)') }),
]);

const material3d = z.strictObject({
  type: z.enum(['standard', 'physical', 'basic', 'shadow']).optional(),
  color: anim(color).optional(),
  roughness: anim(num).optional(),
  metalness: anim(num).optional(),
  emissive: anim(color).optional(),
  emissiveIntensity: anim(num).optional(),
  opacity: anim(num).optional().describe('0-1'),
  transmission: anim(num).optional().describe('0-1, glass (physical)'),
  ior: anim(num).optional(),
  thickness: anim(num).optional(),
  clearcoat: anim(num).optional(),
  map: z.string().optional().describe('image asset used as the color texture'),
  wireframe: z.boolean().optional(),
  flatShading: z.boolean().optional(),
});

const object3d = z.strictObject({
  id: z.string().min(1),
  name: z.string().optional(),
  parent: z.string().optional().describe('id of another object in this scene3d'),
  geometry: geometry3d.optional().describe('omit for an empty group'),
  material: material3d.optional(),
  position: anim(vec3).optional(),
  rotation: anim(vec3).optional().describe('degrees'),
  scale: anim(vec3).optional(),
  visible: z.boolean().optional(),
  castShadow: z.boolean().optional(),
  receiveShadow: z.boolean().optional(),
});

const light3d = z.strictObject({
  id: z.string().optional(),
  type: z.enum(['ambient', 'hemisphere', 'directional', 'point', 'spot']),
  color: anim(color).optional(),
  groundColor: anim(color).optional().describe('hemisphere'),
  intensity: anim(num).optional(),
  position: anim(vec3).optional(),
  target: anim(vec3).optional(),
  distance: anim(num).optional(),
  angle: anim(num).optional().describe('spot cone, degrees'),
  penumbra: anim(num).optional(),
  castShadow: z.boolean().optional(),
});

const camera3d = z.strictObject({
  position: anim(vec3).optional(),
  target: anim(vec3).optional(),
  fov: anim(num).optional().describe('vertical, degrees'),
  roll: anim(num).optional().describe('degrees'),
  near: num.optional(),
  far: num.optional(),
  dof: z.strictObject({
    focus: anim(num).describe('distance from the camera that is sharp'),
    blur: anim(num).optional().describe('blur radius in px far behind the focus plane'),
  }).optional(),
});

const scene3dFields = {
  size: vec2.optional().describe('render size in px; default comp size'),
  camera: camera3d.optional(),
  environment: z.strictObject({
    preset: z.enum(['studio', 'none']).optional(),
    map: z.string().optional().describe('hdr asset: a panorama that lights the scene and shows in reflections (replaces preset)'),
    rotation: anim(num).optional().describe('turns the panorama around the vertical axis, degrees'),
    intensity: anim(num).optional(),
  }).optional(),
  background: anim(color).optional().describe('omit for transparent'),
  exposure: anim(num).optional(),
  toneMapping: z.enum(['aces', 'neutral', 'none']).optional(),
  fog: z.strictObject({ color: anim(color), near: anim(num), far: anim(num) }).optional(),
  lights: z.array(light3d).optional(),
  objects: z.array(object3d),
};

export const layerSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...common, type: z.literal('null') }),
  z.strictObject({ ...common, type: z.literal('solid'), color: paint, size: vec2.optional() }),
  z.strictObject({ ...common, type: z.literal('shape'), shape: shapeGeom, fill: paint.optional(), stroke: stroke.optional(), repeat: repeat.optional().describe('copies of the shape, each stepped by the transform') }),
  z.strictObject({
    ...common,
    type: z.literal('text'),
    text: anim(z.string()),
    fontFamily: z.string().optional(),
    fontSize: anim(num).optional(),
    fontWeight: z.union([num, z.string()]).optional(),
    fontStyle: z.enum(['normal', 'italic']).optional(),
    color: paint.optional(),
    align: z.enum(['left', 'center', 'right']).optional(),
    tracking: anim(num).optional().describe('extra px between characters'),
    lineHeight: num.optional().describe('multiple of fontSize'),
    reveal: anim(num).optional().describe('0-100 percent of characters shown (typewriter)'),
    stroke: z.strictObject({ color: paint, width: anim(num).optional() }).optional(),
    animators: z.array(textAnimator).optional().describe('per-character/word/line animation, applied in order'),
  }),
  z.strictObject({ ...common, type: z.literal('image'), asset: z.string() }),
  z.strictObject({ ...common, type: z.literal('video'), asset: z.string(), loop: z.boolean().optional(), timeRemap: timeRemap.optional() }),
  z.strictObject({ ...common, type: z.literal('precomp'), composition: z.string(), timeRemap: timeRemap.optional() }),
  z.strictObject({ ...common, type: z.literal('scene3d'), ...scene3dFields }),
]);

const composition = z.strictObject({
  width: z.int().positive(),
  height: z.int().positive(),
  fps: z.number().positive(),
  duration: z.int().positive().describe('frames'),
  background: color.optional(),
  motionBlur: z.strictObject({
    samples: z.int().min(2).max(64).optional().describe('moments blended per frame (default 8); more = smoother, slower'),
    shutter: z.number().min(0).max(720).optional().describe('shutter angle in degrees (default 180 = half a frame of motion)'),
  }).optional().describe('blur moving layers along their motion'),
  posterizeTime: z.number().positive().optional().describe('animate every layer at this many new pictures a second (e.g. 12 or 15 for "on twos"), holding each in between; a layer\'s own posterizeTime wins'),
  layers: z.array(layerSchema),
});

const asset = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('image'), src: z.string() }),
  z.strictObject({ type: z.literal('video'), src: z.string() }),
  z.strictObject({ type: z.literal('model'), src: z.string().describe('.glb file') }),
  z.strictObject({ type: z.literal('effect'), src: z.string().describe('effect plugin .json: params and a GLSL effect() function') }),
  z.strictObject({ type: z.literal('hdr'), src: z.string().describe('.hdr equirectangular panorama, for 3D environment lighting') }),
  z.strictObject({ type: z.literal('font'), src: z.string(), family: z.string(), weight: z.union([num, z.string()]).optional(), style: z.string().optional() }),
]);

export const sceneSchema = z.strictObject({
  $schema: z.string().optional(),
  version: z.literal(1),
  main: z.string(),
  bitDepth: z.union([z.literal(8), z.literal(16)]).optional().describe('bits per channel while compositing: 8 (default) or 16 (half float, for smooth gradients without banding)'),
  assets: z.record(z.string(), asset).optional(),
  // Template controls (see controls.js); checked and filled in before the rest of the scene is validated.
  controls: z.record(z.string(), z.looseObject({ type: z.string(), default: z.unknown() })).optional(),
  compositions: z.record(z.string(), composition),
});
