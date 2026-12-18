// Renders `scene3d` layers with three.js into one shared WebGL canvas. The 2D
// compositor draws that canvas straight away, so a single renderer serves
// every 3D layer (browsers cap live WebGL contexts at ~16).
import * as THREE from 'three';
import { isDeep, sizeBuffer, glToCanvas } from './depth.js';
import { newCanvas } from './canvas.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TTFLoader } from 'three/addons/loaders/TTFLoader.js';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { valueAt, isHexColor, parseColor } from '../interpolate.js';

const DEG = Math.PI / 180;
const BUILTIN_FONT = '/three/examples/fonts/helvetiker_bold.typeface.json';

let renderer = null;
let envTexture = null;
let quad = null;
let target = null;
const states = new Map(); // layer key -> {sig, scene, camera, objects, lights}
const loads = new Map(); // asset cache: kind:id -> Promise

function getRenderer() {
  if (renderer) return renderer;
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, premultipliedAlpha: true });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const pmrem = new THREE.PMREMGenerator(renderer);
  envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return renderer;
}

/** Forget cached assets and scenes (called when the asset manifest changes). */
export function reset() {
  for (const st of states.values()) disposeState(st);
  states.clear();
  loads.clear();
}

// ---- assets ---------------------------------------------------------------
function cached(key, fn) {
  if (!loads.has(key)) loads.set(key, fn().catch((e) => { loads.delete(key); throw e; }));
  return loads.get(key);
}
async function fetchOk(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`could not load ${url} (${r.status})`);
  return r;
}
const fontFor = (id, env) => (id === undefined
  ? cached('font:', async () => new FontLoader().parse(await (await fetchOk(BUILTIN_FONT)).json()))
  : cached(`font:${id}`, async () => new FontLoader().parse(new TTFLoader().parse(await (await fetchOk(env.manifest.assets[id].url)).arrayBuffer()))));
const svgFor = (id, env) => cached(`svg:${id}`, async () => new SVGLoader().parse(await (await fetchOk(env.manifest.assets[id].url)).text()));
const modelFor = (id, env) => cached(`model:${id}`, async () => {
  const buf = await (await fetchOk(env.manifest.assets[id].url)).arrayBuffer();
  return new Promise((ok, fail) => new GLTFLoader().parse(buf, '', ok, fail));
});
/** Prefiltered environment from an .hdr panorama, shared by every scene that uses it. */
const hdrFor = (id, env) => cached(`hdr:${id}`, async () => {
  const data = new RGBELoader().parse(await (await fetchOk(env.manifest.assets[id].url)).arrayBuffer());
  const tex = new THREE.DataTexture(data.data, data.width, data.height, THREE.RGBAFormat, data.type);
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = true;
  tex.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(getRenderer());
  const out = pmrem.fromEquirectangular(tex).texture;
  pmrem.dispose();
  tex.dispose();
  return out;
});
const textureFor = (id, env) => cached(`tex:${id}`, async () => {
  const bmp = env.image(id);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
});

// ---- helpers ----------------------------------------------------------------
function setColor(c, v) {
  if (isHexColor(v)) {
    const [r, g, b] = parseColor(v);
    c.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
  } else c.setStyle(v);
  return c;
}
const colorAlpha = (v) => (isHexColor(v) ? parseColor(v)[3] : 1);
const evalAll = (obj, lt) => Object.fromEntries(Object.entries(obj ?? {}).map(([k, v]) => [k, valueAt(v, lt)]));

function disposeNode(n) {
  n.traverse((o) => {
    if (o.isMesh && !o.userData.shared) {
      o.geometry?.dispose();
    }
  });
}
function disposeState(st) {
  st.scene.traverse((o) => { if (o.isLight && o.shadow?.map) o.shadow.map.dispose(); });
  for (const e of st.objects.values()) {
    disposeNode(e.node);
    e.material?.dispose();
  }
}

