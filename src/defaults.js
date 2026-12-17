// Default filling for a structurally valid scene. No zod here: the Studio
// runs this in the browser.

const CONTENT_BOX = new Set(['solid', 'image', 'video', 'precomp']);

/** Returns a copy of the scene with every optional field filled in. */
export function fillDefaults(scene) {
  const s = structuredClone(scene);
  s.assets ??= {};
  for (const comp of Object.values(s.compositions)) {
    for (const l of comp.layers) {
      l.in ??= 0;
      l.out ??= comp.duration;
      l.startOffset ??= 0;
      l.visible ??= true;
      l.blendMode ??= 'normal';
      l.effects ??= [];
      l.masks ??= [];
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
      }
      if (l.type === 'solid') l.size ??= [comp.width, comp.height];
    }
  }
  return s;
}
