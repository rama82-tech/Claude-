import * as THREE from 'three';
import { PS2 } from '../engine/style.js';

/** Water depth (0 at the shoreline, 255 at 12 m or deeper) on an n x n grid covering [-extent, extent]^2. */
export function waterDepthGrid(layout, n = 256, extent = layout.size * 0.75) {
  const data = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -extent + (i / (n - 1)) * 2 * extent, z = -extent + (j / (n - 1)) * 2 * extent;
    const d = layout.waterLevel - layout.heightAt(x, z);
    data[j * n + i] = Math.round(Math.min(1, Math.max(0, d / 12)) * 255);
  }
  return { data, n, extent };
}

const VERT = /* glsl */`
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const FRAG = /* glsl */`
  uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uHorizon; uniform vec3 uZenith;
  uniform vec3 uShallow; uniform vec3 uDeep; uniform vec3 uFogColor; uniform float uFogNear; uniform float uFogFar;
  uniform sampler2D uDepth; uniform float uExtent; uniform float uDay;
  varying vec3 vWorld;

  // sum of travelling waves: returns height gradient (dh/dx, dh/dz)
  vec2 waveGrad(vec2 p, float t) {
    vec2 g = vec2(0.0);
    const int N = 7;
    float dirs[7]  = float[](0.3, 1.1, 2.0, 2.9, 4.1, 5.0, 5.9);
    float freqs[7] = float[](0.09, 0.15, 0.26, 0.41, 0.73, 1.3, 2.1);
    float amps[7]  = float[](0.35, 0.22, 0.14, 0.08, 0.045, 0.022, 0.012);
    for (int i = 0; i < N; i++) {
      vec2 d = vec2(cos(dirs[i]), sin(dirs[i]));
      float f = freqs[i] * 6.2831853 / 3.0;
      float ph = dot(d, p) * f + t * (0.6 + 1.2 * sqrt(freqs[i]));
      g += d * cos(ph) * amps[i] * f;
    }
    return g;
  }

  void main() {
    vec2 uv = (vWorld.xz + uExtent) / (2.0 * uExtent);
    float depth = texture2D(uDepth, clamp(uv, 0.0, 1.0)).r;       // 0 shore .. 1 deep
    float shore = 1.0 - smoothstep(0.0, 0.08, depth);

    vec2 g = waveGrad(vWorld.xz, uTime) * mix(0.35, 1.0, smoothstep(0.0, 0.3, depth));
    vec3 n = normalize(vec3(-g.x * 2.2, 1.0, -g.y * 2.2));
    vec3 V = normalize(cameraPosition - vWorld);
    float cosT = clamp(dot(n, V), 0.0, 1.0);
    float fres = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);

    vec3 R = reflect(-V, n);
    float up = clamp(R.y, 0.0, 1.0);
    vec3 sky = mix(uHorizon, uZenith, pow(up, 0.5));
    vec3 body = mix(uShallow, uDeep, smoothstep(0.0, 0.5, depth));
    vec3 col = mix(body, sky, fres);

    float spec = pow(max(dot(R, normalize(uSunDir)), 0.0), 600.0) * 6.0 + pow(max(dot(R, normalize(uSunDir)), 0.0), 40.0) * 0.25;
    col += uSunColor * spec * uDay;

    // foam where the water meets the shore, broken up by the waves
    float wob = 0.5 + 0.5 * sin(vWorld.x * 0.8 + vWorld.z * 0.6 + uTime * 1.5 + g.x * 20.0);
    float foam = smoothstep(0.35, 0.0, depth * 12.0 - wob * 0.6 + 0.2) * (0.6 + 0.4 * sin(vWorld.x * 2.3 - uTime));
    col = mix(col, vec3(0.9, 0.95, 1.0) * (0.35 + 0.65 * uDay), clamp(foam, 0.0, 1.0) * 0.8);

    float dist = length(cameraPosition - vWorld);
    float f = smoothstep(uFogNear, uFogFar, dist);
    col = mix(col, uFogColor, f);
    float alpha = mix(0.5, 1.0, smoothstep(0.0, 0.2, depth)) + foam * 0.3;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Animated sea: travelling-wave normals, Fresnel sky reflection, sun glitter, depth tint and shoreline foam. */
/** PS2-style sea: a flat, slightly transparent teal plane with a scrolling 64 px ripple texture. */
function buildWaterPs2(layout) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#2f86a8'; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 70; i++) {
    g.strokeStyle = `rgba(${170 + (i % 3) * 25},${220},${240},0.${3 + (i % 4)})`;
    const x = (i * 37) % 64, y = (i * 53) % 64;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 5 + (i % 5), y + 1); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = layout.size * 3;
  tex.repeat.set(s / 28, s / 28);
  const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, opacity: 0.82, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s, s), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = layout.waterLevel;
  mesh.renderOrder = 2;
  mesh.userData.update = (dt, sky) => {
    tex.offset.x += dt * 0.012; tex.offset.y += dt * 0.007;
    const day = Math.min(1, Math.max(0, sky.dir.y * 4 + 0.3));
    mat.color.setScalar(0.35 + 0.65 * day);
  };
  return mesh;
}

export function buildWater(layout) {
  if (PS2 && typeof document !== 'undefined') return buildWaterPs2(layout);
  const grid = waterDepthGrid(layout, 256, layout.size * 0.75);
  const depthTex = new THREE.DataTexture(grid.data, grid.n, grid.n, THREE.RedFormat, THREE.UnsignedByteType);
  depthTex.minFilter = depthTex.magFilter = THREE.LinearFilter;
  depthTex.needsUpdate = true;
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
    uniforms: {
      uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color(1, 0.92, 0.75) },
      uHorizon: { value: new THREE.Color(0.55, 0.7, 0.85) }, uZenith: { value: new THREE.Color(0.12, 0.3, 0.62) },
      uShallow: { value: new THREE.Color(0.05, 0.32, 0.36) }, uDeep: { value: new THREE.Color(0.01, 0.07, 0.17) },
      uFogColor: { value: new THREE.Color(0x9db9d6) }, uFogNear: { value: 250 }, uFogFar: { value: 800 },
      uDepth: { value: depthTex }, uExtent: { value: grid.extent }, uDay: { value: 1 },
    },
  });
  const s = layout.size * 3;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s, s), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = layout.waterLevel;
  mesh.renderOrder = 2;
  /** Call once per frame with the sky so the water follows the time of day. */
  mesh.userData.update = (dt, sky) => {
    const u = mat.uniforms;
    u.uTime.value += dt;
    u.uSunDir.value.copy(sky.dir);
    const day = Math.min(1, Math.max(0, sky.dir.y * 4 + 0.3));
    u.uDay.value = day;
    u.uFogColor.value.copy(sky.scene.fog.color);
    const k = 0.15 + 0.85 * day;
    u.uHorizon.value.setRGB(0.55 * k, 0.7 * k, 0.85 * k);
    u.uZenith.value.setRGB(0.12 * k, 0.3 * k, 0.62 * k);
    u.uShallow.value.setRGB(0.05 * k, 0.32 * k, 0.36 * k);
    u.uDeep.value.setRGB(0.01 * k, 0.07 * k, 0.17 * k);
  };
  return mesh;
}
