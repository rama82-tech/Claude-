// Photoshop import: turns a layered .psd into a Strata scene. Pixel layers become PNG image layers in place,
// text layers become editable text layers, groups become null parents, and opacity, visibility, blend modes
// and drop shadows carry over. Everything else (adjustment layers, layer masks...) is listed in `warnings`.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { readPsd, initializeCanvas } from 'ag-psd';
import pngjs from 'pngjs';

// Layer pixels are read as plain RGBA arrays; ag-psd still asks for its image-data factory, and fails silently without one.
const imageData = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
let ready = false;
function ensureReader() {
  if (ready) return;
  ready = true;
  initializeCanvas((width, height) => ({ width, height, getContext: () => ({ createImageData: imageData, getImageData: (x, y, w, h) => imageData(w, h), putImageData() {}, drawImage() {} }) }), imageData);
}

const BLEND = {
  'normal': 'normal', 'pass through': 'normal', 'multiply': 'multiply', 'screen': 'screen', 'overlay': 'overlay',
  'darken': 'darken', 'lighten': 'lighten', 'color dodge': 'colorDodge', 'color burn': 'colorBurn',
  'hard light': 'hardLight', 'soft light': 'softLight', 'difference': 'difference', 'exclusion': 'exclusion',
  'hue': 'hue', 'saturation': 'saturation', 'color': 'color', 'luminosity': 'luminosity', 'linear dodge': 'add',
};
const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const toHex = (c, alpha = 1) => (c ? `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${alpha < 1 ? hex2(alpha * 255) : ''}` : '#000000');
const round = (n) => Math.round(n * 100) / 100;

/** Crops fully transparent borders; returns { png, left, top, width, height } or null when the layer is empty. */
function trimmed(img, left, top) {
  const { width: w, height: h, data } = img;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const png = new pngjs.PNG({ width: cw, height: ch });
  for (let y = 0; y < ch; y++) {
    const from = ((y + y0) * w + x0) * 4;
    png.data.set(data.subarray(from, from + cw * 4), y * cw * 4);
  }
  return { png: pngjs.PNG.sync.write(png), left: left + x0, top: top + y0, width: cw, height: ch };
}

