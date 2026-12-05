import * as THREE from 'three';
import { clamp, damp, angleDiff } from './util.js';
import { Arsenal } from './weapons.js';
import { PERSON_GROUPS } from './physics.js';

const WALK = 1.6, RUN = 4.4, SPRINT = 7.2, AIMWALK = 2.4, JUMP = 6.2, GRAV = -18;

export class Player {
  constructor(game, x, z) {
    this.game = game;
    this.kind = 'player';
    const { R, world } = game.physics;
    this.h = this.human = game.humans.create({ shirt: 0x2b3a4a, pants: 0x2a2d33, skin: 0xd9a47e, hair: 0x1b1410, shoes: 0x1a1a1a, scale: 1 });
    this.h.isPlayer = true;
    this.body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, 1.2, z));
    this.collider = world.createCollider(R.ColliderDesc.capsule(0.55, 0.32).setCollisionGroups(PERSON_GROUPS), this.body);
    this.cc = world.createCharacterController(0.03);
    this.cc.enableAutostep(0.45, 0.2, false);
    this.cc.enableSnapToGround(0.4);
    this.cc.setMaxSlopeClimbAngle(50 * Math.PI / 180);
    this.cc.setApplyImpulsesToDynamicBodies(true);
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
    this.vy += GRAV * dt;
    const desired = { x: v.x * dt, y: this.vy * dt, z: v.z * dt };
    this.cc.computeColliderMovement(this.collider, desired, undefined, PERSON_GROUPS);
    const mv = this.cc.computedMovement();
    const wasGrounded = this.grounded;
    this.grounded = this.cc.computedGrounded();
    if (this.grounded && this.vy < 0) this.vy = -1;
    if (!wasGrounded && this.grounded) h.landT = 0.25;
    // bumped into a wall: lose that part of the velocity
    if (dt > 0) { const ax = mv.x / dt, az = mv.z / dt; if (Math.abs(ax) < Math.abs(v.x) * 0.5) v.x = ax; if (Math.abs(az) < Math.abs(v.z) * 0.5) v.z = az; }
    this.body.setNextKinematicTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z });
    if (t.y < -3 && !this.dead) this.game.killPlayer('drowned');
    // pose for the character renderer
    h.x = t.x + mv.x; h.y = t.y + mv.y - 0.87; h.z = t.z + mv.z;
    h.yaw = this.yaw;
    const sp = Math.hypot(mv.x, mv.z) / Math.max(dt, 1e-4);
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
