import * as THREE from 'three';
import { Vehicle } from './vehicle.js';
import { N, P, RW, LANES, PARK } from './city.js';
import { clamp, angleDiff } from './util.js';

// Lanes run along the road grid. A car drives node -> node; at each intersection it picks
// straight / left / right and follows a curve. Steering is pure-pursuit on a polyline.
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const right = (d) => [-d[1], d[0]]; // facing +X, +Z is to the right

function laneLine(node, d, off) {
  const r = right(d);
  return [node[0] * P + r[0] * off, node[1] * P + r[1] * off];
}

export class Traffic {
  constructor(game) { this.game = game; this.cars = []; this.max = game.quality.traffic; this.maxParked = Math.round(game.quality.traffic * 0.8); this.spawnT = 0; this.parkT = 0; }

  // a parked car along a curb, 40-150 m from the player
  spawnParked(near) {
    for (let tries = 0; tries < 12; tries++) {
      const k = Math.floor(Math.random() * (N + 1)), seg = Math.floor(Math.random() * N);
      const alongX = Math.random() < 0.5, side = Math.random() < 0.5 ? 1 : -1;
      const t = seg * P + RW + 10 + Math.random() * (P - 2 * RW - 20);
      const x = alongX ? t : k * P + side * PARK, z = alongX ? k * P + side * PARK : t;
      const d = Math.hypot(x - near.x, z - near.z);
      if (d < 40 || d > 150) continue;
      if (this.cars.some((c) => { const p = c.position; return Math.hypot(p.x - x, p.z - z) < 7; })) continue;
      // face the direction of traffic on that side of the road
      const dir = alongX ? (side > 0 ? [1, 0] : [-1, 0]) : (side > 0 ? [0, -1] : [0, 1]);
      const v = new Vehicle(this.game, x, 0.9, z, Math.atan2(-dir[1], dir[0]));
      v.parked = true; v.handbrake = 1;
      this.cars.push(v);
      return v;
    }
    return null;
  }

  validDirs(node, from) {
    const out = [];
    for (let k = 0; k < 4; k++) {
      const d = DIRS[k], nx = node[0] + d[0], nz = node[1] + d[1];
      if (nx < 0 || nz < 0 || nx > N || nz > N) continue;
      if (from && d[0] === -from[0] && d[1] === -from[1]) continue; // no U-turns
      out.push(d);
    }
    return out;
  }

