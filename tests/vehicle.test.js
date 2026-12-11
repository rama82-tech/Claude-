import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import { initPhysics } from '../src/physics/world.js';
import { Vehicle, nearestEnterable, applyCrashDamage, exitPosition } from '../src/entities/vehicle.js';
import { VEHICLE_TYPES } from '../src/entities/vehicleTypes.js';
import { generateCity } from '../src/world/cityGen.js';
import { insideAnyBuilding } from '../src/entities/spawn.js';

let physics, ctx;
const layout = generateCity(3, { size: 600 });
beforeAll(async () => {
  physics = await initPhysics();
  physics.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 3000, y: 0.5, z: 3000 });
  ctx = { physics, scene: new THREE.Scene(), layout: { waterLevel: -100, heightAt: () => 0 }, entities: new Set(), vehicles: [] };
}, 30000);

function run(v, seconds, each) {
  for (let i = 0; i < seconds * 60; i++) { each?.(i); physics.step(1 / 60); v.update(1 / 60, ctx); }
}

describe('VEHICLE_TYPES', () => {
  it('defines the three car types from the design', () => {
    expect(Object.keys(VEHICLE_TYPES).sort()).toEqual(['sedan', 'sports', 'truck']);
    expect(VEHICLE_TYPES.sedan).toMatchObject({ mass: 1300, topSpeed: 38, hp: 100 });
    expect(VEHICLE_TYPES.sports).toMatchObject({ mass: 1100, topSpeed: 55, hp: 80 });
    expect(VEHICLE_TYPES.truck).toMatchObject({ mass: 3500, topSpeed: 30, hp: 160 });
  });
});

describe('Vehicle driving', () => {
  it('accelerates under throttle then stops under brake', () => {
    const v = new Vehicle(ctx, 'sedan', { x: 0, y: 1, z: 0 }, 0);
    run(v, 1);
    v.throttle = 1;
    run(v, 4);
    expect(v.speed()).toBeGreaterThan(15);
    v.throttle = 0; v.brake = 1;
    run(v, 5);
    expect(v.speed()).toBeLessThan(1);
  });

  it('turns when steering at speed', () => {
    const v = new Vehicle(ctx, 'sedan', { x: 200, y: 1, z: 0 }, 0);
    run(v, 1);
    v.throttle = 1;
    run(v, 12, () => { if (v.speed() > 10) v.throttle = 0.3; });
    const before = v.yaw();
    v.steer = 1;
    run(v, 2);
    const d = Math.abs(Math.atan2(Math.sin(v.yaw() - before), Math.cos(v.yaw() - before)));
    expect(d).toBeGreaterThan(0.3);
  });

  it('reports a flipped car after it has rolled over', () => {
    const v = new Vehicle(ctx, 'sedan', { x: 400, y: 1, z: 0 }, 0);
    run(v, 1);
    expect(v.isFlipped()).toBe(false);
    v.setOrientation(0, 0, Math.PI);
    run(v, 4);
    expect(v.isFlipped()).toBe(true);
    v.rightCar();
    run(v, 3);
    expect(v.isFlipped()).toBe(false);
  });
});

describe('crash damage', () => {
  it('ignores bumps and wrecks the car at hp 0', () => {
    const v = new Vehicle(ctx, 'sedan', { x: 600, y: 1, z: 0 }, 0);
    applyCrashDamage(v, 5);
    expect(v.health.hp).toBe(100);
    applyCrashDamage(v, 31);
    expect(v.health.hp).toBe(0);
    expect(v.wrecked).toBe(true);
  });
});

describe('nearestEnterable', () => {
  const car = (x, wrecked = false) => ({ position: () => ({ x, y: 0, z: 0 }), wrecked });
  it('picks the closer car within 3 m and ignores far or wrecked ones', () => {
    const p = { x: 0, y: 0, z: 0 };
    const a = car(2.5), b = car(1.5);
    expect(nearestEnterable(p, [a, b])).toBe(b);
    expect(nearestEnterable(p, [car(3.5), car(-3.5)])).toBeNull();
    expect(nearestEnterable(p, [car(1, true)])).toBeNull();
  });
});

describe('exitPosition', () => {
  const stub = (x, z, flipped = false) => ({ position: () => ({ x, y: 2, z }), right: () => ({ x: 1, y: 0, z: 0 }), isFlipped: () => flipped });
  it('never puts the player inside a building or underwater, even for a flipped car', () => {
    for (const b of layout.buildings.slice(0, 40)) {
      for (const flipped of [false, true]) {
        const p = exitPosition(stub(b.x - b.w / 2 - 0.5, b.z, flipped), layout);
        expect(insideAnyBuilding(layout, p.x, layout.heightAt(p.x, p.z) + 1, p.z)).toBe(false);
        expect(layout.heightAt(p.x, p.z)).toBeGreaterThan(layout.waterLevel);
      }
    }
  });
  it('finds land within 15 m of a car sitting in the sea', () => {
    const p = exitPosition(stub(0, 200), layout);
    expect(Math.hypot(p.x - 0, p.z - 200)).toBeLessThanOrEqual(15);
    expect(layout.heightAt(p.x, p.z)).toBeGreaterThan(layout.waterLevel);
  });
});
