// Text to shapes: turns a text layer into one shape layer per letter, each outline taken from the font file, laid out
// exactly as the text was drawn. The text layer becomes a null in the same place that the letters are parented to,
// so anything that followed the text still does. Each letter's anchor is its own centre (ready to scale and spin).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import opentype from 'opentype.js';
import { validateScene } from './validate.js';
import { valueAt, isAnimated, isExpr } from './interpolate.js';
import { svgToShapes, shapesBox } from './pathops.js';

const fonts = new Map();
function loadFont(file) {
  if (!fonts.has(file)) { const b = readFileSync(file); fonts.set(file, opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))); }
  return fonts.get(file);
}
const WEIGHTS = { normal: 400, bold: 700 };
const weightOf = (w) => Number(WEIGHTS[w] ?? w ?? 400);

/** The font asset for a text layer's family, weight and style (the nearest weight). */
function fontFor(scene, L, baseDir) {
  const family = String(L.fontFamily).split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase();
  const cands = Object.values(scene.assets ?? {}).filter((a) => a.type === 'font' && a.family.toLowerCase() === family);
  if (!cands.length) throw new Error(`text-to-shapes needs the outlines of "${L.fontFamily}": add a font asset (.ttf/.otf) with family "${L.fontFamily}"`);
  const style = (a) => ((a.style ?? 'normal') === (L.fontStyle ?? 'normal') ? 0 : 1000);
  const best = cands.sort((a, b) => style(a) + Math.abs(weightOf(a.weight) - weightOf(L.fontWeight)) - style(b) - Math.abs(weightOf(b.weight) - weightOf(L.fontWeight)))[0];
  return loadFont(resolve(baseDir ?? '.', best.src));
}

const r3 = (n) => Math.round(n * 1000) / 1000;
const LETTER_ID = /[^A-Za-z0-9_]/g;

/**
 * @param {object} scene raw scene (not changed)
 * @param {{ comp?: string, layer: string, baseDir?: string }} o
 * @returns {{ scene: object, layers: string[], warnings: string[] }} the new scene and the letter layer ids, in reading order
 */
export function textToShapes(scene, { comp, layer, baseDir } = {}) {
  const v = validateScene(scene, { baseDir });
  if (!v.ok) throw new Error(`the scene is not valid:\n${v.errors.join('\n')}`);
  const cid = comp ?? scene.main;
  const raw = structuredClone(scene);
  const rc = raw.compositions[cid];
  if (!rc) throw new Error(`no composition "${cid}"`);
  const idx = rc.layers.findIndex((l) => l.id === layer);
  if (idx < 0) throw new Error(`no layer "${layer}" in "${cid}"`);
  const R = rc.layers[idx];
  const L = v.scene.compositions[cid].layers.find((l) => l.id === layer);
  if (L.type !== 'text') throw new Error(`layer "${layer}" is a ${L.type} layer, not text`);
  const warnings = [];
  const moving = (p) => isAnimated(p) || isExpr(p);
  if (moving(L.text) || moving(L.fontSize) || moving(L.tracking)) warnings.push(`${layer}: animated text, size or tracking: the shapes take their first value`);
  if (L.animators.length) warnings.push(`${layer}: text animators are left out (animate the letter layers instead)`);
  if (moving(L.reveal) || L.reveal !== 100) warnings.push(`${layer}: the typewriter reveal is left out (use Sequence Layers on the letters)`);
  if (R.masks?.length || R.matte) warnings.push(`${layer}: masks and track mattes stay on the null and no longer apply; put them on a precomp of the letters`);

  const font = fontFor(v.scene, L, baseDir);
  const size = valueAt(L.fontSize, 0), tracking = valueAt(L.tracking, 0), scale = size / font.unitsPerEm;
  const text = String(valueAt(L.text, 0));
  const lines = text.split('\n'), lh = size * L.lineHeight;
  // The renderer draws text on its "middle" baseline: the middle of the em square, which the browser splits in
  // proportion to the font's ascent and descent. The alphabetic baseline the outlines use is below it.
  const os2 = font.tables.os2, typo = os2 && os2.fsSelection & 128;
  const ascender = typo ? os2.sTypoAscender : font.tables.hhea.ascender, descender = typo ? os2.sTypoDescender : font.tables.hhea.descender;
  const baseline = ((ascender + descender) / (ascender - descender)) * size / 2;

  const letters = [];
  lines.forEach((line, li) => {
    const glyphs = font.stringToGlyphs(line);
    const adv = glyphs.map((g, n) => g.advanceWidth * scale + (n < glyphs.length - 1 ? font.getKerningValue(g, glyphs[n + 1]) * scale : 0) + tracking);
    const width = adv.reduce((a, b) => a + b, 0);
    let x = L.align === 'center' ? -width / 2 : L.align === 'right' ? -width : 0;
    const y = (li - (lines.length - 1) / 2) * lh + baseline;
    [...line].forEach((ch, n) => {
      const g = glyphs[n];
      const d = g ? g.getPath(x, y, size).toPathData(3) : '';
      x += adv[n] ?? 0;
      if (!d || !ch.trim()) return;
      const [bx, by, bw, bh] = shapesBox(svgToShapes(d));
      const cx = r3(bx + bw / 2), cy = r3(by + bh / 2);
      letters.push({ ch, d: g.getPath(x - (adv[n] ?? 0) - cx, y - cy, size).toPathData(3), at: [cx, cy] });
    });
  });

  const used = new Set(raw.compositions[cid].layers.map((l) => l.id));
  const ids = letters.map(({ ch }) => {
    const base = `${layer}-${ch.replace(LETTER_ID, '') || 'glyph'}`;
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}${n}`;
    used.add(id);
    return id;
  });
  const keep = (k) => (R[k] !== undefined ? { [k]: structuredClone(R[k]) } : {});
  const shapes = letters.map(({ d, at }, n) => ({
    id: ids[n], type: 'shape', parent: layer, ...keep('in'), ...keep('out'), ...keep('startOffset'), ...keep('blendMode'), ...keep('effects'),
    shape: { kind: 'path', d }, fill: structuredClone(R.color ?? '#ffffff'), ...(R.stroke ? { stroke: structuredClone(R.stroke) } : {}),
    // A null passes its transform on but not its opacity, so each letter carries the text's.
    transform: { position: at, ...(R.transform?.opacity !== undefined ? { opacity: structuredClone(R.transform.opacity) } : {}) },
  }));
  const nul = { id: R.id, type: 'null' };
  for (const k of ['in', 'out', 'startOffset', 'parent', 'visible', 'transform', 'masks', 'matte']) if (R[k] !== undefined) nul[k] = R[k];
  rc.layers.splice(idx, 1, ...shapes, nul);
  return { scene: raw, layers: ids, warnings };
}
