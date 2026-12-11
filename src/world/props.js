import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { roadQuads } from './roadMesh.js';

/** Poly Haven (CC0) models placed in the world; each is a meshopt GLB in public/models/props. */
export const PROP_TYPES = ['street_lamp_01', 'fire_hydrant', 'metal_trash_can', 'utility_box_01', 'painted_wooden_bench', 'park_tree', 'ship_pinnace', 'dutch_ship_medium'];
/** Uniform scale that brings each model to a believable real-world size. */
const BASE_SCALE = { street_lamp_01: 1.6, fire_hydrant: 1, metal_trash_can: 1, utility_box_01: 1, painted_wooden_bench: 1, park_tree: 1, ship_pinnace: 1, dutch_ship_medium: 1 };

const SIDEWALK_LIFT = 0.15;
const hash2 = (a, b, c = 0) => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v); };
const inChunk = (x, z, cx, cz, cs) => x >= cx * cs && x < (cx + 1) * cs && z >= cz * cs && z < (cz + 1) * cs;

/** Ships moored in the harbour: deterministic per layout, on open water past the shoreline. */
const shipCache = new WeakMap();
export function harbourShips(layout) {
  if (shipCache.has(layout)) return shipCache.get(layout);
  const ships = [];
  const plan = [['ship_pinnace', -0.22, 50], ['dutch_ship_medium', 0.05, 95], ['ship_pinnace', 0.3, 60]];
  for (const [type, fx, out] of plan) {
    const x = fx * layout.size * 0.5;
    let z = 0;
    while (layout.heightAt(x, z) > layout.waterLevel - 3 && z < layout.size / 2 - 5) z += 5;
    z = Math.min(z + out, layout.size / 2 - 15);
    if (layout.heightAt(x, z) < layout.waterLevel - 1) ships.push({ type, x, z, yaw: -0.4 + fx * 2 });
  }
  shipCache.set(layout, ships);
  return ships;
}

/** Deterministic prop placement for one chunk: [{ type, x, y, z, yaw, scale }]. */
export function planProps(layout, cx, cz, cs) {
  const out = [];
  const q = roadQuads(layout, cx, cz, cs);
  const add = (type, x, z, yaw, s = 1) => {
    if (!inChunk(x, z, cx, cz, cs)) return;
    out.push({ type, x, y: layout.heightAt(x, z) + SIDEWALK_LIFT, z, yaw, scale: BASE_SCALE[type] * s });
  };
  const kerb = 0.9, MARGIN = 11;
  // street furniture along both sides of every road segment; global spacing keeps chunks consistent
  const along = (r, spacing, offset, fn) => {
    const horizontal = r.along === 'x';
    const lo = (horizontal ? r.x0 : r.z0) + MARGIN, hi = (horizontal ? r.x1 : r.z1) - MARGIN;
    for (let i = Math.ceil((lo - offset) / spacing); i * spacing + offset <= hi; i++) {
      const t = i * spacing + offset;
      fn(t, i, horizontal, r);
    }
  };
  for (const r of q.road) {
    const side = (horizontal, r2, sign, d) => (horizontal ? { x: null, z: sign < 0 ? r2.z0 - d : r2.z1 + d } : { x: sign < 0 ? r2.x0 - d : r2.x1 + d, z: null });
    const put = (type, t, horizontal, r2, sign, d, yawOff = 0, s = 1) => {
      const p = side(horizontal, r2, sign, d);
      const x = horizontal ? t : p.x, z = horizontal ? p.z : t;
      // face the road
      const yaw = (horizontal ? (sign < 0 ? 0 : Math.PI) : (sign < 0 ? Math.PI / 2 : -Math.PI / 2)) + yawOff;
      add(type, x, z, yaw, s);
    };
    along(r, 30, 0, (t, i, h, r2) => put('street_lamp_01', t, h, r2, i % 2 ? 1 : -1, kerb));
    along(r, 45, 7, (t, i, h, r2) => put('metal_trash_can', t, h, r2, i % 2 ? -1 : 1, 0.7, hash2(t, i) * 6, 1));
    along(r, 80, 14, (t, i, h, r2) => put('fire_hydrant', t, h, r2, i % 2 ? 1 : -1, 0.6));
    along(r, 110, 22, (t, i, h, r2) => put('utility_box_01', t, h, r2, i % 2 ? -1 : 1, 2.1));
    along(r, 90, 37, (t, i, h, r2) => put('painted_wooden_bench', t, h, r2, i % 2 ? 1 : -1, 2.0));
  }
  // parks: jittered grid of trees
  const SP = 11;
  for (const bl of layout.blocks) {
    if (bl.district !== 'park') continue;
    const x0 = bl.x - bl.w / 2 + 4, x1 = bl.x + bl.w / 2 - 4, z0 = bl.z - bl.d / 2 + 4, z1 = bl.z + bl.d / 2 - 4;
    for (let gx = Math.ceil(x0 / SP); gx * SP <= x1; gx++) for (let gz = Math.ceil(z0 / SP); gz * SP <= z1; gz++) {
      if (hash2(gx, gz, 3) < 0.25) continue;
      const x = gx * SP + (hash2(gx, gz, 1) - 0.5) * 5, z = gz * SP + (hash2(gx, gz, 2) - 0.5) * 5;
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      add('park_tree', x, z, hash2(gx, gz, 4) * Math.PI * 2, 0.8 + hash2(gx, gz, 5) * 0.5);
    }
  }
  for (const s of harbourShips(layout)) {
    if (inChunk(s.x, s.z, cx, cz, cs)) out.push({ type: s.type, x: s.x, y: layout.waterLevel - 0.4, z: s.z, yaw: s.yaw, scale: BASE_SCALE[s.type] });
  }
  return out;
}

// ---- rendering: one InstancedMesh per model part and chunk ----
let templates = {};
/** @param {Record<string, THREE.Object3D>} t loaded prop scenes by type */
export function setPropTemplates(t) { templates = t; }
export const propsLoaded = () => Object.keys(templates).length > 0;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

export function buildPropChunk(layout, cx, cz, cs) {
  const group = new THREE.Group();
  if (!propsLoaded()) return group;
  const byType = new Map();
  for (const p of planProps(layout, cx, cz, cs)) {
    if (!templates[p.type]) continue;
    if (!byType.has(p.type)) byType.set(p.type, []);
    byType.get(p.type).push(p);
  }
  for (const [type, list] of byType) {
    const tpl = templates[type];
    tpl.updateMatrixWorld(true);
    tpl.traverse((part) => {
      if (!part.isMesh) return;
      const im = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      list.forEach((p, i) => {
        _q.setFromAxisAngle(_up, p.yaw); _s.setScalar(p.scale); _p.set(p.x, p.y, p.z);
        _m.compose(_p, _q, _s).multiply(part.matrixWorld);
        im.setMatrixAt(i, _m);
      });
      im.castShadow = type !== 'park_tree' ? true : true;
      im.receiveShadow = true;
      im.frustumCulled = true;
      im.computeBoundingSphere();
      group.add(im);
    });
  }
  return group;
}
