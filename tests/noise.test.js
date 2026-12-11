import { describe, it, expect } from 'vitest';
import { mulberry32, createNoise } from '../src/world/noise.js';
import { parseSeed } from '../src/world/seed.js';

describe('mulberry32', () => {
  it('same seed gives identical sequence', () => {
    const a = mulberry32(7), b = mulberry32(7);
    for (let i = 0; i < 5; i++) expect(a()).toBe(b());
  });
  it('different seeds differ', () => {
    expect(mulberry32(1)()).not.toBe(mulberry32(2)());
  });
  it('stays in [0,1)', () => {
    const r = mulberry32(99);
    for (let i = 0; i < 1000; i++) { const v = r(); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
});

describe('createNoise', () => {
  it('is deterministic per seed and differs across seeds', () => {
    expect(createNoise(1).height(10, 20)).toBe(createNoise(1).height(10, 20));
    expect(createNoise(1).height(10, 20)).not.toBe(createNoise(2).height(10, 20));
    expect(createNoise(1).density(10, 20)).toBe(createNoise(1).density(10, 20));
  });
  it('keeps height and density within [0,1]', () => {
    const n = createNoise(5);
    for (let i = 0; i < 1000; i++) {
      const x = (i * 37.7) % 2000 - 1000, z = (i * 91.3) % 2000 - 1000;
      for (const v of [n.height(x, z), n.density(x, z)]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    }
  });
});

describe('parseSeed', () => {
  it('reads an integer seed', () => expect(parseSeed('?seed=42')).toBe(42));
  it.each(['', '?seed=abc', '?seed=', '?seed=1e9', '?seed=1.5', '?other=3'])('falls back to 1337 for %j', (q) => {
    expect(parseSeed(q)).toBe(1337);
  });
});
