// Zod schema for Strata scene files. Structure only; references, keyframe
// order and value shapes are checked in validate.js.
import { z } from 'zod';

const num = z.number();
const vec2 = z.tuple([num, num]);
const color = z.string().min(1).describe('CSS color; hex (#rgb, #rrggbb, #rrggbbaa) interpolates when animated');
export const EASES = ['linear', 'hold', 'easeIn', 'easeOut', 'easeInOut'];
const ease = z.union([z.enum(EASES), z.tuple([num, num, num, num])]);

/** A constant value, or {keyframes:[{t, v, ease?}]} with t in layer frames. */
export function anim(inner) {
  const keyframe = z.strictObject({ t: num, v: inner, ease: ease.optional() });
  return z.union([inner, z.strictObject({ keyframes: z.array(keyframe).min(1) })]);
}

const transform = z.strictObject({
  anchor: anim(vec2).optional(),
  position: anim(vec2).optional(),
  scale: anim(vec2).optional().describe('percent, [100,100] = natural size'),
  rotation: anim(num).optional().describe('degrees, clockwise'),
  opacity: anim(num).optional().describe('0-100'),
});

export const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'colorDodge', 'colorBurn',
  'hardLight', 'softLight', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'add'];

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
]);

const shapeGeom = z.strictObject({
  kind: z.enum(['rect', 'ellipse', 'path']),
  size: anim(vec2).optional().describe('rect/ellipse width,height; centered on layer origin'),
  radius: anim(num).optional().describe('rect corner radius'),
  d: anim(z.string()).optional().describe('SVG path data, for kind "path"'),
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

const stroke = z.strictObject({
  color: anim(color),
  width: anim(num).optional(),
  trimStart: anim(num).optional().describe('0-100 percent of path length'),
  trimEnd: anim(num).optional().describe('0-100 percent of path length'),
  cap: z.enum(['butt', 'round', 'square']).optional(),
  join: z.enum(['miter', 'round', 'bevel']).optional(),
});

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
};

export const layerSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...common, type: z.literal('null') }),
  z.strictObject({ ...common, type: z.literal('solid'), color: anim(color), size: vec2.optional() }),
  z.strictObject({ ...common, type: z.literal('shape'), shape: shapeGeom, fill: anim(color).optional(), stroke: stroke.optional() }),
  z.strictObject({
    ...common,
    type: z.literal('text'),
    text: anim(z.string()),
    fontFamily: z.string().optional(),
    fontSize: anim(num).optional(),
    fontWeight: z.union([num, z.string()]).optional(),
    fontStyle: z.enum(['normal', 'italic']).optional(),
    color: anim(color).optional(),
    align: z.enum(['left', 'center', 'right']).optional(),
    tracking: anim(num).optional().describe('extra px between characters'),
    lineHeight: num.optional().describe('multiple of fontSize'),
    reveal: anim(num).optional().describe('0-100 percent of characters shown (typewriter)'),
    stroke: z.strictObject({ color: anim(color), width: anim(num).optional() }).optional(),
  }),
  z.strictObject({ ...common, type: z.literal('image'), asset: z.string() }),
  z.strictObject({ ...common, type: z.literal('video'), asset: z.string(), loop: z.boolean().optional() }),
  z.strictObject({ ...common, type: z.literal('precomp'), composition: z.string() }),
]);

const composition = z.strictObject({
  width: z.int().positive(),
  height: z.int().positive(),
  fps: z.number().positive(),
  duration: z.int().positive().describe('frames'),
  background: color.optional(),
  layers: z.array(layerSchema),
});

const asset = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('image'), src: z.string() }),
  z.strictObject({ type: z.literal('video'), src: z.string() }),
  z.strictObject({ type: z.literal('font'), src: z.string(), family: z.string(), weight: z.union([num, z.string()]).optional(), style: z.string().optional() }),
]);

export const sceneSchema = z.strictObject({
  $schema: z.string().optional(),
  version: z.literal(1),
  main: z.string(),
  assets: z.record(z.string(), asset).optional(),
  compositions: z.record(z.string(), composition),
});