// ---- geometry -----------------------------------------------------------------
async function buildGeometry(g, env) {
  switch (g.type) {
    case 'box': {
      const [w, h, d] = g.size ?? [1, 1, 1];
      const r = Math.max(0, Math.min(g.radius ?? 0, w / 2, h / 2, d / 2));
      return r > 0 ? new RoundedBoxGeometry(w, h, d, 4, r) : new THREE.BoxGeometry(w, h, d);
    }
    case 'sphere': return new THREE.SphereGeometry(g.radius ?? 0.5, 64, 32);
    case 'plane': { const [w, h] = g.size ?? [1, 1]; return new THREE.PlaneGeometry(w, h); }
    case 'torus': return new THREE.TorusGeometry(g.radius ?? 0.5, g.tube ?? 0.2, 32, 128, (g.arc ?? 360) * DEG);
    case 'cylinder': return new THREE.CylinderGeometry(g.radiusTop ?? 0.5, g.radiusBottom ?? 0.5, g.height ?? 1, 64);
    case 'capsule': return new THREE.CapsuleGeometry(g.radius ?? 0.3, g.length ?? 0.6, 8, 32);
    case 'text': {
      const bevel = g.bevel ?? 0.02, depth = g.depth ?? 0.2;
      const geo = new TextGeometry(String(g.text), {
        font: await fontFor(g.font, env), size: g.size ?? 1, depth, curveSegments: 10,
        bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.6, bevelSegments: 3,
      });
      geo.computeBoundingBox();
      const b = geo.boundingBox, align = g.align ?? 'center';
      const dx = align === 'left' ? -b.min.x : align === 'right' ? -b.max.x : -(b.min.x + b.max.x) / 2;
      geo.translate(dx, -(b.min.y + b.max.y) / 2, -(b.min.z + b.max.z) / 2);
      return geo;
    }
    case 'svg': {
      const data = await svgFor(g.asset, env);
      const shapes = data.paths.filter((p) => p.userData?.style?.fill !== 'none').flatMap((p) => SVGLoader.createShapes(p));
      if (!shapes.length) return new THREE.BufferGeometry();
      // Size from the 2D outline first, so depth and bevel come out in world units.
      const box = new THREE.Box2();
      for (const sh of shapes) for (const pt of sh.getPoints()) box.expandByPoint(pt);
      const s = (g.width ?? 2) / Math.max(1e-6, box.max.x - box.min.x);
      const bevel = (g.bevel ?? 0) / s;
      const parts = shapes.map((sh) => new THREE.ExtrudeGeometry(sh, {
        depth: (g.depth ?? 0.2) / s, curveSegments: 24,
        bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.6, bevelSegments: 6,
      }).toNonIndexed());
      const geo = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      // SVG y points down: turning it over (180° about x) keeps the winding right.
      geo.rotateX(Math.PI);
      geo.scale(s, s, s);
      geo.computeBoundingBox();
      const b = geo.boundingBox;
      geo.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, -(b.min.z + b.max.z) / 2);
      return geo;
    }
    default: return new THREE.BufferGeometry();
  }
}

function svgDefaultColor(data) {
  for (const p of data.paths) {
    const f = p.userData?.style?.fill;
    if (f && f !== 'none') return f;
  }
  return '#ffffff';
}

// ---- materials ----------------------------------------------------------------------
const PHYSICAL_KEYS = ['transmission', 'ior', 'thickness', 'clearcoat'];
function materialKind(m) {
  if (m?.type) return m.type;
  return m && PHYSICAL_KEYS.some((k) => m[k] !== undefined) ? 'physical' : 'standard';
}
function makeMaterial(kind, m) {
  const opts = { wireframe: !!m?.wireframe };
  switch (kind) {
    case 'basic': return Object.assign(new THREE.MeshBasicMaterial(opts), { toneMapped: false });
    case 'shadow': return new THREE.ShadowMaterial({ transparent: true, opacity: 0.5 });
    case 'physical': return new THREE.MeshPhysicalMaterial({ ...opts, flatShading: !!m?.flatShading });
    default: return new THREE.MeshStandardMaterial({ ...opts, flatShading: !!m?.flatShading });
  }
}
async function updateMaterial(mat, kind, m, lt, env, fallbackColor) {
  const v = evalAll(m, lt);
  if (kind === 'shadow') {
    mat.opacity = v.opacity ?? 0.5;
    if (v.color !== undefined) setColor(mat.color, v.color);
    return;
  }
  const col = v.color ?? fallbackColor ?? '#ffffff';
  setColor(mat.color, col);
  const opacity = (v.opacity ?? 1) * colorAlpha(col);
  mat.opacity = opacity;
  mat.transparent = opacity < 1;
  mat.map = m?.map !== undefined ? await textureFor(m.map, env) : null;
  if (kind === 'basic') return;
  mat.roughness = v.roughness ?? 0.5;
  mat.metalness = v.metalness ?? 0;
  setColor(mat.emissive, v.emissive ?? '#000000');
  mat.emissiveIntensity = v.emissiveIntensity ?? 1;
  if (kind === 'physical') {
    mat.transmission = v.transmission ?? 0;
    mat.ior = v.ior ?? 1.5;
    mat.thickness = v.thickness ?? 0.5;
    mat.clearcoat = v.clearcoat ?? 0;
  }
}

