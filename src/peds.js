import * as THREE from 'three';
import { CURB } from './city.js';

// Pedestrians walk loops around the sidewalks of nearby blocks.
export class Peds {
  constructor(game) { this.game = game; this.list = []; this.max = game.quality.peds; this.spawnT = 0; }

  groundAt(x, z) {
    for (const b of this.game.city.blocks) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) return CURB;
    return 0;
  }

  spawn(pp) {
    const blocks = this.game.city.blocks.filter((b) => {
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, d = Math.hypot(cx - pp.x, cz - pp.z);
      return d > 30 && d < 140;
    });
    if (!blocks.length) return;
    const b = blocks[Math.floor(Math.random() * blocks.length)];
    const inset = 1.2 + Math.random() * 2;
    const w = b.x1 - b.x0 - inset * 2, d = b.z1 - b.z0 - inset * 2;
    const p = {
      b, inset, w, d, len: 2 * (w + d), s: Math.random() * 2 * (w + d), dir: Math.random() < 0.5 ? 1 : -1,
      speed: 1.1 + Math.random() * 0.5, h: this.game.humans.create(), dead: false, vel: new THREE.Vector3(), downT: 0, flee: 0,
    };
    this.place(p, 0);
    const dist = Math.hypot(p.h.x - pp.x, p.h.z - pp.z);
    if (dist < 25) { this.game.humans.remove(p.h); return; }
    this.list.push(p);
  }

  // position on the loop around the block
  place(p, dt) {
    const { b, inset, w, d } = p;
    let s = ((p.s % p.len) + p.len) % p.len;
    let x, z, yaw;
    if (s < w) { x = b.x0 + inset + s; z = b.z0 + inset; yaw = Math.PI / 2; }
    else if (s < w + d) { x = b.x1 - inset; z = b.z0 + inset + (s - w); yaw = 0; }
    else if (s < 2 * w + d) { x = b.x1 - inset - (s - w - d); z = b.z1 - inset; yaw = -Math.PI / 2; }
    else { x = b.x0 + inset; z = b.z1 - inset - (s - 2 * w - d); yaw = Math.PI; }
    if (p.dir < 0) yaw += Math.PI;
    const h = p.h;
    h.x = x; h.z = z; h.y = CURB;
    // turn smoothly at corners
    let dy = yaw - h.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    h.yaw += dy * Math.min(1, dt * 8);
  }

  update(dt) {
    const g = this.game, pp = g.focusPosition();
    this.spawnT -= dt;
    if (this.spawnT <= 0 && this.list.filter((p) => !p.dead).length < this.max) { this.spawnT = 0.15; this.spawn(pp); }
    const cars = g.traffic.cars;
    for (const p of [...this.list]) {
      const h = p.h;
      const dist = Math.hypot(h.x - pp.x, h.z - pp.z);
      if (dist > 170 || (p.dead && p.downT > 25)) { this.remove(p); continue; }
      if (p.dead) {
        p.downT += dt;
        p.vel.y -= 15 * dt;
        h.x += p.vel.x * dt; h.y += p.vel.y * dt; h.z += p.vel.z * dt;
        const gy = this.groundAt(h.x, h.z);
        if (h.y < gy) { h.y = gy; p.vel.y = Math.abs(p.vel.y) > 3 ? -p.vel.y * 0.3 : 0; p.vel.x *= 0.85; p.vel.z *= 0.85; }
        h.down = Math.min(1, h.down + dt * 4);
        h.move = 0;
        continue;
      }
      // flee from fast cars nearby
      let speed = p.speed;
      for (const c of cars) {
        const cp = c.position, cd = Math.hypot(cp.x - h.x, cp.z - h.z);
        if (cd < 9 && Math.abs(c.speed) > 8) { p.flee = 2; }
        if (cd < 3.2 && Math.abs(c.speed) > 3) this.checkHit(p, c);
      }
      if (p.dead) continue;
      if (p.flee > 0) { p.flee -= dt; speed = 4.5; }
      p.s += p.dir * speed * dt;
      this.place(p, dt);
      h.move = 1; h.run = p.flee > 0 ? 1 : 0;
      h.phase += dt * speed * 1.55;
    }
  }

  checkHit(p, car) {
    // is the pedestrian inside the car's footprint?
    const cp = car.position, f = car.forward(new THREE.Vector3());
    const dx = p.h.x - cp.x, dz = p.h.z - cp.z;
    const along = dx * f.x + dz * f.z, side = dx * f.z - dz * f.x;
    if (Math.abs(along) > 2.7 || Math.abs(side) > 1.3) return;
    const lv = car.body.linvel();
    p.dead = true; p.downT = 0;
    p.vel.set(lv.x * 0.8 + (Math.random() - 0.5) * 2, 3 + Math.hypot(lv.x, lv.z) * 0.15, lv.z * 0.8 + (Math.random() - 0.5) * 2);
    p.h.downYaw = Math.random() * 6;
    this.game.onPedHit(p, car);
  }

  remove(p) { const i = this.list.indexOf(p); if (i >= 0) this.list.splice(i, 1); this.game.humans.remove(p.h); }
}
