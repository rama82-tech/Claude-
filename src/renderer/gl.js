// Small WebGL2 helpers for per-pixel work on 2D canvases: full-screen shader
// passes (keying) and textured triangle meshes (puppet warping). One shared
// context; results come back as ordinary 2D canvases.
import { newCanvas } from './canvas.js';

let gl = null, glCanvas = null, quad = null, meshBuf = null, meshIdx = null, srcTex = null;
const programs = new Map();

const PASS_VERT = `#version 300 es
in vec2 p; out vec2 uv;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;
const MESH_VERT = `#version 300 es
in vec2 p; in vec2 t; uniform vec2 size; out vec2 uv;
void main() { uv = t; gl_Position = vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, 0.0, 1.0); }`;
const COPY_FRAG = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D src; out vec4 o;
void main() { o = texture(src, uv); }`;

function init() {
  glCanvas = document.createElement('canvas');
  gl = glCanvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: true, preserveDrawingBuffer: true });
  if (!gl) throw new Error('WebGL2 is not available');
  quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  meshBuf = gl.createBuffer();
  meshIdx = gl.createBuffer();
  srcTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, srcTex);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
}

function program(vs, fs) {
  const key = vs + '\u0000' + fs;
  if (programs.has(key)) return programs.get(key);
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'p');
  gl.bindAttribLocation(p, 1, 't');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  programs.set(key, p);
  return p;
}

/** Uploads a canvas as the source texture. premultiplied=false gives straight (unmultiplied) colors. */
function upload(canvas, premultiplied, smooth) {
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, srcTex);
  const f = smooth ? gl.LINEAR : gl.NEAREST;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiplied);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
}

function target(w, h) {
  glCanvas.width = w;
  glCanvas.height = h;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, w, h);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
}

function readBack(w, h) {
  const out = newCanvas(w, h);
  out.getContext('2d').drawImage(glCanvas, 0, 0);
  return out;
}

function setUniforms(p, uniforms) {
  gl.uniform1i(gl.getUniformLocation(p, 'src'), 0);
  for (const [name, v] of Object.entries(uniforms)) {
    const loc = gl.getUniformLocation(p, name);
    if (loc === null) continue;
    if (typeof v === 'number') gl.uniform1f(loc, v);
    else if (v.length === 2) gl.uniform2fv(loc, v);
    else if (v.length === 3) gl.uniform3fv(loc, v);
    else gl.uniform4fv(loc, v);
  }
}

/**
 * Runs fragment shader `frag` over `src`. The shader reads `src` (straight
 * colors, unless premultiplied) at `uv` and must write premultiplied color.
 */
export function shaderPass(src, frag, uniforms = {}, { premultiplied = false } = {}) {
  if (!gl) init();
  const w = src.width, h = src.height;
  target(w, h);
  upload(src, premultiplied, false);
  const p = program(PASS_VERT, frag);
  gl.useProgram(p);
  setUniforms(p, uniforms);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.disableVertexAttribArray(1);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return readBack(w, h);
}

/**
 * Draws `src` as a textured triangle mesh into a new w×h canvas.
 * positions: [x, y, ...] in output pixels; uvs: [u, v, ...] in 0..1 of src; indices: triangles.
 */
export function drawMesh(src, positions, uvs, indices, w, h) {
  if (!gl) init();
  target(w, h);
  upload(src, true, true);
  const p = program(MESH_VERT, COPY_FRAG);
  gl.useProgram(p);
  setUniforms(p, { size: [w, h] });
  const n = positions.length / 2;
  const data = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) data.set([positions[2 * i], positions[2 * i + 1], uvs[2 * i], uvs[2 * i + 1]], i * 4);
  gl.bindBuffer(gl.ARRAY_BUFFER, meshBuf);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, meshIdx);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(indices), gl.STREAM_DRAW);
  // Overlapping folds: draw premultiplied "over" so the front-most (later) triangles win.
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_INT, 0);
  gl.disable(gl.BLEND);
  return readBack(w, h);
}
