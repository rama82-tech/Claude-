// The footage for the clean-up demo: a slow pan across a night plaza while a glossy ball rolls along the ground.
// (Stands in for a phone clip; the AI matte and content-aware fill steps only see the rendered video.)
import { writeFileSync } from 'node:fs';

const W = 960, H = 540, N = 90, R = 0.42;
const ballX = (f) => -2.9 + 5.8 * (f / (N - 1));
const keys = (fn, step = 6) => { const k = []; for (let f = 0; f < N; f += step) k.push({ t: f, v: fn(f) }); k.push({ t: N - 1, v: fn(N - 1) }); return { keyframes: k }; };

const scene = {
  version: 1,
  main: 'plate',
  assets: { plaza: { type: 'image', src: 'plaza.jpg' }, night: { type: 'hdr', src: 'night_1k.hdr' } },
  compositions: {
    plate: {
      width: W, height: H, fps: 30, duration: N, background: '#000000',
      layers: [
        {
          id: 'ball', type: 'scene3d',
          camera: { position: [0, 1.15, 7.5], target: [0, 0.35, 0], fov: 34 },
          environment: { map: 'night', intensity: 1.2, rotation: 40 },
          exposure: 1.1,
          lights: [
            { type: 'hemisphere', color: '#9fb4ff', groundColor: '#3a2a1a', intensity: 0.5 },
            { type: 'directional', position: [-1.2, 8, 2.5], color: '#ffd9a8', intensity: 2.2, castShadow: true },
          ],
          objects: [
            {
              id: 'ball', geometry: { type: 'sphere', radius: R },
              material: { type: 'physical', color: '#ff5a1f', roughness: 0.22, clearcoat: 1 },
              position: keys((f) => [ballX(f), R, 0.6]),
              rotation: keys((f) => [0, 0, -(ballX(f) / R) * 180 / Math.PI]),
              castShadow: true,
            },
            { id: 'floor', geometry: { type: 'plane', size: [30, 30] }, material: { type: 'shadow', opacity: 0.55 }, rotation: [-90, 0, 0], receiveShadow: true },
          ],
        },
        {
          id: 'plaza', type: 'image', asset: 'plaza',
          transform: { scale: [62, 62], position: { keyframes: [{ t: 0, v: [W / 2 + 70, H / 2 - 20], ease: 'easeInOut' }, { t: N - 1, v: [W / 2 - 70, H / 2 - 20] }] } },
        },
      ],
    },
  },
};
writeFileSync(new URL('./plate.json', import.meta.url), JSON.stringify(scene, null, 2) + '\n');
