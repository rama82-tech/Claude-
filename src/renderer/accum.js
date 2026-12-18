// GPU averaging for motion blur: canvases are uploaded as textures (alpha
// premultiplied), added into a half-float buffer with a weight each, and the
// sum is drawn back into a 2D canvas. No pixel readback to JavaScript.
import { newCanvas } from './canvas.js';
import { texImage, sizeBuffer, isDeep, glToCanvas } from './depth.js';

let gl = null, glCanvas = null, addProg, outProg, srcTex, accTex, fbo, size = [0, 0], sizedDeep = null;

const VERT = `#version 300 es
in vec2 p; out vec2 uv;
void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
const ADD = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D src; uniform float weight; out vec4 o;
void main() { o = texture(src, uv) * weight; }`;
const OUT = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D acc; out vec4 o;
void main() { o = texture(acc, uv); }`;

function program(fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'p');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

function init() {
  glCanvas = document.createElement('canvas');
  gl = glCanvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('WebGL2 is not available for motion blur');
  gl.getExtension('EXT_color_buffer_float');
  addProg = program(ADD);
  outProg = program(OUT);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const tex = () => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  };
  srcTex = tex();
  accTex = tex();
  fbo = gl.createFramebuffer();
}

function resize(w, h) {
  if (size[0] === w && size[1] === h && sizedDeep === isDeep()) return;
  size = [w, h];
  sizedDeep = isDeep();
  sizeBuffer(gl, glCanvas, w, h);
  gl.bindTexture(gl.TEXTURE_2D, accTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, accTex, 0);
}

/** Starts a weighted sum of w×h canvases. */
export function beginAccum(w, h) {
  if (!gl) init();
  resize(w, h);
  gl.viewport(0, 0, w, h);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return {
    /** Adds weight × canvas (premultiplied). */
    add(canvas, weight) {
      gl.bindTexture(gl.TEXTURE_2D, srcTex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      texImage(gl, canvas);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, w, h);
      gl.useProgram(addProg);
      gl.uniform1i(gl.getUniformLocation(addProg, 'src'), 0);
      gl.uniform1f(gl.getUniformLocation(addProg, 'weight'), weight);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
    },
    /** The sum as a new 2D canvas. */
    finish() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(outProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, accTex);
      gl.uniform1i(gl.getUniformLocation(outProg, 'acc'), 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return glToCanvas(gl, glCanvas, w, h, newCanvas);
    },
  };
}