// ---- scene graph ----------------------------------------------------------------------
const signature = (L) => JSON.stringify([
  L.objects.map((o) => [o.id, o.parent, o.geometry?.type, o.geometry?.asset, materialKind(o.material), !!o.material, o.material?.wireframe, o.material?.flatShading]),
  L.lights.map((l) => [l.type, !!l.castShadow]),
]);

function makeLight(l) {
  switch (l.type) {
    case 'ambient': return new THREE.AmbientLight();
    case 'hemisphere': return new THREE.HemisphereLight();
    case 'point': return new THREE.PointLight();
    case 'spot': return new THREE.SpotLight();
    default: return new THREE.DirectionalLight();
  }
}

async function build(L, env) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const objects = new Map();
  for (const o of L.objects) {
    const node = new THREE.Group();
    const e = { node, mesh: null, geomKey: null, material: null, kind: materialKind(o.material), fallbackColor: undefined };
    const g = o.geometry;
    if (g?.type === 'model') {
      const gltf = await modelFor(g.asset, env);
      const inst = gltf.scene.clone(true);
      if (o.material) e.material = makeMaterial(e.kind, o.material);
      inst.traverse((c) => {
        if (!c.isMesh) return;
        c.userData.shared = true;
        if (e.material) c.material = e.material;
      });
      node.add(inst);
    } else if (g) {
      e.material = makeMaterial(e.kind, o.material);
      e.mesh = new THREE.Mesh(new THREE.BufferGeometry(), e.material);
      if (g.type === 'svg' && o.material?.color === undefined) e.fallbackColor = svgDefaultColor(await svgFor(g.asset, env));
      node.add(e.mesh);
    }
    objects.set(o.id, e);
  }
  for (const o of L.objects) {
    const parent = o.parent !== undefined ? objects.get(o.parent).node : scene;
    parent.add(objects.get(o.id).node);
  }
  const lights = L.lights.map((l) => {
    const light = makeLight(l);
    if (light.target) scene.add(light.target);
    if (l.castShadow && light.shadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(2048, 2048);
      light.shadow.bias = -0.0005;
      light.shadow.normalBias = 0.02;
      if (light.isDirectionalLight) Object.assign(light.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 0.1, far: 100 });
    }
    scene.add(light);
    return light;
  });
  return { sig: signature(L), scene, camera, objects, lights };
}

const LIGHT_DEFAULTS = {
  ambient: { intensity: 1 }, hemisphere: { intensity: 1 },
  directional: { intensity: 2, position: [5, 10, 7] },
  point: { intensity: 20, position: [0, 3, 3] }, spot: { intensity: 40, position: [5, 10, 7] },
};

