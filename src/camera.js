import * as THREE from 'three';
import { clamp, damp, angleDiff } from './util.js';
import { SHOT_FILTER } from './physics.js';
import { store } from './util.js';

// Third-person camera rig.
// - Rotation comes straight from the mouse (no smoothing = no "floaty" feel).
// - Only the pivot point is smoothed, with a fast critically-damped spring.
// - A sphere cast keeps the camera out of walls: it snaps in instantly and eases back out.
const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3();

export class CameraRig {
  constructor(game) {
    this.game = game;
    this.cam = game.camera;
    this.cam.rotation.order = 'YXZ';
    this.yaw = 0; this.pitch = 0.18;          // pitch > 0 looks down
    this.pivot = new THREE.Vector3();
    this.pivotVel = new THREE.Vector3();
    this.dist = 4; this.offset = 0.3; this.fov = 62;
    this.lastMouse = -10; this.aim = 0; this.carYawVel = 0;
    this.sens = store.get('sens', 1); this.invertY = store.get('invertY', false); this.baseFov = store.get('fov', 64);
    this.shake = 0;
  }

  forward(out = _f) { return out.set(Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch)); }
  right(out = _r) { return out.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw)); }

  look(mx, my, time, aiming) {
    if (mx || my) this.lastMouse = time;
    const s = 0.0022 * this.sens * (aiming ? 0.55 : 1);
    this.yaw -= mx * s;
    this.pitch = clamp(this.pitch + my * s * (this.invertY ? -1 : 1), -1.0, 1.25);
  }

  snapTo(pos) { this.pivot.copy(pos); this.pivotVel.set(0, 0, 0); }

  springPivot(target, stiffness, dt) {
    // critically damped spring: fast, never overshoots, no lag "swing"
    const w = stiffness, k = w * w, c = 2 * w;
    _v.subVectors(target, this.pivot).multiplyScalar(k).addScaledVector(this.pivotVel, -c);
    this.pivotVel.addScaledVector(_v, dt);
    this.pivot.addScaledVector(this.pivotVel, dt);
    if (this.pivot.distanceToSquared(target) > 100) this.snapTo(target); // teleports
  }

  update(dt, time) {
    const g = this.game, pl = g.player, cam = this.cam;
    dt = Math.min(dt, 0.05);
    let wantDist, wantOffset, wantFov, pivotTarget, stiffness, ignoreBody;
    if (pl.vehicle) {
      const car = pl.vehicle, p = car.position;
      const v = car.body.linvel(), sp = Math.hypot(v.x, v.z);
      // follow the car's heading (blended toward its velocity when sliding) unless the player is looking around
      const f = car.forward(new THREE.Vector3());
      let heading = Math.atan2(f.x, f.z);
      if (sp > 6 && car.speed > 0) heading += angleDiff(heading, Math.atan2(v.x, v.z)) * 0.35;
      if (time - this.lastMouse > 1.4) {
        const d = angleDiff(this.yaw, heading);
        this.yaw += d * Math.min(1, dt * (2.2 + Math.min(sp, 30) * 0.08));
        this.pitch = damp(this.pitch, 0.2, 2.5, dt);
      }
      pivotTarget = _v.set(p.x, p.y + 1.35, p.z).clone();
      stiffness = 30;
      wantDist = 6.2 + clamp(sp / 40, 0, 1) * 1.6;
      wantOffset = 0;
      wantFov = this.baseFov + 2 + clamp(sp / 45, 0, 1) * 12;
      ignoreBody = car.body;
    } else {
      const h = pl.h;
      const base = pl.dead || pl.ragdoll > 0 ? new THREE.Vector3(h.x, h.y + 0.6, h.z) : pl.position.add(new THREE.Vector3(0, 0.62, 0));
      pivotTarget = base;
      stiffness = 22;
      this.aim = damp(this.aim, pl.aiming ? 1 : 0, 14, dt);
      // a little closer when looking up so the sky doesn't fill the screen
      const up = clamp(-this.pitch, 0, 1);
      wantDist = (3.4 - up * 1.2) * (1 - this.aim) + 1.6 * this.aim;
      wantOffset = 0.32 * (1 - this.aim) + 0.62 * this.aim;
      wantFov = this.baseFov - 12 * this.aim;
    }
    this.springPivot(pivotTarget, stiffness, dt);
    this.offset = damp(this.offset, wantOffset, 10, dt);
    this.fov = damp(this.fov, wantFov, 6, dt);

    // collision: cast a small sphere from the pivot (shifted to the shoulder) toward the camera
    const fwd = this.forward(), right = this.right();
    const origin = this.pivot.clone().addScaledVector(right, this.offset);
    const back = fwd.clone().negate();
    const { R, world } = g.physics;
    const hit = world.castShape(origin, { x: 0, y: 0, z: 0, w: 1 }, back, new R.Ball(0.22), 0, wantDist, true, undefined, SHOT_FILTER, undefined, ignoreBody);
    const free = hit ? Math.max(0.5, hit.time_of_impact ?? hit.toi ?? wantDist) : wantDist;
    const target = Math.min(wantDist, free);
    this.dist = target < this.dist ? target : damp(this.dist, target, 4, dt); // in fast, out slow

    cam.position.copy(origin).addScaledVector(back, this.dist);
    cam.rotation.set(-this.pitch, this.yaw + Math.PI, 0);
    if (this.shake > 0.001) {
      cam.rotation.x += (Math.random() - 0.5) * this.shake * 0.03;
      cam.rotation.y += (Math.random() - 0.5) * this.shake * 0.03;
      this.shake *= Math.exp(-6 * dt);
    }
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
  }
}
