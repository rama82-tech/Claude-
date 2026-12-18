// Colour depth. At 8 bits every canvas holds 8 bits per channel, as browsers do by default. At 16, every 2D canvas
// is half float (colorType "float16": 11 bits of precision or more between 0 and 1, so 8x finer steps than 8-bit
// at mid-grey and far finer in the shadows), and the WebGL passes use half-float textures and drawing buffers to
// match. Soft gradients, glows, blurs and dark falloffs then keep their steps fine all the way to the output.
// Values stay within black..white: the browser clips additive blends and filters at white, so this is precision,
// not HDR headroom.

let deep = false;
const originalGetContext = HTMLCanvasElement.prototype.getContext;

/** Sets the depth for every canvas made from now on: 8 or 16. */
export function setDepth(bits) {
  deep = bits === 16;
  HTMLCanvasElement.prototype.getContext = deep
    ? function getContext(type, attrs) {
      return originalGetContext.call(this, type, type === '2d' ? { colorType: 'float16', ...attrs } : attrs);
    }
    : originalGetContext;
}

export const isDeep = () => deep;

/** Uploads a canvas or image into the bound 2D texture at the working depth. */
export function texImage(gl, source) {
  if (deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, source);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
}

/** Sizes a WebGL canvas's drawing buffer, half float when deep. */
export function sizeBuffer(gl, canvas, w, h) {
  canvas.width = w;
  canvas.height = h;
  if (deep && gl.drawingBufferStorage && gl.getExtension('EXT_color_buffer_float')) gl.drawingBufferStorage(gl.RGBA16F, w, h);
}

/**
 * The WebGL canvas's drawing buffer as a new 2D canvas. When deep, pixels are read back as floats (drawImage from
 * a half-float drawing buffer is not reliable in every browser build): premultiplied, bottom-up -> straight, top-down.
 */
export function glToCanvas(gl, glCanvas, w, h, newCanvas) {
  const out = newCanvas(w, h);
  if (!deep) {
    out.getContext('2d').drawImage(glCanvas, 0, 0);
    return out;
  }
  const f = new Float32Array(w * h * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, f);
  const d = new Float16Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const src = (h - 1 - y) * w * 4, dst = y * w * 4;
    for (let x = 0; x < w * 4; x += 4) {
      const a = f[src + x + 3];
      if (a <= 0) continue;
      d[dst + x] = f[src + x] / a;
      d[dst + x + 1] = f[src + x + 1] / a;
      d[dst + x + 2] = f[src + x + 2] / a;
      d[dst + x + 3] = Math.min(1, a);
    }
  }
  out.getContext('2d').putImageData(new ImageData(d, w, h, { pixelFormat: 'rgba-float16' }), 0, 0);
  return out;
}
