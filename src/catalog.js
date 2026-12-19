// Shared, dependency-free lists used by the schema and the Studio.

export const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'colorDodge', 'colorBurn',
  'hardLight', 'softLight', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'add'];

/** Shapes of the warp effect's bend. */
export const WARP_STYLES = ['arc', 'arcLower', 'arcUpper', 'arch', 'bulge', 'flag', 'wave', 'rise', 'fisheye', 'inflate', 'squeeze', 'twist'];

export const EASES = ['linear', 'hold', 'easeIn', 'easeOut', 'easeInOut'];

/** Parameters (and starting values) of each effect type. */
export const EFFECT_DEFAULTS = {
  blur: { radius: 10 },
  dropShadow: { offset: [8, 8], blur: 8, color: '#00000099' },
  glow: { radius: 12, color: '#ffffff', intensity: 1 },
  adjust: { brightness: 100, contrast: 100, saturation: 100, hueRotate: 0 },
  fill: { color: '#ffffff' },
  chromaKey: { color: '#00ff00', tolerance: 30, softness: 20, spill: 50 },
  lumaKey: { remove: 'dark', threshold: 50, softness: 10 },
  noise: { amount: 10, colored: false },
  turbulentDisplace: { amount: 50, size: 100, complexity: 1, evolution: 0 },
  roughenEdges: { border: 8, sharpness: 1, size: 30, complexity: 3, evolution: 0 },
  halftone: { size: 10, angle: 45, source: 'luma' },
  rgbSplit: { offset: [6, 0] },
  warp: { style: 'arc', bend: 50, horizontal: true },
  venetianBlinds: { completion: 50, direction: 0, width: 20, feather: 0 },
};

/** Named easing choices offered in the Studio: [label, value written to the keyframe]. */
export const EASE_CHOICES = [
  ['Linear', 'linear'], ['Hold', 'hold'], ['Ease in', 'easeIn'], ['Ease out', 'easeOut'], ['Ease in-out', 'easeInOut'],
  ['Overshoot', [0.34, 1.56, 0.64, 1]], ['Snap (fast out)', [0.16, 1, 0.3, 1]], ['Anticipate', [0.36, 0, 0.66, -0.56]],
];