  // path for travelling from node a in direction d, then turning into nd at the next node
  buildPath(a, d, lane) {
    const off = LANES[lane];
    const b = [a[0] + d[0], a[1] + d[1]];
    const s = laneLine(a, d, off), e = laneLine(b, d, off);
    const pts = [];
    const start = RW + 3, end = P - RW - 3;
    for (let t = start; t <= end; t += 10) pts.push([s[0] + d[0] * t, s[1] + d[1] * t]);
    pts.push([s[0] + d[0] * end, s[1] + d[1] * end]);
    const choices = this.validDirs(b, d);
    const nd = choices[Math.floor(Math.random() * choices.length)] || d;
    // curve through the intersection (quadratic Bezier with corner control point)
    const p0 = pts[pts.length - 1];
    const ns = laneLine(b, nd, off);
    const p2 = [ns[0] + nd[0] * (RW + 3), ns[1] + nd[1] * (RW + 3)];
    let c;
    if (nd === d) c = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2];
    else { const r1 = right(d), r2 = right(nd); c = [b[0] * P + (r1[0] + r2[0]) * off, b[1] * P + (r1[1] + r2[1]) * off]; }
    for (let i = 1; i <= 6; i++) {
      const t = i / 6, u = 1 - t;
      pts.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p2[1]]);
    }
    return { pts, next: b, nd, turn: nd !== d, a, d, straight: pts.length - 6 };
  }

  spawn(nearPos) {
    // random lane start 90-200 m from the player, not in view of anything close
    for (let tries = 0; tries < 20; tries++) {
      const a = [Math.floor(Math.random() * (N + 1)), Math.floor(Math.random() * (N + 1))];
      const dirs = this.validDirs(a, null);
      const d = dirs[Math.floor(Math.random() * dirs.length)];
      const lane = Math.random() < 0.5 ? 0 : 1;
      const path = this.buildPath(a, d, lane);
      const p = path.pts[1];
      const dist = Math.hypot(p[0] - nearPos.x, p[1] - nearPos.z);
      if (dist < 90 || dist > 200) continue;
      if (this.cars.some((c) => c.position.distanceTo(new THREE.Vector3(p[0], 0.8, p[1])) < 14)) continue;
      const yaw = Math.atan2(-d[1], d[0]);
      const v = new Vehicle(this.game, p[0], 0.9, p[1], yaw);
      v.driver = 'ai';
      v.ai = { path, i: 1, lane, cruise: 11 + Math.random() * 4, stuck: 0 };
      this.cars.push(v);
      return v;
    }
    return null;
  }

  update(dt) {
    const g = this.game, pp = g.focusPosition();
    this.spawnT -= dt;
    if (this.spawnT <= 0 && this.cars.filter((c) => c.driver === 'ai').length < this.max) { this.spawnT = 0.25; this.spawn(pp); }
    this.parkT -= dt;
    if (this.parkT <= 0 && this.cars.filter((c) => c.parked && !c.driver).length < this.maxParked) { this.parkT = 0.3; this.spawnParked(pp); }
    for (const car of [...this.cars]) {
      const pos = car.pos;
      const d = Math.hypot(pos.x - pp.x, pos.z - pp.z);
      // despawn far away (never the player's car)
      if (!car.keep && d > (car.parked ? 190 : 260) && car !== g.player.vehicle && !(car.police && g.police.stars > 0 && d < 400)) { this.remove(car); continue; }
      if (car.driver === 'ai') this.drive(car, dt);
      else if (car.driver === null) { car.throttle = 0; car.steerInput = 0; car.handbrake = car.dead ? 1 : car.handbrake; }
    }
  }

  drive(car, dt) {
    const ai = car.ai, pts = ai.path.pts, pos = car.position;
    // advance along the path
    while (ai.i < pts.length - 1 && Math.hypot(pts[ai.i][0] - pos.x, pts[ai.i][1] - pos.z) < 6) ai.i++;
    if (ai.i >= pts.length - 1 && Math.hypot(pts[pts.length - 1][0] - pos.x, pts[pts.length - 1][1] - pos.z) < 6) {
      ai.path = this.buildPath(ai.path.next, ai.path.nd, ai.lane); ai.i = 0;
    }
    const tgt = ai.path.pts[Math.min(ai.i + 1, ai.path.pts.length - 1)];
    const want = Math.atan2(-(tgt[1] - pos.z), tgt[0] - pos.x);
    const err = angleDiff(car.yaw(), want);
    car.steerInput = clamp(err * 2.2, -1, 1);
    // speed: slow for turns and sharp steering, stop for obstacles ahead
    let target = ai.cruise;
    const turning = ai.path.turn && ai.i > ai.path.pts.length - 9;
    if (turning) target = 6.5;
    if (Math.abs(err) > 0.5) target = Math.min(target, 5);
    // traffic lights: stop at the line on red (and on yellow if there's room to stop)
    const pth = ai.path;
    if (ai.i < pth.straight) {
      const along = (pos.x - pth.a[0] * P) * pth.d[0] + (pos.z - pth.a[1] * P) * pth.d[1];
      const stopAt = P - RW - 4.6 - 2.4;
      const toLine = stopAt - along;
      const light = this.game.city.signalFor(pth.d[0] !== 0);
      if (toLine > -0.5 && toLine < 45 && (light === 'red' || (light === 'yellow' && toLine > 14))) target = Math.min(target, Math.max(0, toLine * 0.45));
    }
    const block = this.obstacleAhead(car);
    if (block < 22) target = Math.min(target, Math.max(0, (block - 7) * 0.8));
    const v = car.speed;
    car.throttle = v < target - 0.5 ? clamp((target - v) * 0.4, 0.2, 0.8) : v > target + 1 ? -clamp((v - target) * 0.3, 0.2, 1) : 0;
    if (target === 0 && v < 0.5) car.throttle = 0;
    car.handbrake = target < 0.3 && Math.abs(v) < 1.5 ? 1 : 0; // hold still at lights / behind cars
    // stuck or flipped: give up and get despawned when out of sight
    if (car.isUpsideDown() || (Math.abs(v) < 0.3 && block > 22)) ai.stuck += dt; else ai.stuck = 0;
    if (ai.stuck > 6) { car.driver = null; }
  }

  obstacleAhead(car) {
    const g = this.game, pos = car.position, f = car.forward(new THREE.Vector3());
    let best = 99;
    const check = (x, z, rad) => {
      const dx = x - pos.x, dz = z - pos.z;
      const along = dx * f.x + dz * f.z;
      if (along < 0 || along > 30) return;
      const side = Math.abs(dx * f.z - dz * f.x);
      if (side < rad) best = Math.min(best, along);
    };
    for (const o of this.cars) if (o !== car) { const p = o.pos; check(p.x, p.z, 2.2); }
    for (const p of g.peds.list) if (!p.dead) check(p.h.x, p.h.z, 1.6);
    for (const c of g.police.cops) if (!c.dead) check(c.h.x, c.h.z, 1.6);
    for (const c of g.people.list) if (!c.dead) check(c.h.x, c.h.z, 1.6);
    const pp = g.player.vehicle ? null : g.player.position;
    if (pp) check(pp.x, pp.z, 1.8);
    return best;
  }

  add(v) { this.cars.push(v); }
  remove(car) { const i = this.cars.indexOf(car); if (i >= 0) this.cars.splice(i, 1); car.destroy(); }
}
