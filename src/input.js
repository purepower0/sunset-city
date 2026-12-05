export class Input {
  constructor(el) {
    this.keys = new Set(); this.hits = new Set(); this.mx = 0; this.my = 0; this.mouseDown = false; this.locked = false;
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (!e.repeat) this.hits.add(e.code);
      this.keys.add(e.code);
      if (['Space', 'Tab', 'AltLeft', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    el.addEventListener('click', () => { if (!this.locked && !this.noLock) el.requestPointerLock?.(); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; });
    addEventListener('mousemove', (e) => { if (this.locked) { this.mx += e.movementX; this.my += e.movementY; } });
    addEventListener('mousedown', (e) => { if (e.button === 0) this.mouseDown = true; });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseDown = false; });
  }
  down(code) { return this.keys.has(code); }
  pressed(code) { return this.hits.has(code); }
  takeMouse() { const r = [this.mx, this.my]; this.mx = this.my = 0; return r; }
  endFrame() { this.hits.clear(); }
}
