// JS wrapper over the ozz-animation WebAssembly runtime built from native/ozz/ozz_runtime.cc.
import createModule from './vendor/ozz.js';

const MAX_LAYERS = 4;
let modulePromise = null;

/** @returns {Promise<Ozz>} */
export function loadOzz() {
  modulePromise ??= createModule().then((m) => new Ozz(m));
  return modulePromise;
}

class Ozz {
  constructor(mod) {
    this.mod = mod;
  }

  /** Copies bytes into WASM memory, runs fn(ptr), frees. */
  _withBytes(bytes, fn) {
    const m = this.mod;
    const ptr = m._malloc(bytes.length);
    try {
      m.HEAPU8.set(bytes, ptr);
      return fn(ptr);
    } finally {
      m._free(ptr);
    }
  }

  /** @param {Uint8Array} bytes @returns {OzzSkeleton} */
  loadSkeleton(bytes) {
    const h = this._withBytes(bytes, (p) => this.mod._ozz_load_skeleton(p, bytes.length));
    if (h < 0) throw new Error('ozz: invalid skeleton archive');
    return new OzzSkeleton(this, h);
  }
}

class OzzSkeleton {
  constructor(ozz, handle) {
    this.ozz = ozz;
    this.handle = handle;
    const m = ozz.mod;
    const n = m._ozz_skeleton_joint_count(handle);
    /** @type {string[]} */
    this.jointNames = Array.from({ length: n }, (_, i) => m.UTF8ToString(m._ozz_skeleton_joint_name(handle, i)));
  }

  /** @param {Uint8Array} bytes @returns {OzzAnimation} */
  loadAnimation(bytes) {
    const m = this.ozz.mod;
    const h = this.ozz._withBytes(bytes, (p) => m._ozz_load_animation(p, bytes.length));
    if (h < 0) throw new Error('ozz: invalid animation archive');
    return { handle: h, duration: m._ozz_animation_duration(h) };
  }

  createInstance() {
    return new OzzInstance(this.ozz, this);
  }
}

class OzzInstance {
  constructor(ozz, skeleton) {
    this.ozz = ozz;
    this.skeleton = skeleton;
    this.handle = ozz.mod._ozz_create_instance(skeleton.handle);
    const m = ozz.mod;
    // scratch: 4 ints (animations) + 4 floats (ratios) + 4 floats (weights)
    this._scratch = m._malloc(MAX_LAYERS * 12);
  }

  /**
   * Samples and blends up to 4 layers and returns model-space joint matrices
   * (joint count x 16 floats, column-major). The array is valid until the next call.
   * @param {{animation:{handle:number,duration:number}, ratio:number, weight:number}[]} layers
   * @returns {Float32Array}
   */
  evaluate(layers) {
    const m = this.ozz.mod;
    const count = Math.min(layers.length, MAX_LAYERS);
    const base = this._scratch;
    const ints = new Int32Array(m.HEAPU8.buffer, base, MAX_LAYERS);
    const floats = new Float32Array(m.HEAPU8.buffer, base + MAX_LAYERS * 4, MAX_LAYERS * 2);
    for (let i = 0; i < count; i++) {
      ints[i] = layers[i].animation.handle;
      floats[i] = layers[i].ratio;
      floats[MAX_LAYERS + i] = layers[i].weight;
    }
    const ptr = m._ozz_evaluate(this.handle, count, base, base + MAX_LAYERS * 4, base + MAX_LAYERS * 8);
    const n = this.skeleton.jointNames.length * 16;
    return new Float32Array(m.HEAPU8.buffer, ptr, n);
  }
}