async function update(st, L, lt, env) {
  const { scene, camera } = st;
  for (const o of L.objects) {
    const e = st.objects.get(o.id);
    e.node.position.fromArray(valueAt(o.position, lt));
    const [rx, ry, rz] = valueAt(o.rotation, lt);
    e.node.rotation.set(rx * DEG, ry * DEG, rz * DEG);
    e.node.scale.fromArray(valueAt(o.scale, lt));
    e.node.visible = o.visible;
    e.node.traverse((c) => { if (c.isMesh) { c.castShadow = o.castShadow && e.kind !== 'shadow'; c.receiveShadow = o.receiveShadow; } });
    if (e.mesh) {
      const g = evalAll(o.geometry, lt);
      const key = JSON.stringify(g);
      if (key !== e.geomKey) {
        const geo = await buildGeometry(g, env);
        e.mesh.geometry.dispose();
        e.mesh.geometry = geo;
        e.geomKey = key;
      }
    }
    if (e.material) await updateMaterial(e.material, e.kind, o.material, lt, env, e.fallbackColor);
  }
  L.lights.forEach((l, i) => {
    const light = st.lights[i];
    const v = { ...LIGHT_DEFAULTS[l.type], ...evalAll(l, lt) };
    setColor(light.color, v.color ?? '#ffffff');
    light.intensity = v.intensity;
    if (light.groundColor) setColor(light.groundColor, v.groundColor ?? '#444444');
    if (v.position && !light.isAmbientLight) light.position.fromArray(v.position);
    if (light.target) light.target.position.fromArray(v.target ?? [0, 0, 0]);
    if (light.isPointLight || light.isSpotLight) light.distance = v.distance ?? 0;
    if (light.isSpotLight) { light.angle = (v.angle ?? 30) * DEG; light.penumbra = v.penumbra ?? 0.3; }
  });
  const env3 = L.environment;
  scene.environment = env3.map !== undefined ? await hdrFor(env3.map, env) : env3.preset === 'studio' ? envTexture : null;
  scene.environmentRotation.set(0, valueAt(env3.rotation, lt) * DEG, 0);
  scene.environmentIntensity = valueAt(env3.intensity, lt);
  const bg = valueAt(L.background, lt);
  scene.background = bg === undefined ? null : setColor(new THREE.Color(), bg);
  if (L.fog) {
    const f = evalAll(L.fog, lt);
    scene.fog ??= new THREE.Fog();
    setColor(scene.fog.color, f.color);
    scene.fog.near = f.near;
    scene.fog.far = f.far;
  } else scene.fog = null;

  const c = L.camera;
  camera.fov = valueAt(c.fov, lt);
  camera.aspect = L.size[0] / L.size[1];
  camera.near = c.near;
  camera.far = c.far;
  camera.position.fromArray(valueAt(c.position, lt));
  camera.up.set(0, 1, 0);
  camera.lookAt(new THREE.Vector3(...valueAt(c.target, lt)));
  camera.rotateZ(-valueAt(c.roll, lt) * DEG);
  camera.updateProjectionMatrix();
}

// ---- depth of field ---------------------------------------------------------------
// Gather blur over a Vogel disc. A sample spreads onto this pixel when its own
// circle of confusion reaches here; samples behind this pixel may only spread as
// far as this pixel's own circle, so sharp objects don't pick up background blur.
const DOF_FRAG = /* glsl */ `
#include <packing>
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform float cameraNear, cameraFar, focus, blur;
uniform vec2 resolution;
uniform vec4 background; // sRGB, a = 0 when transparent; laid under the result untouched
varying vec2 vUv;
float viewZ(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, cameraNear, cameraFar); }
float coc(float z) { return min(blur * abs(z - focus) / max(z, 1e-4), blur * 2.0); }
void main() {
  float zc = viewZ(vUv);
  float cc = coc(zc);
  float R = blur * 2.0;
  // Each sample's light spreads over its own circle, so weight by 1/area.
  float w0 = 1.0 / max(cc * cc, 1.0);
  vec4 sum = texture2D(tColor, vUv) * w0;
  float wsum = w0;
  const int N = 96;
  for (int i = 0; i < N; i++) {
    if (R < 0.5) break; // no blur: a plain tone-mapped copy
    float r = sqrt((float(i) + 0.5) / float(N)) * R;
    float a = float(i) * 2.39996323;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r / resolution;
    float zs = viewZ(uv);
    float cs = coc(zs);
    float reach = zs < zc ? cs : min(cs, cc);
    float w = clamp(reach - r + 1.0, 0.0, 1.0) / max(reach * reach, 1.0);
    sum += texture2D(tColor, uv) * w;
    wsum += w;
  }
  vec4 col = sum / wsum;
  // Colors are premultiplied. Glass over an empty background carries more light
  // than alpha (rgb > a), so divide by whichever is larger to keep that light.
  float k = max(col.a, min(1.0, max(col.r, max(col.g, col.b))));
  gl_FragColor = vec4(col.rgb / max(k, 1e-5), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * k, col.a);
  gl_FragColor += vec4(background.rgb * background.a, background.a) * (1.0 - col.a);
}`;

function getQuad() {
  if (quad) return quad;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      tColor: { value: null }, tDepth: { value: null }, cameraNear: { value: 0.1 }, cameraFar: { value: 1000 },
      focus: { value: 10 }, blur: { value: 0 }, resolution: { value: new THREE.Vector2() },
      background: { value: new THREE.Vector4() },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: DOF_FRAG,
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
  quad = { scene, material, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  return quad;
}

function getTarget(w, h) {
  if (target && target.width === w && target.height === h) return target;
  target?.dispose();
  target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(w, h) });
  return target;
}

