import FastNoiseLite from 'fastnoise-lite';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const to01 = (v) => Math.min(1, Math.max(0, (v + 1) / 2));

export function createNoise(seed) {
  const h = new FastNoiseLite(seed | 0);
  h.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2);
  h.SetFrequency(0.0015);
  h.SetFractalType(FastNoiseLite.FractalType.FBm);
  h.SetFractalOctaves(4);

  const d = new FastNoiseLite((seed | 0) + 101);
  d.SetNoiseType(FastNoiseLite.NoiseType.Perlin);
  d.SetFrequency(0.004);

  return {
    height: (x, z) => to01(h.GetNoise(x, z)),
    density: (x, z) => to01(d.GetNoise(x, z)),
  };
}
