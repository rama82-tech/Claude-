// Puppet pins: bend a layer's picture by moving pins stuck into it.
//
// The deformation is "moving least squares, rigid" (Schaefer, McPhail and
// Warren, 2006): every point moves with the rotation + translation that best
// carries the nearby pins from where they were stuck (`at`) to where they are
// now (`position`), weighted by closeness. One pin moves the whole picture;
// two or more bend it, keeping shapes locally rigid instead of stretching.
//
// Shared by Node and the browser renderer: no Node or DOM APIs.

/**
 * Deformed position of point [x, y] for pins [{from: [x, y], to: [x, y]}].
 * `rigidity` is the falloff exponent: higher keeps each pin's influence more local.
 */
export function deformPoint(x, y, pins, rigidity = 1) {
  if (pins.length === 0) return [x, y];
  if (pins.length === 1) return [x + pins[0].to[0] - pins[0].from[0], y + pins[0].to[1] - pins[0].from[1]];
  let sw = 0, px = 0, py = 0, qx = 0, qy = 0;
  const w = new Array(pins.length);
  for (let i = 0; i < pins.length; i++) {
    const [fx, fy] = pins[i].from;
    const d2 = (fx - x) ** 2 + (fy - y) ** 2;
    if (d2 < 1e-10) return [...pins[i].to];
    w[i] = 1 / d2 ** rigidity;
    sw += w[i];
    px += w[i] * fx; py += w[i] * fy;
    qx += w[i] * pins[i].to[0]; qy += w[i] * pins[i].to[1];
  }
  px /= sw; py /= sw; qx /= sw; qy /= sw;
  const dx = x - px, dy = y - py;
  let fx = 0, fy = 0;
  for (let i = 0; i < pins.length; i++) {
    const ax = pins[i].from[0] - px, ay = pins[i].from[1] - py; // p̂
    const bx = pins[i].to[0] - qx, by = pins[i].to[1] - qy; // q̂
    const dot = ax * dx + ay * dy, cross = ax * dy - ay * dx;
    fx += w[i] * (bx * dot - by * cross);
    fy += w[i] * (bx * cross + by * dot);
  }
  const len = Math.hypot(fx, fy), dl = Math.hypot(dx, dy);
  if (len < 1e-12) return [x - px + qx, y - py + qy];
  return [(fx / len) * dl + qx, (fy / len) * dl + qy];
}

/**
 * A grid mesh over box [x0, y0, w, h] with cells about `cell` units wide,
 * deformed by the pins. Returns {rest, moved, uvs, indices, bounds}.
 */
export function puppetMesh(box, pins, { cell = 16, rigidity = 1 } = {}) {
  const [x0, y0, w, h] = box;
  const nx = Math.max(1, Math.min(160, Math.ceil(w / cell))), ny = Math.max(1, Math.min(160, Math.ceil(h / cell)));
  const rest = [], moved = [], uvs = [], indices = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const u = i / nx, v = j / ny;
      const x = x0 + u * w, y = y0 + v * h;
      const [mx, my] = deformPoint(x, y, pins, rigidity);
      rest.push(x, y);
      moved.push(mx, my);
      uvs.push(u, v);
      minX = Math.min(minX, mx); maxX = Math.max(maxX, mx);
      minY = Math.min(minY, my); maxY = Math.max(maxY, my);
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  return { rest, moved, uvs, indices, bounds: [minX, minY, maxX - minX, maxY - minY] };
}
