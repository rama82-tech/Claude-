import * as THREE from 'three';
import { Sky as SkyDome } from 'three/examples/jsm/objects/Sky.js';
import { setNightGlow } from '../world/materials.js';
import { PS2 } from './style.js';

/** Sun elevation (rad, 0 at 06:00 and 18:00, PI/2 at noon) and light intensity for a time of day in hours. */
export function sunState(hours) {
  const raw = ((hours - 6) / 12) * Math.PI;
  const elevation = Math.asin(Math.sin(raw));
  const intensity = elevation <= 0 ? 0 : Math.sqrt(Math.sin(elevation)) * 2.4;
  return { elevation, intensity, azimuth: 0.6 };
}

const DAY_FOG = new THREE.Color(0x9db9d6), NIGHT_FOG = new THREE.Color(0x070b14);

export class Sky {
  constructor(scene, renderer) {
    this.scene = scene;
    this.hours = 14;
    if (PS2) {
      this.dome = new THREE.Mesh(new THREE.SphereGeometry(2200, 24, 14), new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 0.9, 0.6) } },
        vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec3 vDir; uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunCol;
          void main() {
            float h = vDir.y;
            vec3 c = h > 0.0 ? mix(uHorizon, uTop, pow(h, 0.55)) : uHorizon * 0.9;
            float s = max(dot(normalize(vDir), normalize(uSunDir)), 0.0);
            c += uSunCol * (pow(s, 900.0) * 2.5 + pow(s, 14.0) * 0.22);
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }));
      this.dome.userData.ps2 = true;
    } else {
      this.dome = new SkyDome();
      this.dome.scale.setScalar(4500);
      const u = this.dome.material.uniforms;
      u.turbidity.value = 6; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
    }
    scene.add(this.dome);
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2);
    this.sun.castShadow = !PS2; // PS2 games had no real-time building shadows; blob shadows are used instead
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = -140; s.right = 140; s.top = 140; s.bottom = -140; s.near = 10; s.far = 700;
    this.sun.shadow.bias = -0.0005;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xcfe3ff, 0x6b6a58, 1);
    scene.add(this.hemi);
    scene.fog = PS2 ? new THREE.Fog(DAY_FOG.clone(), 70, 330) : new THREE.Fog(DAY_FOG.clone(), 250, 800);
    renderer.shadowMap.enabled = !PS2;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = PS2 ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.6;
    // image-based lighting: the sky is rendered to a small cube map so glass, paint and wet asphalt reflect it
    this.renderer = renderer;
    this.pmrem = PS2 ? null : new THREE.PMREMGenerator(renderer);
    this.envDome = PS2 ? new THREE.Object3D() : new SkyDome();
    this.envDome.scale.setScalar(50);
    this.envScene = new THREE.Scene();
    this.envScene.add(this.envDome);
    this.envHours = -99;
    this.setTimeOfDay(14);
  }

  refreshEnvironment() {
    const src = this.dome.material.uniforms, dst = this.envDome.material.uniforms;
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) dst[k].value = src[k].value;
    dst.sunPosition.value.copy(src.sunPosition.value);
    this.envTarget?.dispose();
    this.envTarget = this.pmrem.fromScene(this.envScene, 0.02);
    this.scene.environment = this.envTarget.texture;
    this.envHours = this.hours;
  }

  setTimeOfDay(hours) {
    this.hours = ((hours % 24) + 24) % 24;
    const raw = ((this.hours - 6) / 12) * Math.PI;
    const { intensity } = sunState(this.hours);
    const dir = new THREE.Vector3(Math.cos(0.6) * Math.cos(raw), Math.sin(raw), Math.sin(0.6) * Math.cos(raw));
    if (this.dome.userData.ps2) this.dome.material.uniforms.uSunDir.value.copy(dir); else this.dome.material.uniforms.sunPosition.value.copy(dir);
    this.dir = dir;
    const day = Math.min(1, Math.max(0, Math.sin(raw) * 4 + 0.3));
    if (PS2) {
      // flat, bright, saturated lighting: a strong ambient term and a warm sun, no tone mapping
      this.sun.intensity = intensity * 0.95;
      this.hemi.intensity = 0.25 + 1.25 * day;
      const dusk = Math.max(0, 1 - Math.abs(Math.sin(raw) - 0.12) * 5);
      const top = new THREE.Color(0x05081a).lerp(new THREE.Color(0x3f82d8), day);
      const hor = new THREE.Color(0x0e1630).lerp(new THREE.Color(0xc4dcee), day).lerp(new THREE.Color(0xf2a35c), dusk * 0.75);
      this.dome.material.uniforms.uTop.value.copy(top);
      this.dome.material.uniforms.uHorizon.value.copy(hor);
      this.scene.fog.color.copy(hor);
      setNightGlow(Math.min(1, Math.max(0, 1 - day * 1.6)) * 1.4);
      return;
    }
    this.sun.intensity = intensity;
    this.hemi.intensity = 0.06 + 0.7 * day;
    this.scene.environmentIntensity = 0.03 + 0.12 * day;
    if (Math.abs(this.hours - this.envHours) > 0.3 && this.pmrem) this.refreshEnvironment();
    this.scene.fog.color.copy(NIGHT_FOG).lerp(DAY_FOG, day);
    setNightGlow(Math.min(1, Math.max(0, 1 - day * 1.6)) * 1.4);
  }

  /** Keeps shadows and the dome centred on the focus; one game day lasts 20 real minutes. */
  update(dt, focus) {
    this.setTimeOfDay(this.hours + (dt * 24) / (20 * 60));
    this.sun.target.position.set(focus.x, focus.y, focus.z);
    this.sun.position.set(focus.x + this.dir.x * 300, focus.y + Math.max(this.dir.y, 0.15) * 300, focus.z + this.dir.z * 300);
    this.dome.position.set(focus.x, 0, focus.z);
  }
}