// Motion-blur accumulation: each moment is drawn into the sample target, then
// added into a float target with weight 1/n, all on the GPU.
let accum = null, addQuad = null;
function getAccum(w, h) {
  if (accum && accum.width === w && accum.height === h) return accum;
  accum?.dispose();
  accum = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
  return accum;
}
function getAddQuad() {
  if (addQuad) return addQuad;
  const material = new THREE.ShaderMaterial({
    uniforms: { tColor: { value: null }, weight: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D tColor; uniform float weight; varying vec2 vUv; void main() { gl_FragColor = texture2D(tColor, vUv) * weight; }',
    depthTest: false, depthWrite: false, toneMapped: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
  });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
  addQuad = { scene, material, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  return addQuad;
}

/**
 * Renders a scene3d layer at layer time lt. Returns the shared WebGL canvas,
 * which the caller must draw before the next call. With `times` (layer times
 * inside the shutter) the moments are averaged for motion blur, and depth of
 * field is applied once, using the depth of the middle moment.
 */
export async function render3d(key, L, lt, scale, env, times = null) {
  const r = getRenderer();
  let st = states.get(key);
  if (!st || st.sig !== signature(L)) {
    if (st) disposeState(st);
    st = await build(L, env);
    states.set(key, st);
  }
  const w = Math.max(1, Math.round(L.size[0] * scale)), h = Math.max(1, Math.round(L.size[1] * scale));
  r.setSize(w, h, false);
  if (isDeep()) sizeBuffer(r.getContext(), r.domElement, w, h);
  r.toneMapping = { aces: THREE.ACESFilmicToneMapping, neutral: THREE.NeutralToneMapping, none: THREE.NoToneMapping }[L.toneMapping];
  r.toneMappingExposure = valueAt(L.exposure, lt);
  const dof = L.camera.dof;
  const blurTimes = times && times.length > 1 ? times : null;
  if (!dof && !blurTimes) {
    await update(st, L, lt, env);
    r.setRenderTarget(null);
    r.clear();
    r.render(st.scene, st.camera);
    return isDeep() ? glToCanvas(r.getContext(), r.domElement, w, h, newCanvas) : r.domElement;
  }
  // Off-screen path. The background is laid under the result as an exact color,
  // so tone mapping in the final pass leaves it alone (as in the direct path).
  const rt = getTarget(w, h);
  let color = rt.texture;
  const draw = async (t) => {
    await update(st, L, t, env);
    const bg = st.scene.background;
    st.scene.background = null;
    r.setRenderTarget(rt);
    r.clear();
    r.render(st.scene, st.camera);
    st.scene.background = bg;
  };
  if (blurTimes) {
    const mid = blurTimes[Math.floor(blurTimes.length / 2)];
    const order = [...blurTimes.filter((t, i) => i !== Math.floor(blurTimes.length / 2)), mid]; // middle last: its depth drives DOF
    const acc = getAccum(w, h);
    r.setRenderTarget(acc);
    r.clear();
    const add = getAddQuad();
    add.material.uniforms.weight.value = 1 / order.length;
    add.material.uniforms.tColor.value = rt.texture;
    for (const t of order) {
      await draw(t);
      r.setRenderTarget(acc);
      r.autoClear = false;
      r.render(add.scene, add.camera);
      r.autoClear = true;
    }
    color = acc.texture;
  } else await draw(lt);

  const bg = st.scene.background;
  const bgAlpha = bg ? colorAlpha(valueAt(L.background, lt)) : 0;
  const q = getQuad();
  const u = q.material.uniforms;
  u.tColor.value = color;
  u.tDepth.value = rt.depthTexture;
  u.cameraNear.value = st.camera.near;
  u.cameraFar.value = st.camera.far;
  u.focus.value = dof ? valueAt(dof.focus, lt) : 1;
  u.blur.value = dof ? Math.max(0, valueAt(dof.blur, lt)) * scale : 0;
  u.resolution.value.set(w, h);
  if (bg) {
    const c = bg.clone().convertLinearToSRGB();
    u.background.value.set(c.r, c.g, c.b, bgAlpha);
  } else u.background.value.set(0, 0, 0, 0);
  r.setRenderTarget(null);
  r.clear();
  r.render(q.scene, q.camera);
  return isDeep() ? glToCanvas(r.getContext(), r.domElement, w, h, newCanvas) : r.domElement;
}
