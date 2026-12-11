import { describe, it, expect, beforeAll } from 'vitest';
import { initPhysics } from '../src/physics/world.js';
import { addChunkColliders } from '../src/physics/colliders.js';
import { generateCity } from '../src/world/cityGen.js';
import { buildingsInChunk } from '../src/world/buildingMesh.js';

let physics;
beforeAll(async () => { physics = await initPhysics(); }, 30000);

describe('PhysicsWorld', () => {
  it('lets a dynamic box rest on a static box', () => {
    const ground = physics.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: 50, y: 0.5, z: 50 });
    const box = physics.addDynamicBox({ x: 0, y: 5, z: 0 }, { x: 0.5, y: 0.5, z: 0.5 }, 10);
    for (let i = 0; i < 180; i++) physics.step(1 / 60);
    expect(physics.positionOf(box).y).toBeCloseTo(0.5, 1);
    physics.removeBody(box); physics.removeBody(ground);
  });

  it('raycasts down onto the ground and misses empty sky', () => {
    const ground = physics.addStaticBox({ x: 100, y: -0.5, z: 0 }, { x: 10, y: 0.5, z: 10 });
    const hit = physics.raycast({ x: 100, y: 10, z: 0 }, { x: 0, y: -1, z: 0 }, 50);
    expect(hit).not.toBeNull();
    expect(hit.distance).toBeCloseTo(10, 2);
    expect(hit.point.y).toBeCloseTo(0, 2);
    expect(hit.bodyId).toBe(ground);
    expect(physics.raycast({ x: 100, y: 10, z: 0 }, { x: 0, y: 1, z: 0 }, 50)).toBeNull();
    physics.removeBody(ground);
  });

  it('can ignore a body when raycasting', () => {
    const a = physics.addStaticBox({ x: 300, y: 1, z: 0 }, { x: 1, y: 1, z: 1 });
    const b = physics.addStaticBox({ x: 306, y: 1, z: 0 }, { x: 1, y: 1, z: 1 });
    const hit = physics.raycast({ x: 290, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 50, { ignore: a });
    expect(hit.bodyId).toBe(b);
    physics.removeBody(a); physics.removeBody(b);
  });

  it('removes bodies from the simulation', () => {
    const a = physics.addStaticBox({ x: 500, y: 1, z: 0 }, { x: 1, y: 1, z: 1 });
    physics.removeBody(a);
    expect(physics.raycast({ x: 490, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 50)).toBeNull();
  });
});

describe('addChunkColliders', () => {
  it('creates one box per building plus a terrain mesh and the ground holds a dropped box', () => {
    const l = generateCity(2, { size: 600 });
    const key = [...new Set(l.buildings.map((b) => `${Math.floor(b.x / 128)},${Math.floor(b.z / 128)}`))][0];
    const [cx, cz] = key.split(',').map(Number);
    const ids = addChunkColliders(physics, l, cx, cz, 128);
    expect(ids).toHaveLength(buildingsInChunk(l, cx, cz, 128).length + 1);
    const drop = { x: cx * 128 + 1, z: cz * 128 + 1 };
    const hit = physics.raycast({ x: drop.x, y: 300, z: drop.z }, { x: 0, y: -1, z: 0 }, 400);
    expect(hit).not.toBeNull();
    expect(hit.point.y).toBeGreaterThan(l.waterLevel - 8);
    ids.forEach((id) => physics.removeBody(id));
  });
});
