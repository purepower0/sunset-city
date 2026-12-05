export class Input {
  constructor(el) {
    this.keys = new Set(); this.hits = new Set(); this.mx = 0; this.my = 0; this.mouseDown = false; this.rightDown = false; this.wheel = 0; this.clicks = 0; this.locked = false;
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (!e.repeat) this.hits.add(e.code);
      this.keys.add(e.code);
      if (['Space', 'Tab', 'AltLeft', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouseDown = false; this.rightDown = false; });
    el.addEventListener('click', () => { if (!this.locked && !this.noLock) el.requestPointerLock?.(); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; });
    addEventListener('mousemove', (e) => { if (this.locked) { this.mx += e.movementX; this.my += e.movementY; } });
    addEventListener('mousedown', (e) => { if (!this.locked) return; if (e.button === 0) { this.mouseDown = true; this.clicks++; } if (e.button === 2) this.rightDown = true; });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseDown = false; if (e.button === 2) this.rightDown = false; });
    addEventListener('wheel', (e) => { if (this.locked) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
  }
  down(code) { return this.keys.has(code); }
  pressed(code) { return this.hits.has(code); }
  takeMouse() { const r = [this.mx, this.my]; this.mx = this.my = 0; return r; }
  takeWheel() { const w = this.wheel; this.wheel = 0; return w; }
  takeClicks() { const c = this.clicks; this.clicks = 0; return c; }
  endFrame() { this.hits.clear(); }
}
