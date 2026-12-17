import { fillAnimator } from './textanim.js';

// Default filling for a structurally valid scene. No zod here: the Studio
// runs this in the browser.

const CONTENT_BOX = new Set(['solid', 'image', 'video', 'precomp', 'scene3d']);

/** Returns a copy of the scene with every optional field filled in. */
export function fillDefaults(scene) {
  const s = structuredClone(scene);
  s.assets ??= {};
  for (const comp of Object.values(s.compositions)) {
    if (comp.motionBlur) {
      comp.motionBlur.samples ??= 8;
      comp.motionBlur.shutter ??= 180;
    }
    for (const l of comp.layers) {
      l.in ??= 0;
      l.out ??= comp.duration;
      l.startOffset ??= 0;
      l.visible ??= true;
      l.blendMode ??= 'normal';
      l.motionBlur ??= true;
      l.effects ??= [];
      l.masks ??= [];
      if (l.puppet) {
        l.puppet.mesh ??= 16;
        l.puppet.rigidity ??= 1;
        for (const pin of l.puppet.pins) pin.position ??= [...pin.at];
      }
      const t = (l.transform ??= {});
      // null anchor = "center of the content box" (resolved at render time, when image sizes are known).
      t.anchor ??= CONTENT_BOX.has(l.type) ? null : [0, 0];
      // A parented layer starts on its parent's origin; a free layer at the comp center.
      t.position ??= l.parent !== undefined ? [0, 0] : [comp.width / 2, comp.height / 2];
      t.scale ??= [100, 100];
      t.rotation ??= 0;
      t.opacity ??= 100;
      if (l.type === 'text') {
        l.fontFamily ??= 'sans-serif';
        l.fontSize ??= 64;
        l.fontWeight ??= 400;
        l.fontStyle ??= 'normal';
        l.color ??= '#ffffff';
        l.align ??= 'center';
        l.tracking ??= 0;
        l.lineHeight ??= 1.2;
        l.reveal ??= 100;
        l.animators ??= [];
        l.animators.forEach(fillAnimator);
      }
      if (l.type === 'solid') l.size ??= [comp.width, comp.height];
      if (l.type === 'scene3d') fill3d(l, comp);
    }
  }
  return s;
}

function fill3d(l, comp) {
  l.size ??= [comp.width, comp.height];
  const c = (l.camera ??= {});
  c.position ??= [0, 0, 10];
  c.target ??= [0, 0, 0];
  c.fov ??= 35;
  c.roll ??= 0;
  c.near ??= 0.1;
  c.far ??= 1000;
  if (c.dof) c.dof.blur ??= 8;
  const e = (l.environment ??= {});
  e.preset ??= 'studio';
  e.intensity ??= 1;
  e.rotation ??= 0;
  l.exposure ??= 1;
  l.toneMapping ??= 'aces';
  l.lights ??= [];
  for (const o of l.objects) {
    o.position ??= [0, 0, 0];
    o.rotation ??= [0, 0, 0];
    o.scale ??= [1, 1, 1];
    o.visible ??= true;
    o.castShadow ??= true;
    o.receiveShadow ??= true;
  }
}
