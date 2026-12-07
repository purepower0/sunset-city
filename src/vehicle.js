import * as THREE from 'three';
import { assets } from './assets.js';
import { clamp, lerp } from './util.js';
import { Sound } from './audio.js';
import { explode } from './combat.js';
import { CAR_GROUPS, WHEEL_FILTER } from './physics.js';
import { carGeo, carMaterial } from './carmesh.js';

// Vehicle types (models made in Blender to match): size, wheels, mass and power
export const TYPES = {
  sedan:  { L: 4.75, W: 1.84, wb: 2.78, R: 0.34, tw: 0.24, zb: 0.30, zt: 0.90, roof: 1.44, mass: 1350, power: 5800, top: 52, weight: 35 },
  hatch:  { L: 4.15, W: 1.78, wb: 2.55, R: 0.33, tw: 0.22, zb: 0.30, zt: 0.90, roof: 1.48, mass: 1100, power: 5000, top: 47, weight: 22 },
  suv:    { L: 4.85, W: 1.96, wb: 2.85, R: 0.39, tw: 0.28, zb: 0.42, zt: 1.10, roof: 1.84, mass: 1950, power: 8200, top: 46, weight: 20 },
  pickup: { L: 5.40, W: 1.98, wb: 3.30, R: 0.40, tw: 0.28, zb: 0.45, zt: 1.10, roof: 1.86, mass: 2050, power: 8400, top: 45, weight: 13 },
  coupe:  { L: 4.50, W: 1.88, wb: 2.62, R: 0.34, tw: 0.26, zb: 0.24, zt: 0.78, roof: 1.22, mass: 1250, power: 7600, top: 62, weight: 10 },
  hearse: { L: 6.00, W: 1.98, wb: 3.74, R: 0.36, tw: 0.25, zb: 0.30, zt: 0.95, roof: 1.62, mass: 2300, power: 11500, top: 50, weight: 0 },
};
export function randomType() {
  let r = Math.random() * Object.values(TYPES).reduce((a, t) => a + t.weight, 0);
  for (const [k, t] of Object.entries(TYPES)) { r -= t.weight; if (r <= 0) return k; }
  return 'sedan';
}
const REST = 0.3;
const PAINTS = [0xb8bcc2, 0x1d1f22, 0xe8e8e6, 0x7a1414, 0x183a6b, 0x2e4a2e, 0x8a6a3a, 0x4b4f55, 0x9c9fa3, 0x5a1d2e, 0xc4b59a, 0x234a5a];

const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _f = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0);

