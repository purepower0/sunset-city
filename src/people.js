import * as THREE from 'three';
import { skinTone } from './humans.js';
import { makeWalker, makeController, walk, EYE } from './walk.js';
import { angleDiff } from './util.js';
import { Sound } from './audio.js';

// The cast: subtitle name and colour, and how they look (see docs/MISSIONS.md, "Cast looks").
const WHITE = skinTone(0xd2a488);
export const CAST = {
  andrew: { name: 'Andrew', color: '#a9d6b2' },
  june: { name: 'June', color: '#f7e08a', body: { look: 'f_jacket', shirt: 0xe9dc98, pants: 0x1c2946, skin: 0xf0d6c0, hair: 0x3a2417, shoes: 0xe9e5dc } },
  dolly: { name: 'Dolly', color: '#cbb4ea', body: { look: 'f_jacket+f_tee', shirt: 0x17161a, pants: 0x8a7bb0, skin: WHITE, hair: 0xa39c92, shoes: 0x151417, scale: .97 } },
  lucky: { name: 'Lucky', color: '#ffa488', body: { look: 'm_shirt', shirt: 0xf0705a, pants: 0xe6dcc2, skin: WHITE, hair: 0x9b9890, shoes: 0x6b4a30 } },
  goon1: { name: 'Dolly\'s man', color: '#bbb', body: { look: 'm_shirt+m_hood', shirt: 0x121215, pants: 0x141417, skin: skinTone(0xb98a6a), hair: 0x15110e, shoes: 0x0e0e10, scale: 1.05 } },
  goon2: { name: 'Dolly\'s man', color: '#bbb', body: { look: 'm_shirt+m_tee', shirt: 0x121215, pants: 0x141417, skin: skinTone(0xd0a080), hair: 0x5b3d22, shoes: 0x0e0e10, scale: 1.03 } },
};

// A story character: can stand, look, walk to a spot, or brawl with the player.
export class Person {
  constructor(game, who, x, z, yaw = 0, o = {}) {
    this.game = game; this.who = who; this.kind = 'npc'; this.hp = o.hp ?? 100; this.dead = false; this.o = o; this.hostile = !!o.fight;
    this.h = game.humans.create({ style: 0, scale: 1, ...CAST[who]?.body, ...o.body, mood: o.mood });
    this.vel = new THREE.Vector3(); this.vy = 0; this.grounded = true; this.path = []; this.speed = 0;
    this.stun = 0; this.cool = 1 + Math.random(); this.wind = 0; this.side = Math.random() < .5 ? -1 : 1;
    if (o.fight) { Object.assign(this, makeWalker(game.physics, x, z)); this.cc = makeController(game.physics); }
    this.place(x, z, yaw);
  }
  place(x, z, yaw) {
    const h = this.h; h.x = x; h.z = z; h.y = this.game.city.heightAt(x, z) + .01; if (yaw !== undefined) h.yaw = this.yaw = yaw;
    if (this.body) { const p = { x, y: h.y + EYE, z }; this.body.setTranslation(p, true); this.body.setNextKinematicTranslation(p); }
    this.path = [];
  }
  get position() { return new THREE.Vector3(this.h.x, this.h.y, this.h.z); }
  face(x, z) { this.yaw = Math.atan2(x - this.h.x, z - this.h.z); }
  walkTo(x, z, speed = 1.5, then = null) { this.path.push({ x, z, speed, then }); return this; }

  hurt(dmg, attacker, dir, knock = 0) {
    if (this.dead || !this.hostile) return;
    this.hp -= dmg; this.stun = .42; this.wind = 0; this.h.hit = 1; this.cool = Math.max(this.cool, .5);
    if (dir) this.vel.set(dir.x * 2.6, 0, dir.z * 2.6);
    if (this.hp <= 0) { this.dead = true; this.h.guard = false; this.h.look = null; if (dir) this.vel.set(dir.x * 3.4, 0, dir.z * 3.4); if (this.collider) this.collider.setEnabled(false); this.o.onDown?.(this); }
  }

  update(dt) {
    const h = this.h;
    if (this.dead) { h.down = Math.min(1, h.down + dt * 4); h.speed = 0; this.vel.multiplyScalar(Math.exp(-4 * dt)); h.x += this.vel.x * dt; h.z += this.vel.z * dt; h.y = this.game.city.heightAt(h.x, h.z) + .01; return; }
    h.guard = this.hostile && !this.calm;
    if (h.guard) { this.brawl(dt); return; }
    const p = this.path[0];
    if (p) {
      const dx = p.x - h.x, dz = p.z - h.z, d = Math.hypot(dx, dz), st = p.speed * dt;
      this.yaw = Math.atan2(dx, dz);
      if (d <= st + .03) { h.x = p.x; h.z = p.z; this.path.shift(); p.then?.(this); } else { h.x += dx / d * st; h.z += dz / d * st; }
      this.speed += (p.speed - this.speed) * Math.min(1, dt * 8);
    } else this.speed += (0 - this.speed) * Math.min(1, dt * 9);
    h.y = this.game.city.heightAt(h.x, h.z) + .01; h.speed = this.speed < .1 ? 0 : this.speed;
    h.yaw += angleDiff(h.yaw, this.yaw) * Math.min(1, dt * 7);
    if (this.body) this.body.setNextKinematicTranslation({ x: h.x, y: h.y + EYE, z: h.z });
  }

