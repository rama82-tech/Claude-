// Animates the scene that `strata import-psd poster.psd` wrote, the way an agent would: by editing the JSON.
// Every layer keeps the position the designer gave it; the animation moves things in from elsewhere and settles there.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const file = join(import.meta.dirname, 'poster.json');
const s = JSON.parse(readFileSync(file, 'utf8'));
const comp = s.compositions.main;
comp.duration = 150;
comp.motionBlur = { samples: 8, shutter: 180 };
const L = Object.fromEntries(comp.layers.map((l) => [l.id, l]));
const OUT = [0.16, 1, 0.3, 1]; // a quick start that glides to rest
/** Keys `prop` from `from` (an offset added to the layer's own value) to its own value. */
const enter = (layer, prop, offset, t0, t1, ease = OUT) => {
  const v = layer.transform[prop] ?? (prop === 'scale' ? [100, 100] : prop === 'opacity' ? 100 : [0, 0]);
  const start = Array.isArray(v) ? v.map((x, i) => x + offset[i]) : v + offset;
  layer.transform[prop] = { keyframes: [{ t: t0, v: start, ease }, { t: t1, v }] };
};

s.assets.split = { type: 'effect', src: '../../plugins/rgb-split.json' };
s.assets.lines = { type: 'effect', src: '../../plugins/scanlines.json' };

// The sky breathes in; the sun rises behind the ridges with rolling scanlines.
enter(L.sky, 'scale', [8, 8], 0, 150, 'easeOut');
enter(L.sun, 'position', [0, 260], 0, 70);
L.sun.effects = [
  { type: 'plugin', plugin: 'lines', params: { spacing: 5, strength: 0.22, speed: 12 } },
  { type: 'glow', radius: 40, color: '#ff4f8b', intensity: 0.8 },
];
// Ridges rise one after the other (the group's null stays put; each ridge moves on its own).
enter(L['far-ridge'], 'position', [0, 140], 8, 60);
enter(L['near-ridge'], 'position', [0, 180], 14, 66);
L.grid.transform.opacity = { keyframes: [{ t: 10, v: 0, ease: 'easeOut' }, { t: 40, v: 100 }] };
// The title glitches in: letters drop into place while an RGB split settles from wide to a faint edge.
L.headline.animators = [{ stagger: { from: 40, duration: 22, delay: 3, order: 'center' }, position: [0, -50], opacity: 0, blur: 12 }];
L.headline.effects = [
  { type: 'plugin', plugin: 'split', params: {
    amount: { expr: 'linear(frame, 40, 90, 60, 3) + (frame % 23 < 2 ? 14 : 0)' },
    angle: { expr: 'wiggle(1.5, 25)', value: 8 },
  } },
  { type: 'glow', radius: 18, color: '#ff4fd8', intensity: 0.6 },
];
L.tagline.animators = [{ based: 'words', stagger: { from: 78, duration: 16, delay: 3 }, position: [0, 14], opacity: 0 }];
writeFileSync(file, `${JSON.stringify(s, null, 2)}\n`);
console.log('animated poster.json');
