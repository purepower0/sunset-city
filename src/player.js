import * as THREE from 'three';
import { clamp, damp, angleDiff } from './util.js';
import { Arsenal } from './weapons.js';
import { PERSON_GROUPS } from './physics.js';

const WALK = 2.2, RUN = 6.2, SPRINT = 8.5, AIMWALK = 3.0, JUMP = 6.5, GRAV = -18;

export class Player {
  constructor(game, x, z) {
    this.game = game;
    this.kind = 'player';
    const { R, world } = game.physics;
    this.h = this.human = game.humans.create({ shirt: 0x2b3a4a, pants: 0x2a2d33, skin: 0xd9a47e, hair: 0x1b1410, scale: 1 });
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
    let mx = 0, mz = 0, target = 0;
    if (this.dead) {
      h.down = Math.min(1, h.down + dt * 3); h.move = 0; h.aim = 0;
      this.kick.multiplyScalar(Math.exp(-3 * dt)); mx = this.kick.x * dt; mz = this.kick.z * dt;
    } else if (this.ragdoll > 0) {
      // knocked down: slide with the hit, then get back up
      this.ragdoll -= dt;
      this.kick.multiplyScalar(Math.exp(-3 * dt));
      mx = this.kick.x * dt; mz = this.kick.z * dt;
      h.down = Math.min(1, h.down + dt * 6); h.aim = 0;
      if (this.ragdoll <= 0) this.getUpT = 0.6;
    } else {
      if (this.getUpT > 0) { this.getUpT -= dt; h.down = Math.max(0, this.getUpT / 0.6); }
      const f = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
      const s = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0);
      const len = Math.hypot(f, s);
      this.aiming = input.rightDown && !this.arsenal.weapon.melee;
      const firing = input.mouseDown;
      let moveDir = this.yaw;
      if (len > 0 && !(this.getUpT > 0)) {
        moveDir = Math.atan2(-s, f) + camYaw; // +X is to the left when facing +Z
        target = this.aiming ? AIMWALK : input.down('ShiftLeft') ? SPRINT : (input.down('AltLeft') || input.down('KeyC')) ? WALK : RUN;
      }
      // aiming or shooting: face where the camera looks and strafe; otherwise face the movement
      if (this.aiming || firing) this.yaw += angleDiff(this.yaw, camYaw) * Math.min(1, dt * 20);
      else if (len > 0) this.yaw += angleDiff(this.yaw, moveDir) * Math.min(1, dt * 12);
      this.speed = damp(this.speed, target, 10, dt);
      mx = Math.sin(moveDir) * this.speed * dt;
      mz = Math.cos(moveDir) * this.speed * dt;
      if (this.grounded && input.pressed('Space')) { this.vy = JUMP; this.grounded = false; }
      h.aim = (this.aiming || (firing && !this.arsenal.weapon.melee)) ? 1 : 0;
      h.punch = Math.max(0, (h.punch || 0) - dt * 4);
    }
    this.vy += GRAV * dt;
    const desired = { x: mx, y: this.vy * dt, z: mz };
    this.cc.computeColliderMovement(this.collider, desired, undefined, PERSON_GROUPS);
    const mv = this.cc.computedMovement();
    this.grounded = this.cc.computedGrounded();
    if (this.grounded && this.vy < 0) this.vy = -1;
    this.body.setNextKinematicTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z });
    if (t.y < -3 && !this.dead) this.game.killPlayer('drowned');
    // pose
    h.x = t.x + mv.x; h.y = t.y + mv.y - 0.87; h.z = t.z + mv.z;
    h.yaw = this.yaw;
    const sp = Math.hypot(mx, mz) / Math.max(dt, 1e-4);
    h.move = this.dead ? 0 : clamp(sp / 3, 0, 1);
    h.run = clamp((sp - WALK) / (SPRINT - WALK), 0, 1);
    h.phase += dt * (sp * 1.55 + 0.001);
    if (!this.grounded && this.ragdoll <= 0 && !this.dead) h.move = Math.max(h.move, 0.3);
  }

  // muzzle position in world space (approximate right hand at shoulder height)
  muzzle(dir) {
    const p = this.position;
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    return p.add(new THREE.Vector3(0, 0.55, 0)).addScaledVector(right, 0.25).addScaledVector(dir, 0.7);
  }

  knockDown(vx, vz) {
    if (this.ragdoll > 0 || this.vehicle || this.dead) return;
    this.ragdoll = 1.8; this.kick.set(vx, 0, vz); this.vy = 4;
  }

  teleport(x, y, z) { this.body.setTranslation({ x, y, z }, true); this.body.setNextKinematicTranslation({ x, y, z }); this.vy = 0; }
}