  // fists: close in, take turns swinging, stagger when hit
  brawl(dt) {
    const g = this.game, pl = g.player, h = this.h, t = this.body.translation(), q = pl.vehicle ? pl.vehicle.position : pl.position;
    const dx = q.x - t.x, dz = q.z - t.z, d = Math.hypot(dx, dz) || .01, nx = dx / d, nz = dz / d, mine = g.people.turn(this);
    let mx = 0, mz = 0, sp = 0;
    this.stun -= dt; this.cool -= dt;
    if (this.stun > 0) { this.vel.multiplyScalar(Math.exp(-7 * dt)); mx = this.vel.x; mz = this.vel.z; sp = 1; }
    else if (this.wind > 0) {
      this.wind -= dt;
      if (this.wind <= 0) { if (d < 1.75 && !pl.dead && !pl.vehicle && pl.ragdoll <= 0) { g.damageActor(pl, 6, this, new THREE.Vector3(nx, 0, nz)); pl.h.hit = 1; Sound.play('punch', q); g.fx.shake = Math.max(g.fx.shake, .25); } else Sound.play('whoosh', q); }
    } else if (!pl.dead) {
      const want = mine ? 1.15 : 2.7;
      if (d > want + .25) { sp = d > 5 ? 4.6 : mine ? 2.9 : 1.7; mx = nx * sp; mz = nz * sp; }
      else if (mine && this.cool <= 0) { h.punch = 1; this.wind = .22; this.cool = .85 + Math.random() * .8; }
      else { const b = d < want - .35 ? -1.1 : 0; mx = -nz * this.side * .8 + nx * b; mz = nx * this.side * .8 + nz * b; if (Math.random() < dt * .4) this.side *= -1; }
    }
    // the other one keeps his distance so they don't stand inside each other
    for (const o of g.people.list) if (o !== this && o.hostile && !o.dead) { const ex = t.x - o.h.x, ez = t.z - o.h.z, e = Math.hypot(ex, ez); if (e < 1.1 && e > .01) { mx += ex / e * 1.6; mz += ez / e * 1.6; } }
    if (d < .8) { mx -= nx * 2; mz -= nz * 2; }
    const mv = walk(g.physics, this.cc, this.body, this.collider, this, mx, mz, dt, -18, g.city.heightAt(t.x, t.z));
    h.x = mv.x; h.y = mv.y - EYE; h.z = mv.z;
    h.yaw += angleDiff(h.yaw, Math.atan2(nx, nz)) * Math.min(1, dt * 10); this.yaw = h.yaw;
    h.speed = this.stun > 0 ? 0 : Math.hypot(mv.dx, mv.dz) / Math.max(dt, 1e-4); h.punch = Math.max(0, h.punch - dt * 2.5);
    // run over
    for (const car of g.traffic.cars) { const c = car.pos; if (Math.abs(c.x - h.x) > 3 || Math.abs(car.speed) < 5) continue; if (Math.hypot(c.x - h.x, c.z - h.z) < 1.9) { const v = car.body.linvel(); this.hurt(200, null, new THREE.Vector3(v.x, 0, v.z).normalize()); } }
  }
  remove() { this.game.humans.remove(this.h); if (this.body) this.game.physics.world.removeRigidBody(this.body); if (this.cc) this.game.physics.world.removeCharacterController(this.cc); }
}

export class People {
  constructor(game) { this.game = game; this.list = []; this.who = null; this.whoT = 0; }
  add(p) { this.list.push(p); return p; }
  remove(p) { const i = this.list.indexOf(p); if (i >= 0) { this.list.splice(i, 1); p.remove(); } }
  // only one brawler attacks at a time
  turn(p) { if (!this.who || this.who.dead || !this.list.includes(this.who) || this.who.stun > 0) this.who = p; return this.who === p; }
  hostileNear(pos, r) { return this.list.some((p) => p.hostile && !p.dead && Math.hypot(p.h.x - pos.x, p.h.z - pos.z) < r); }
  update(dt) {
    this.whoT -= dt; if (this.whoT <= 0) { this.whoT = 2.2; const c = this.list.filter((p) => p.hostile && !p.dead); this.who = c[Math.floor(Math.random() * c.length)] || null; }
    for (const p of [...this.list]) p.update(dt);
  }
}
