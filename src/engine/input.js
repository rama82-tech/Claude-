export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.hit = new Set();
    this.dx = 0; this.dy = 0;
    this.right = false;
    this.locked = false;
    this.lockHandlers = [];
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.down.add(e.code); this.hit.add(e.code);
      if (['Space', 'Tab'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
    addEventListener('mousemove', (e) => { if (this.locked) { this.dx += e.movementX; this.dy += e.movementY; } });
    addEventListener('mousedown', (e) => { if (e.button === 0) { this.down.add('Mouse0'); this.hit.add('Mouse0'); } if (e.button === 2) this.right = true; });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.down.delete('Mouse0'); if (e.button === 2) this.right = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      for (const fn of this.lockHandlers) fn(this.locked);
    });
  }

  held(code) { return this.down.has(code); }
  pressed(code) { return this.hit.has(code); }
  lookDown() { return this.right; }
  mouseDelta() { const d = { x: this.dx, y: this.dy }; this.dx = 0; this.dy = 0; return d; }
  onLockChange(fn) { this.lockHandlers.push(fn); }
  requestLock() { try { const p = this.canvas.requestPointerLock(); p?.catch?.(() => {}); } catch { /* headless or denied */ } }
  /** Call once per frame after all systems have read `pressed`. */
  endFrame() { this.hit.clear(); }
}