/** The Strata text layer for a Photoshop text layer (point text; box text is placed by its first line). */
function textLayer(L, base) {
  const t = L.text, st = t.style ?? {}, para = t.paragraphStyle ?? {};
  const [xx = 1, xy = 0, yx = 0, yy = 1, tx = L.left ?? 0, ty = L.bottom ?? 0] = t.transform ?? [];
  const k = Math.sqrt(Math.abs(xx * yy - xy * yx)) || 1;
  const size = (st.fontSize ?? 24) * k;
  const lines = String(t.text).replace(/\r\n?/g, '\n').split('\n');
  const leading = st.autoLeading === false && st.leading ? st.leading * k : size * 1.2;
  const font = st.font?.name ?? '';
  const align = { left: 'left', center: 'center', right: 'right' }[para.justification] ?? 'left';
  // Photoshop places the first baseline at (tx, ty); Strata centers the block on its origin.
  const y = ty - size * 0.35 + ((lines.length - 1) * leading) / 2;
  const out = {
    ...base, type: 'text', text: lines.join('\n'), fontSize: round(size),
    fontWeight: /black|heavy/i.test(font) ? 900 : /extrabold/i.test(font) ? 800 : /semibold|demibold/i.test(font) ? 600 : /bold/i.test(font) ? 700 : /medium/i.test(font) ? 500 : /light/i.test(font) ? 300 : 400,
    color: toHex(st.fillColor), align, lineHeight: round(leading / size),
  };
  const family = font.replace(/[-_ ]?(Regular|Bold|Black|Heavy|ExtraBold|SemiBold|DemiBold|Medium|Light|Italic|MT|PS)+$/gi, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  if (family) out.fontFamily = `${family}, sans-serif`;
  if (/italic|oblique/i.test(font)) out.fontStyle = 'italic';
  if (st.tracking) out.tracking = round((st.tracking / 1000) * size);
  out.transform.position = [round(tx), round(y)];
  const rot = (Math.atan2(xy, xx) * 180) / Math.PI;
  if (Math.abs(rot) > 0.01) out.transform.rotation = round(rot);
  return out;
}

/** Photoshop's drop shadow, as a Strata dropShadow effect. */
function dropShadow(fx) {
  const ds = fx?.dropShadow?.find?.((d) => d.enabled !== false) ?? (fx?.dropShadow?.enabled !== false ? fx?.dropShadow : null);
  if (!ds || Array.isArray(ds)) return null;
  const angle = ((ds.angle ?? 120) * Math.PI) / 180, dist = ds.distance?.value ?? 5;
  return { type: 'dropShadow', offset: [round(-Math.cos(angle) * dist), round(Math.sin(angle) * dist)], blur: round((ds.size?.value ?? 5) / 2), color: toHex(ds.color, ds.opacity ?? 0.75) };
}

/**
 * Reads `psdFile` and writes a scene next to it (or at `out`), with one PNG per pixel layer in `<name>-layers/`.
 * @returns {{ file: string, scene: object, layers: number, warnings: string[] }}
 */
export function importPsd(psdFile, { out, fps = 30, duration = 90, write = true } = {}) {
  psdFile = resolve(psdFile);
  ensureReader();
  const psd = readPsd(readFileSync(psdFile), { useImageData: true, skipCompositeImageData: true, skipThumbnail: true });
  const name = basename(psdFile, extname(psdFile));
  const file = resolve(out ?? join(dirname(psdFile), `${name}.json`));
  const layerDir = join(dirname(file), `${name}-layers`);
  if (write) mkdirSync(layerDir, { recursive: true });
  const warnings = [], layers = [], assets = {}, used = new Set();
  const idFor = (n) => {
    const slug = String(n || 'layer').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'layer';
    let id = slug, i = 2;
    while (used.has(id)) id = `${slug}-${i++}`;
    used.add(id);
    return id;
  };

  // Photoshop lists children bottom first; Strata's layer 0 is the top, so walk the tree top first.
  function walk(children, parent, opacity, path) {
    for (const L of [...(children ?? [])].reverse()) {
      const where = [...path, L.name ?? 'layer'].join(' / ');
      const op = opacity * (L.opacity ?? 1);
      const base = { id: idFor(L.name), name: L.name, ...(parent ? { parent } : {}), transform: {} };
      if (L.hidden) base.visible = false;
      if (Math.abs(op - 1) > 1e-3) base.transform.opacity = Math.round(op * 100);
      const blend = BLEND[L.blendMode ?? 'normal'];
      if (blend === undefined) warnings.push(`${where}: blend mode "${L.blendMode}" has no match; using normal`);
      else if (blend !== 'normal') base.blendMode = blend;
      const shadow = dropShadow(L.effects);
      if (shadow) base.effects = [shadow];
      for (const k of Object.keys(L.effects ?? {})) if (!['dropShadow', 'scale', 'disabled'].includes(k)) warnings.push(`${where}: layer style "${k}" is not imported`);
      if (L.mask && !L.mask.disabled) warnings.push(`${where}: layer mask is not imported (the layer shows unmasked)`);
      if (L.adjustment) { warnings.push(`${where}: adjustment layer skipped`); used.delete(base.id); continue; }

      if (L.children) {
        // A group: a null at the origin, so its children keep comp coordinates. Its opacity and hidden state
        // pass down to the children (a parent's opacity does not).
        layers.push({ ...base, type: 'null', transform: { position: [0, 0] }, effects: undefined, blendMode: undefined });
        if (blend && blend !== 'normal') warnings.push(`${where}: a group's blend mode applies to each child`);
        walk(L.children, base.id, L.hidden ? 0 : op, [...path, L.name]);
        continue;
      }
      if (opacity === 0) base.visible = false;
      if (L.text) { layers.push(textLayer(L, base)); continue; }
      const img = L.imageData;
      const t = img && trimmed(img, L.left ?? 0, L.top ?? 0);
      if (!t) { warnings.push(`${where}: empty layer skipped`); used.delete(base.id); continue; }
      const png = `${base.id}.png`;
      if (write) writeFileSync(join(layerDir, png), t.png);
      assets[base.id] = { type: 'image', src: relative(dirname(file), join(layerDir, png)).split('\\').join('/') };
      base.transform.position = [t.left + t.width / 2, t.top + t.height / 2];
      layers.push({ ...base, type: 'image', asset: base.id });
    }
  }
  walk(psd.children, null, 1, []);
  for (const l of layers) {
    for (const k of Object.keys(l)) if (l[k] === undefined) delete l[k];
    if (l.transform && !Object.keys(l.transform).length) delete l.transform;
  }
  const scene = {
    version: 1, main: 'main', assets,
    compositions: { main: { width: psd.width, height: psd.height, fps, duration, layers } },
  };
  if (write) writeFileSync(file, `${JSON.stringify(scene, null, 2)}\n`);
  return { file, scene, layers: layers.length, warnings };
}
