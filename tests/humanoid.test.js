import { describe, it, expect } from 'vitest';
import { buildHumanoid } from '../src/entities/humanoid.js';
import { createHealth } from '../src/gameplay/health.js';

describe('buildHumanoid', () => {
  it('stands about 1.8 m tall with feet at y=0', () => {
    const h = buildHumanoid({ shirt: 0xcc3333, pants: 0x223355, skin: 0xe0b090 });
    const bounds = { min: Infinity, max: -Infinity };
    h.root.updateMatrixWorld(true);
    h.root.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld); bounds.min = Math.min(bounds.min, bb.min.y); bounds.max = Math.max(bounds.max, bb.max.y); } });
    expect(bounds.min).toBeGreaterThanOrEqual(-0.02);
    expect(bounds.max).toBeGreaterThan(1.65); expect(bounds.max).toBeLessThan(1.95);
  });
  it('swings the legs while walking and not while idle', () => {
    const h = buildHumanoid({ shirt: 1, pants: 2, skin: 3 });
    const leg = h.root.getObjectByName('leftLeg');
    h.play('idle'); h.mixer.update(0.3);
    expect(Math.abs(leg.rotation.x)).toBeLessThan(0.05);
    h.play('walk'); h.mixer.update(1.0);
    h.mixer.update(0.1); // a quarter of the way is a zero crossing, so sample earlier
    expect(Math.abs(leg.rotation.x)).toBeGreaterThan(0.1);
  });
  it('knows all six animations and rejects unknown ones', () => {
    const h = buildHumanoid({ shirt: 1, pants: 2, skin: 3 });
    for (const n of ['idle', 'walk', 'run', 'aim', 'drive', 'death']) expect(() => h.play(n)).not.toThrow();
    expect(() => h.play('moonwalk')).toThrow();
  });
});

describe('createHealth', () => {
  it('reduces hp, flags dead at zero and stays at zero', () => {
    const h = createHealth(50);
    h.damage(20);
    expect(h.hp).toBe(30); expect(h.dead).toBe(false);
    h.damage(40);
    expect(h.hp).toBe(0); expect(h.dead).toBe(true);
    h.damage(10);
    expect(h.hp).toBe(0);
  });
});
