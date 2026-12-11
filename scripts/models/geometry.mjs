// Small mesh helpers: boxes and cylinders as flat arrays with normals.
export function box(cx, cy, cz, sx, sy, sz) {
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  const faces = [
    [[1, 0, 0], [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]]],
    [[-1, 0, 0], [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]]],
    [[0, 1, 0], [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]]],
    [[0, -1, 0], [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]]],
    [[0, 0, 1], [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]],
    [[0, 0, -1], [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]]],
  ];
  const positions = [], normals = [], indices = [];
  for (const [n, verts] of faces) {
    const base = positions.length / 3;
    for (const v of verts) { positions.push(cx + v[0], cy + v[1], cz + v[2]); normals.push(...n); }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { positions, normals, indices };
}

/** Cylinder whose axis is X, centred at the origin. */
export function cylinderX(radius, width, segments = 16) {
  const positions = [], normals = [], indices = [];
  const hw = width / 2;
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2, y = Math.cos(a), z = Math.sin(a);
    positions.push(-hw, y * radius, z * radius, hw, y * radius, z * radius);
    normals.push(0, y, z, 0, y, z);
  }
  for (let i = 0; i < segments; i++) { const a = i * 2; indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  for (const [x, nx] of [[-hw, -1], [hw, 1]]) {
    const c = positions.length / 3;
    positions.push(x, 0, 0); normals.push(nx, 0, 0);
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      positions.push(x, Math.cos(a) * radius, Math.sin(a) * radius); normals.push(nx, 0, 0);
    }
    for (let i = 0; i < segments; i++) indices.push(...(nx > 0 ? [c, c + 1 + i, c + 2 + i] : [c, c + 2 + i, c + 1 + i]));
  }
  return { positions, normals, indices };
}

export function merge(parts) {
  const out = { positions: [], normals: [], indices: [], joints: [] };
  for (const p of parts) {
    const base = out.positions.length / 3;
    out.positions.push(...p.positions); out.normals.push(...p.normals);
    out.indices.push(...p.indices.map((i) => i + base));
    if (p.joint !== undefined) for (let i = 0; i < p.positions.length / 3; i++) out.joints.push(p.joint);
  }
  return out;
}
