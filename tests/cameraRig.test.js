import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { CameraRig } from '../src/engine/cameraRig.js';

const make = () => new CameraRig(new THREE.PerspectiveCamera());
const dist = (cam, t) => Math.hypot(cam.position.x - t.x, cam.position.y - t.y, cam.position.z - t.z);

describe('CameraRig', () => {
  it('clamps pitch to [-0.6, 1.2]', () => {
    const r = make();
    r.applyLook(0, 100000); expect(r.pitch).toBeLessThanOrEqual(1.2);
    r.applyLook(0, -1000000); expect(r.pitch).toBeGreaterThanOrEqual(-0.6);
  });
  it('turns yaw without touching pitch', () => {
    const r = make(); const p = r.pitch;
    r.applyLook(100, 0);
    expect(r.yaw).not.toBe(0); expect(r.pitch).toBe(p);
  });
  it('sits at the full boom distance when nothing is in the way', () => {
    const r = make(); const t = { x: 5, y: 2, z: 5 };
    r.follow(t, 0.016, { distance: 4.5, height: 0, physics: { raycast: () => null } });
    expect(dist(r.camera, t)).toBeCloseTo(4.5, 5);
  });
  it('pulls in when geometry blocks the boom', () => {
    const r = make(); const t = { x: 0, y: 2, z: 0 };
    r.follow(t, 0.016, { distance: 4.5, height: 0, physics: { raycast: () => ({ distance: 1.5 }) } });
    expect(dist(r.camera, t)).toBeLessThanOrEqual(1.5);
    expect(dist(r.camera, t)).toBeGreaterThan(0.3);
  });
});
