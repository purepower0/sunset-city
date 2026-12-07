import { skinTone } from './humans.js';
import * as THREE from 'three';
import { clamp, damp, angleDiff } from './util.js';
import { Arsenal } from './weapons.js';
import { makeWalker, makeController, walk, EYE } from './walk.js';

const WALK = 1.6, RUN = 4.4, SPRINT = 7.2, AIMWALK = 2.4, JUMP = 6.2, GRAV = -18;

export class Player {
  constructor(game, x, z) {
    this.game = game;
    this.kind = 'player';
    this.h = this.human = game.humans.create({ look: 'm_shirt', shirt: 0x3c4a44, pants: 0x2c3a55, skin: skinTone(0xd0a084), hair: 0x1b1410, shoes: 0x2a1d14, style: 0, scale: 1 });
    this.h.isPlayer = true;
    Object.assign(this, makeWalker(game.physics, x, z));
    this.cc = makeController(game.physics);
    this.vy = 0; this.grounded = false; this.yaw = 0; this.speed = 0;
    this.vehicle = null; this.ragdoll = 0; this.kick = new THREE.Vector3();
    this.health = 100; this.armor = 0; this.dead = false; this.aiming = false;
    this.arsenal = new Arsenal();
  }

  get position() { const t = this.body.translation(); return new THREE.Vector3(t.x, t.y, t.z); }

  update(dt, input, camYaw) {
    const h = this.human;
    h.weapon = this.arsenal.current;
    if (this.vehicle) { h.visible = false; return; }
    h.visible = true;
    const t = this.body.translation();
    const v = this.vel || (this.vel = new THREE.Vector3());
    let wantX = 0, wantZ = 0, accel = 0;
    if (this.dead || this.ragdoll > 0) {
      // knocked down or dead: slide with the hit, then (if alive) get back up
      if (this.ragdoll > 0) { this.ragdoll -= dt; if (this.ragdoll <= 0 && !this.dead) this.getUpT = 0.9; }
      this.kick.multiplyScalar(Math.exp(-3 * dt));
      v.set(this.kick.x, 0, this.kick.z);
      h.down = Math.min(1, h.down + dt * 6); h.aim = 0;
      this.aiming = false;
    } else {
      if (this.getUpT > 0) { this.getUpT -= dt; h.down = Math.max(0, this.getUpT / 0.9); }
      const f = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
      const s = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0);
      const len = Math.hypot(f, s);
      this.aiming = input.rightDown && !this.arsenal.weapon.melee;
      const firing = input.mouseDown && !this.arsenal.weapon.melee;
      const busy = this.getUpT > 0;
      let speed = 0, dir = this.yaw;
      if (len > 0 && !busy) {
        dir = Math.atan2(-s, f) + camYaw; // +X is to the left when facing +Z
        const walk = input.down('AltLeft') || input.down('KeyC') || input.down('ControlLeft');
        speed = this.aiming || firing ? AIMWALK : input.down('ShiftLeft') ? SPRINT : walk ? WALK : RUN;
        if (!this.grounded) speed = Math.max(Math.hypot(v.x, v.z), 2);
      }
      wantX = Math.sin(dir) * speed; wantZ = Math.cos(dir) * speed;
      // momentum: quick to start, quicker to stop, sluggish in the air
      accel = !this.grounded ? 4 : speed > Math.hypot(v.x, v.z) ? 16 : 22;
      const k = 1 - Math.exp(-accel * dt);
      v.x += (wantX - v.x) * k; v.z += (wantZ - v.z) * k;
      // facing: toward the camera when aiming/shooting, otherwise toward where we're going
      const faceTo = this.aiming || firing ? camYaw : len > 0 && !busy ? dir : this.yaw;
      const turn = this.aiming || firing ? 25 : Math.hypot(v.x, v.z) > 5 ? 9 : 13;
      this.yaw += angleDiff(this.yaw, faceTo) * Math.min(1, dt * turn);
      if (this.grounded && input.pressed('Space') && !busy) { this.vy = JUMP; this.grounded = false; h.jumpT = 0; }
      h.aim = this.aiming || firing ? 1 : 0;
      h.punch = Math.max(0, (h.punch || 0) - dt * 2.5);
    }
    const wasGrounded = this.grounded;
    const n = walk(this.game.physics, this.cc, this.body, this.collider, this, v.x, v.z, dt, GRAV, this.game.city.heightAt(t.x, t.z));
    if (!wasGrounded && this.grounded) h.landT = 0.25;
    // ran into a wall: lose that part of the velocity
    if (Math.abs(n.dx) < Math.abs(v.x * dt) * 0.5) v.x = n.dx / dt;
    if (Math.abs(n.dz) < Math.abs(v.z * dt) * 0.5) v.z = n.dz / dt;
    if (t.y < -2.2 && !this.dead) this.game.killPlayer('drowned');
    // pose for the character renderer
    h.x = n.x; h.y = n.y - EYE; h.z = n.z;
    h.yaw = this.yaw;
    const sp = Math.hypot(n.dx, n.dz) / Math.max(dt, 1e-4);
    this.speed = sp;
    h.speed = this.dead || this.ragdoll > 0 ? 0 : sp;
    h.grounded = this.grounded;
    // local strafe direction (for aiming while moving)
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    h.fwd = (v.x * fx + v.z * fz); h.side = (v.x * -fz + v.z * fx);
    h.move = this.dead ? 0 : clamp(sp / 3, 0, 1);
    h.run = clamp((sp - WALK) / (SPRINT - WALK), 0, 1);
    h.phase += dt * (sp * 1.55 + 0.001);
  }

  // muzzle position in world space (approximate right hand at shoulder height)
  muzzle(dir) {
    const p = this.position;
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    return p.add(new THREE.Vector3(0, 0.55, 0)).addScaledVector(right, 0.25).addScaledVector(dir, 0.7);
  }

  knockDown(vx, vz) {
    if (this.ragdoll > 0 || this.vehicle || this.dead) return;
    this.ragdoll = 1.8; this.kick.set(vx, 0, vz); this.vy = 4; if (this.vel) this.vel.set(0, 0, 0);
  }

  teleport(x, y, z) { this.body.setTranslation({ x, y, z }, true); this.body.setNextKinematicTranslation({ x, y, z }); this.vy = 0; }
}
