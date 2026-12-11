import { createNoise, mulberry32 } from './noise.js';

const PLATEAU_Y = 2;
const WATER_LEVEL = 0;
const SEA_Y = -6;
const SIDEWALK = 3;
const SETBACK = 2;
const GAP = 1.5;

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export const STYLE_HEIGHT = { house: [4, 9], apartment: [12, 35], warehouse: [6, 12], tower: [60, 200] };

function makeHeightAt(noise, size) {
  const half = size / 2;
  const innerHalf = 0.35 * size;
  const coastZ = innerHalf - 0.04 * size;
  const hillAmp = 0.06 * size;
  // the shoreline wanders instead of running dead straight
  const wobble = (x) => size * (0.004 * Math.sin(x * 0.0113 + 1.3) + 0.0022 * Math.sin(x * 0.0291 + 4.1) + 0.001 * Math.sin(x * 0.071 + 0.4));
  return (x, z) => {
    const d = Math.max(Math.abs(x), Math.abs(z));
    const t = smooth(innerHalf, Math.min(half, innerHalf + 0.1 * size), d);
    let h = PLATEAU_Y + hillAmp * t * (0.3 + 0.7 * noise.height(x, z));
    const cz = coastZ + wobble(x);
    h = h + (SEA_Y - h) * smooth(cz, cz + 0.045 * size, z);
    return h;
  };
}

/** Street lines with irregular spacing, symmetric around 0 is not required. */
function streetLines(from, to, rand) {
  const lines = [from];
  let p = from;
  for (;;) {
    p += 64 + rand() * 32;
    if (p > to) break;
    lines.push(p);
  }
  return lines;
}

const lineWidth = (idx) => (idx % 4 === 0 ? 14 : 8);

function pickDistrict(cx, cz, density, rand, innerHalf, coastZ) {
  const dist = Math.hypot(cx, cz) / innerHalf;
  if (cz > coastZ - 0.1 * innerHalf * 2) return 'harbour';
  if (dist < 0.3) return 'downtown';
  if (density > 0.66 && rand() < 0.7) return 'park';
  if (dist > 0.55 && density < 0.38) return 'industrial';
  return 'residential';
}

function lotSize(district) {
  return { downtown: 30, harbour: 40, industrial: 40, residential: 13, park: 0 }[district];
}

function pickStyle(district, lot, rand) {
  if (district === 'downtown') return lot >= 28 && rand() < 0.5 ? 'tower' : 'apartment';
  if (district === 'residential') return rand() < 0.15 ? 'apartment' : 'house';
  return 'warehouse';
}

export function generateCity(seed, opts = {}) {
  const size = opts.size ?? 2000;
  const rand = mulberry32(seed * 7919 + 13);
  const noise = createNoise(seed);
  const heightAt = makeHeightAt(noise, size);
  const innerHalf = 0.35 * size;
  const coastZ = innerHalf - 0.04 * size;

  const xs = streetLines(-innerHalf, innerHalf, rand);
  const zs = streetLines(-innerHalf, coastZ - 0.01 * size, rand);
  const nx = xs.length, nz = zs.length;

  const roadNodes = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) roadNodes.push({ id: j * nx + i, x: xs[i], z: zs[j] });

  const roadEdges = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const id = j * nx + i;
      if (i + 1 < nx) roadEdges.push({ a: id, b: id + 1, width: lineWidth(j), arterial: j % 4 === 0 });
      if (j + 1 < nz) roadEdges.push({ a: id, b: id + nx, width: lineWidth(i), arterial: i % 4 === 0 });
    }
  }

  const blocks = [];
  const buildings = [];
  for (let j = 0; j + 1 < nz; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const x0 = xs[i] + lineWidth(i) / 2 + SIDEWALK, x1 = xs[i + 1] - lineWidth(i + 1) / 2 - SIDEWALK;
      const z0 = zs[j] + lineWidth(j) / 2 + SIDEWALK, z1 = zs[j + 1] - lineWidth(j + 1) / 2 - SIDEWALK;
      const w = x1 - x0, d = z1 - z0;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const density = noise.density(cx, cz);
      const district = pickDistrict(cx, cz, density, rand, innerHalf, coastZ);
      const block = { id: blocks.length, x: cx, z: cz, w, d, district };
      blocks.push(block);
      const ls = lotSize(district);
      if (!ls) continue;

      const ix0 = x0 + SETBACK, iz0 = z0 + SETBACK, iw = w - 2 * SETBACK, id = d - 2 * SETBACK;
      const nlx = Math.max(1, Math.floor(iw / ls)), nlz = Math.max(1, Math.floor(id / ls));
      const lw = iw / nlx, ld = id / nlz;
      for (let a = 0; a < nlx; a++) {
        for (let b = 0; b < nlz; b++) {
          if (rand() < 0.08) continue; // empty lot
          const style = pickStyle(district, Math.min(lw, ld), rand);
          const [hmin, hmax] = STYLE_HEIGHT[style];
          const t = style === 'tower' ? density : rand();
          buildings.push({
            id: buildings.length, block: block.id,
            x: ix0 + (a + 0.5) * lw, z: iz0 + (b + 0.5) * ld,
            w: lw - GAP, d: ld - GAP,
            h: Math.round((hmin + (hmax - hmin) * t) * 10) / 10,
            style,
          });
        }
      }
    }
  }

  return { seed, size, waterLevel: WATER_LEVEL, roadNodes, roadEdges, blocks, buildings, heightAt };
}