export class Vehicle {
  constructor(game, x, y, z, yaw, color, opts = {}) {
    this.game = game;
    const { R, world } = game.physics;
    this.driver = null;       // 'player' | 'ai' | null
    this.health = 1000;
    this.throttle = 0; this.steerInput = 0; this.brake = 0; this.handbrake = 0;
    this.steer = 0;
    this.police = !!opts.police; this.siren = false; this.fireT = 0; this.dead = false; this.prevV = null; this.smokeT = 0;
    this.type = opts.type || (this.police ? 'sedan' : randomType());
    const T = this.spec = TYPES[this.type];
    const track = T.W / 2 - T.tw / 2 - 0.05;
    this.wheelPos = [[T.wb / 2, -track], [T.wb / 2, track], [-T.wb / 2, -track], [-T.wb / 2, track]];
    this.connY = T.R + 0.26; this.radius = T.R;
    if (this.police) color = 0x0f1318;

    // ---- visuals
    this.obj = new THREE.Group();
    const geo = carGeo(this.type);
    this.mat = carMaterial(color ?? PAINTS[Math.floor(Math.random() * PAINTS.length)], this.police);
    this.mesh = new THREE.Mesh(geo.body, this.mat);
    this.mesh.castShadow = game.quality.liveShadows; this.mesh.receiveShadow = true;
    this.geo = geo;
    this.obj.add(this.mesh);
    this.wheelState = this.wheelPos.map(() => ({ y: T.R, spin: 0 }));
    if (this.police) this.addPoliceKit();
    game.scene.add(this.obj);

    // ---- physics: chassis + ray-cast wheels
    const rb = R.RigidBodyDesc.dynamic().setTranslation(x, y, z)
      .setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw))
      .setLinearDamping(0.05).setAngularDamping(0.8);
    this.body = world.createRigidBody(rb);
    const hy = (T.zt - T.zb) / 2;
    world.createCollider(R.ColliderDesc.cuboid(T.L / 2 - 0.08, hy, T.W / 2 - 0.04).setTranslation(0, T.zb + hy, 0)
      .setMassProperties(T.mass, { x: 0.05, y: T.zb + 0.15, z: 0 }, { x: T.mass * 0.7, y: T.mass * 2, z: T.mass * 1.85 }, { w: 1, x: 0, y: 0, z: 0 })
      .setFriction(0.4).setRestitution(0.1).setCollisionGroups(CAR_GROUPS), this.body);
    world.createCollider(R.ColliderDesc.cuboid(T.L * 0.25, (T.roof - T.zt) / 2, T.W * 0.42).setTranslation(-0.3, (T.roof + T.zt) / 2, 0).setDensity(0).setFriction(0.4).setCollisionGroups(CAR_GROUPS), this.body);
    this.body.userData = { vehicle: this };
    const vc = this.vc = world.createVehicleController(this.body);
    vc.indexUpAxis = 1;
    vc.setIndexForwardAxis = 0;
    this.wheelPos.forEach(([wx, wz]) => {
      vc.addWheel({ x: wx, y: this.connY, z: wz }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, REST, T.R);
    });
    for (let i = 0; i < 4; i++) {
      vc.setWheelSuspensionStiffness(i, 280);
      vc.setWheelSuspensionCompression(i, 8);
      vc.setWheelSuspensionRelaxation(i, 11);
      vc.setWheelMaxSuspensionTravel(i, 0.25);
      vc.setWheelMaxSuspensionForce(i, 60000);
      vc.setWheelFrictionSlip(i, i < 2 ? 3.0 : 2.7);
      vc.setWheelSideFrictionStiffness(i, 1.0);
    }
    this.thr = 0;
  }

  get position() { const t = this.body.translation(); return new THREE.Vector3(t.x, t.y, t.z); } // fresh vector: callers compare cars
  get pos() { return this.pB || this.position; } // same place, no copying: read it, don't change it
  get speed() { return this.vc.currentVehicleSpeed(); } // m/s along forward axis
  forward(out = _f) { const r = this.body.rotation(); return out.set(1, 0, 0).applyQuaternion(_q.set(r.x, r.y, r.z, r.w)); }
  yaw() { const f = this.forward(); return Math.atan2(-f.z, f.x); }

  // inputs: throttle -1..1, steer -1..1 (positive = left), handbrake 0/1
  control(dt) {
    const vc = this.vc, body = this.body;
    const v = this.speed, av = Math.abs(v);
    this.mat.userData.u.uBrake.value = this.driver && (this.throttle < 0 && v > 1 || this.handbrake) ? 1 : 0;
    // steering: less lock at speed, rate-limited so taps don't jerk the car, quicker to re-centre
    const maxSteer = lerp(0.6, 0.12, clamp(av / 40, 0, 1));
    const want = this.steerInput * maxSteer;
    const rate = (Math.abs(want) < Math.abs(this.steer) ? 3.5 : 2.2) * dt;
    this.steer += clamp(want - this.steer, -rate, rate);
    vc.setWheelSteering(0, this.steer); vc.setWheelSteering(1, this.steer);
    // throttle ramps in instead of slamming to 100%
    this.thr = this.thr ?? 0;
    this.thr += clamp(this.throttle - this.thr, -6 * dt, 4 * dt);
    let engine = 0, brake = 0;
    const t = this.thr;
    const top = this.spec.top;
    // a simple torque curve: strong pull low down, tapering toward top speed
    const curve = clamp(1 - Math.pow(Math.max(0, v) / top, 1.6), 0, 1);
    const pw = this.spec.power, mk = this.spec.mass / 1350;
    if (t > 0.05) { if (v < -1) brake = 55 * t * mk; else engine = pw * t * curve; }
    else if (t < -0.05) { if (v > 1) brake = 65 * -t * mk; else engine = pw * 0.5 * t * clamp(1 + v / 14, 0, 1); }
    else brake = 1.8; // engine braking / rolling resistance
    if (this.dead) { engine = 0; brake = 4; }
    for (let i = 0; i < 4; i++) vc.setWheelBrake(i, brake);
    vc.setWheelEngineForce(2, engine); vc.setWheelEngineForce(3, engine);
    // handbrake locks the rear and lets it slide
    const hb = this.handbrake;
    vc.setWheelBrake(2, brake + hb * 30); vc.setWheelBrake(3, brake + hb * 30);
    const rearGrip = hb ? 0.3 : 1.0;
    vc.setWheelSideFrictionStiffness(2, rearGrip); vc.setWheelSideFrictionStiffness(3, rearGrip);

    let ground = 0;
    for (let i = 0; i < 4; i++) if (vc.wheelIsInContact(i)) ground++;
    this.grounded = ground;
    // forces are persistent in Rapier: clear last step's before adding new ones
    const wake = !!this.driver;
    body.resetForces(wake); body.resetTorques(wake);
    const r = body.rotation(); _q.set(r.x, r.y, r.z, r.w);
    const up = _u.set(0, 1, 0).applyQuaternion(_q);
    const av3 = body.angvel();
    if (ground >= 2) {
      // downforce for grip at speed
      body.addForce({ x: 0, y: -Math.min(av * av * 1.6, 9000), z: 0 }, wake);
      // anti-roll / anti-pitch: resist tipping like real anti-roll bars (yaw untouched)
      const tilt = _w.crossVectors(up, _y);
      body.addTorque({ x: tilt.x * 9000 - av3.x * 1800, y: 0, z: tilt.z * 9000 - av3.z * 1800 }, wake);
    } else {
      // airborne: gently level out so jumps land on the wheels more often
      const tilt = _w.crossVectors(up, _y);
      body.addTorque({ x: tilt.x * 2500 - av3.x * 600, y: 0, z: tilt.z * 2500 - av3.z * 600 }, true);
    }
  }

  prePhysics(dt) {
    if (!this.driver && this.body.isSleeping()) return; // parked cars cost nothing until touched
    this.control(dt); this.vc.updateVehicle(dt, undefined, WHEEL_FILTER); }

  // remember the pose before and after each physics tick so drawing can glide between them
  snapshot() {
    const t = this.body.translation(), r = this.body.rotation();
    if (!this.pB) { this.pA = new THREE.Vector3(t.x, t.y, t.z); this.pB = this.pA.clone(); this.qA = new THREE.Quaternion(r.x, r.y, r.z, r.w); this.qB = this.qA.clone(); return; }
    this.pA.copy(this.pB); this.qA.copy(this.qB); this.pB.set(t.x, t.y, t.z); this.qB.set(r.x, r.y, r.z, r.w);
  }
  sync(alpha, wheels, blobs, cam) {
    if (!this.pB) this.snapshot();
    const o = this.obj;
    if (this.pA.distanceToSquared(this.pB) > 25) this.pA.copy(this.pB);
    o.position.lerpVectors(this.pA, this.pB, alpha); o.quaternion.slerpQuaternions(this.qA, this.qB, alpha);
    const d = cam ? Math.hypot(o.position.x - cam.x, o.position.z - cam.z) : 0;
    const g = d > 38 ? this.geo.lod : this.geo.body; if (this.mesh.geometry !== g) this.mesh.geometry = g;
    o.updateMatrix();
    const vc = this.vc, T = this.spec;
    if (d < 110) for (let i = 0; i < 4; i++) {
      const len = vc.wheelSuspensionLength(i) ?? REST;
      wheels.add(o.matrix, this.wheelPos[i][0], this.connY - len, this.wheelPos[i][1], i < 2 ? this.steer : 0, vc.wheelRotation(i) ?? 0, T.R, T.tw);
    }
    if (blobs && d < 90 && this.grounded > 1) blobs.add(o.position.x, o.position.y + 0.05, o.position.z, this.yaw(), T.L * 1.22, T.W * 1.5);
  }

  isUpsideDown() { const r = this.body.rotation(); return new THREE.Vector3(0, 1, 0).applyQuaternion(_q.set(r.x, r.y, r.z, r.w)).y < 0.2; }

  addPoliceKit() {
    // light bar, push bar and white doors on a dark sedan
    const bar = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 1.25), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4 }));
    this.lbRed = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1010, emissiveIntensity: 0 });
    this.lbBlue = new THREE.MeshStandardMaterial({ color: 0x000a40, emissive: 0x1040ff, emissiveIntensity: 0 });
    const red = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.5), this.lbRed); red.position.set(0, 0.08, -0.32);
    const blue = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.5), this.lbBlue); blue.position.set(0, 0.08, 0.32);
    bar.add(base, red, blue); bar.position.set(-0.35, 1.47, 0);
    const push = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.35, 1.3), new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.5, metalness: 0.4 }));
    push.position.set(2.42, 0.5, 0);
    this.obj.add(bar, push);
  }

  // damage from bullets, explosions and crashes
  damage(amount, attacker) {
    if (this.dead) return;
    if (attacker && attacker.kind === 'player') { this.lastAttacker = attacker; this.game.missions?.carDamage(this, Math.min(amount, Math.max(0, this.health))); }
    this.health -= amount;
    if (this.health <= 0 && !this.fireT) { this.fireT = 4 + Math.random() * 2; }
  }

  // called once per physics step: crash damage from sudden velocity changes
  postPhysics() {
    if (!this.driver && this.body.isSleeping()) return;
    const v = this.body.linvel();
    if (this.prevV) {
      const dv = Math.hypot(v.x - this.prevV.x, v.y - this.prevV.y, v.z - this.prevV.z);
      if (dv > 2) this.onBump?.(Math.hypot(v.x - this.prevV.x, v.z - this.prevV.z));
      if (dv > 6) {
        this.damage(Math.min(300, (dv - 6) * 30));
        Sound.play('crash', this.position);
        if (this.driver === 'player') this.game.fx.shake = Math.max(this.game.fx.shake, Math.min(0.6, dv / 25));
        if (this.game.onCrash) this.game.onCrash(this, dv);
      }
    }
    this.prevV = { x: v.x, y: v.y, z: v.z };
  }

  updateEffects(dt, t) {
    if (this.police && this.lbRed) {
      const on = this.siren && !this.dead, ph = Math.floor(t * 6) % 2;
      this.lbRed.emissiveIntensity = on && ph ? 6 : 0; this.lbBlue.emissiveIntensity = on && !ph ? 6 : 0;
    }
    if (this.dead) return;
    if (this.wreck) this.fireT = 0; // scenery: smokes but never explodes
    const fx = this.game.fx;
    this.smokeT -= dt;
    if (this.health >= 450 && !(this.fireT > 0)) return;
    const hood = new THREE.Vector3(1.7, 1.0, 0).applyQuaternion(this.obj.quaternion).add(this.obj.position);
    if (this.health < 450 && this.smokeT <= 0) { fx.carSmoke(hood, this.health < 200); this.smokeT = this.health < 200 ? 0.05 : 0.12; }
    if (this.fireT > 0) {
      fx.fire(hood); fx.fire(hood);
      this.fireT -= dt;
      if (this.fireT <= 0) this.blowUp();
    }
  }

  blowUp() {
    this.dead = true; this.fireT = 0; this.health = 0;
    this.mat.userData.u.uChar.value = 1;
    this.siren = false;
    explode(this.game, this.position.clone(), 6, this.lastAttacker);
    this.body.applyImpulse({ x: 0, y: 9000, z: 0 }, true);
    this.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * 6000, y: 0, z: (Math.random() - 0.5) * 6000 }, true);
    if (this.game.onVehicleDestroyed) this.game.onVehicleDestroyed(this);
  }

  destroy() {
    if (this.sirenSound) { this.sirenSound.stop(); this.sirenSound = null; }
    const { world } = this.game.physics;
    world.removeVehicleController(this.vc);
    world.removeRigidBody(this.body);
    this.game.scene.remove(this.obj); this.mat.dispose();
  }
}
