import * as THREE from 'three';
import { Vehicle } from '../vehicle.js';
import { N, P, RW } from '../city.js';
import { clamp, angleDiff } from '../util.js';

// A car that hunts the player's car and rams it. It never shoots. It makes a run, hits, drops back for a few
// seconds, then comes again, so there's always a rhythm to dodge.
const _f = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

export class Chaser {
  constructor(game, x, z, yaw, { type = 'sedan', color = 0x0c0c0f, speed = 12, side = 1 } = {}) {
    this.game = game; this.side = side; this.restT = 0; this.stuckT = 0; this.reverseT = 0; this.lostT = 0; this.node = null; this.nodeT = 0;
    const c = this.car = new Vehicle(game, x, 0.9, z, yaw, color, { type });
    c.spec = { ...c.spec, power: c.spec.power * 1.7, top: 62 };
    c.driver = 'npc'; c.keep = true; c.chaser = this; c.health = 900;
    c.body.setLinvel({ x: Math.cos(yaw) * speed, y: 0, z: -Math.sin(yaw) * speed }, true);
    game.traffic.add(c);
  }
  get out() { return this.car.dead || this.car.fireT > 0; }

  // the next crossing on the way from a to b along the street grid
  route(p, t) {
    const cn = [Math.round(p.x / P), Math.round(p.z / P)], tn = [clamp(Math.round(t.x / P), 0, N), clamp(Math.round(t.z / P), 0, N)];
    const onX = Math.abs(p.z - cn[1] * P) < RW + 2, onZ = Math.abs(p.x - cn[0] * P) < RW + 2, dx = tn[0] - cn[0], dz = tn[1] - cn[1];
    if (onX && !onZ) return dx ? [cn[0] + Math.sign(dx), cn[1]] : cn;
    if (onZ && !onX) return dz ? [cn[0], cn[1] + Math.sign(dz)] : cn;
    return Math.abs(dx) >= Math.abs(dz) ? [cn[0] + Math.sign(dx), cn[1]] : [cn[0], cn[1] + Math.sign(dz)];
  }

  update(dt, target) {
    const c = this.car, g = this.game; if (this.out) { if (c.driver === 'npc') { c.throttle = 0; c.driver = null; } return; }
    const p = c.position, t = target.position, v = target.body.linvel(), tv = Math.hypot(v.x, v.z), d = Math.hypot(t.x - p.x, t.z - p.z), sp0 = Math.abs(c.speed);
    this.restT -= dt; this.nodeT -= dt;
    if (d < 5.3 && this.restT <= 0) { this.touchT = (this.touchT || 0) + dt; if (!this.struck && Math.abs(sp0 - tv) > .8) { this.struck = true; this.onRam?.(this); } if (this.touchT > .5) this.hit(); } else this.touchT = 0; // no pushing: hit and let go
    // nobody in it: pull up nearby and wait, rather than mowing the player down
    if (target.driver !== 'player') { this.restT = Math.max(this.restT, 1.5); if (d < 13 + sp0 * sp0 / 11) { c.throttle = sp0 > 1 ? -1 : 0; c.handbrake = sp0 < 3 ? 1 : 0; c.steerInput = 0; return; } }
    let ax, az;
    const clear = d < 75 && g.clearLine(new THREE.Vector3(p.x, p.y + 1, p.z), new THREE.Vector3(t.x, t.y + 1, t.z));
    if (clear) {
      // aim for a spot beside the target, then swerve in
      const f = target.forward(_f), rx = -f.z, rz = f.x, off = this.restT > 0 ? 3.6 : d < 11 ? 0 : 2.2, lead = clamp(d / 30, 0, .6), back = this.restT > 0 ? 9 : 0;
      ax = t.x + v.x * lead + rx * off * this.side - f.x * back; az = t.z + v.z * lead + rz * off * this.side - f.z * back;
    } else {
      if (!this.node || this.nodeT <= 0 || Math.hypot(this.node[0] * P - p.x, this.node[1] * P - p.z) < 14) { const r = this.route(p, t); this.node = [clamp(r[0], 0, N), clamp(r[1], 0, N)]; this.nodeT = 6; }
      ax = this.node[0] * P + this.side * 2; az = this.node[1] * P + this.side * 2;
    }
    const err = angleDiff(c.yaw(), Math.atan2(-(az - p.z), ax - p.x)), sp = c.speed;
    if (this.reverseT > 0) { this.reverseT -= dt; c.throttle = -1; c.steerInput = -Math.sign(err || 1); c.handbrake = 0; return; }
    const want = this.restT > 0 ? Math.max(7, tv - (d < 16 ? 6 : 0)) : clamp(tv + 8 + (d - 12) * .22, 13, 50);
    c.steerInput = clamp(err * 2.4, -1, 1);
    const sharp = Math.abs(err) > .8;
    c.throttle = sharp && sp > 12 ? -.7 : sp < want ? 1 : sp > want + 4 ? -.5 : 0;
    c.handbrake = sharp && sp > 17 ? 1 : 0;
    if (Math.abs(sp) < 1.2 && c.throttle > .4) { this.stuckT += dt; if (this.stuckT > 1) { this.stuckT = 0; this.reverseT = 1.2; } } else this.stuckT = 0;
    // left far behind, or stuck on its roof, out of sight: turns up again on the road behind
    const bad = d > 120 || c.isUpsideDown() || (d > 60 && !clear);
    this.lostT = bad ? this.lostT + dt : 0;
    if (this.lostT > 4 && this.hidden(p)) this.reappear(target);
  }
  hidden(p) { const cam = this.game.camera, to = new THREE.Vector3(p.x, p.y + 1, p.z).sub(cam.position), d = to.length(), f = cam.getWorldDirection(new THREE.Vector3()); return d > 45 && (to.dot(f) / d < .55 || d > 130); }
  reappear(target) {
    const f = target.forward(new THREE.Vector3()), t = target.position, ax = Math.abs(f.x) > Math.abs(f.z), s = Math.sign(ax ? f.x : f.z);
    const road = Math.round((ax ? t.z : t.x) / P) * P, x = ax ? t.x - s * 62 : road + 3 * this.side, z = ax ? road + 3 * this.side : t.z - s * 62;
    if (x < 5 || z < 5 || x > N * P - 5 || z > N * P - 5 || !this.hidden(new THREE.Vector3(x, 1, z))) return;
    if (this.game.traffic.cars.some((o) => o !== this.car && o.position.distanceTo(new THREE.Vector3(x, .9, z)) < 8)) return;
    const yaw = ax ? (s > 0 ? 0 : Math.PI) : (s > 0 ? -Math.PI / 2 : Math.PI / 2), b = this.car.body, sp = Math.max(14, Math.abs(target.speed));
    b.setTranslation({ x, y: .9, z }, true); b.setRotation(new THREE.Quaternion().setFromAxisAngle(UP, yaw), true); b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    b.setLinvel({ x: Math.cos(yaw) * sp, y: 0, z: -Math.sin(yaw) * sp }, true); this.car.prevV = null; this.lostT = 0; this.node = null;
  }
  // it just hit the player: give them a breather
  hit() { if (this.restT <= 0) { this.restT = 2.4 + Math.random() * 1.6; this.touchT = 0; this.struck = false; this.side *= -1; } }
}
