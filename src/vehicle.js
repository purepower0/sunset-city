import * as THREE from 'three';
import { assets } from './assets.js';
import { clamp, lerp } from './util.js';

const WHEELS = [ // x (forward), z (side) in model space; front wheels first
  [1.38, -0.80], [1.38, 0.80], [-1.38, -0.80], [-1.38, 0.80],
];
const CONN_Y = 0.6, REST = 0.3, RADIUS = 0.34;
const PAINTS = [0xb8bcc2, 0x1d1f22, 0xe8e8e6, 0x7a1414, 0x183a6b, 0x2e4a2e, 0x8a6a3a, 0x4b4f55, 0x9c9fa3, 0x5a1d2e, 0xc4b59a, 0x234a5a];

const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _f = new THREE.Vector3();

export class Vehicle {
  constructor(game, x, y, z, yaw, color) {
    this.game = game;
    const { R, world } = game.physics;
    this.driver = null;       // 'player' | 'ai' | null
    this.health = 1000;
    this.throttle = 0; this.steerInput = 0; this.brake = 0; this.handbrake = 0;
    this.steer = 0;

    // ---- visuals
    this.obj = new THREE.Group();
    const src = assets.models.sedan;
    const bodySrc = src.getObjectByName('car_body');
    const body = bodySrc.clone(true);
    const mats = [];
    body.traverse((o) => {
      if (!o.isMesh) return;
      // paint is per-car; everything else can stay shared
      if (o.material.name === 'car_paint') { o.material = o.material.clone(); this.paint = o.material; }
      mats.push(o.material);
      o.castShadow = true; o.receiveShadow = true;
    });
    if (this.paint) { this.paint.color.setHex(color ?? PAINTS[Math.floor(Math.random() * PAINTS.length)]); this.paint.envMapIntensity = 1.2; this.paint.roughness = 0.25; this.paint.metalness = 0.55; }
    this.lightsMats = mats.filter((m) => m.name === 'car_headlight' || m.name === 'car_taillight');
    this.obj.add(body);
    const wheelSrc = src.getObjectByName('wheel');
    this.wheels = WHEELS.map(([wx, wz], i) => {
      const pivot = new THREE.Group();
      const w = wheelSrc.clone(true);
      if (wz < 0) w.rotation.y = Math.PI; // rim faces outward on both sides
      w.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      pivot.add(w);
      pivot.position.set(wx, RADIUS, wz);
      this.obj.add(pivot);
      return { pivot, mesh: w, spin: 0 };
    });
    game.scene.add(this.obj);

    // ---- physics: chassis + ray-cast wheels
    const rb = R.RigidBodyDesc.dynamic().setTranslation(x, y, z)
      .setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw))
      .setLinearDamping(0.05).setAngularDamping(0.8).setCcdEnabled(true);
    this.body = world.createRigidBody(rb);
    world.createCollider(R.ColliderDesc.cuboid(2.28, 0.3, 0.9).setTranslation(0, 0.72, 0)
      .setMassProperties(1300, { x: 0.05, y: 0.45, z: 0 }, { x: 900, y: 2600, z: 2400 }, { w: 1, x: 0, y: 0, z: 0 })
      .setFriction(0.4).setRestitution(0.1), this.body);
    world.createCollider(R.ColliderDesc.cuboid(1.2, 0.25, 0.75).setTranslation(-0.35, 1.2, 0).setDensity(0).setFriction(0.4), this.body);
    this.body.userData = { vehicle: this };
    const vc = this.vc = world.createVehicleController(this.body);
    vc.indexUpAxis = 1;
    vc.setIndexForwardAxis = 0;
    WHEELS.forEach(([wx, wz]) => {
      vc.addWheel({ x: wx, y: CONN_Y, z: wz }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, REST, RADIUS);
    });
    for (let i = 0; i < 4; i++) {
      vc.setWheelSuspensionStiffness(i, 280);
      vc.setWheelSuspensionCompression(i, 8);
      vc.setWheelSuspensionRelaxation(i, 11);
      vc.setWheelMaxSuspensionTravel(i, 0.25);
      vc.setWheelMaxSuspensionForce(i, 60000);
      vc.setWheelFrictionSlip(i, i < 2 ? 2.4 : 2.2);
      vc.setWheelSideFrictionStiffness(i, 1.0);
    }
  }

  get position() { const t = this.body.translation(); return _v.set(t.x, t.y, t.z); }
  get speed() { return this.vc.currentVehicleSpeed(); } // m/s along forward axis
  forward(out = _f) { const r = this.body.rotation(); return out.set(1, 0, 0).applyQuaternion(_q.set(r.x, r.y, r.z, r.w)); }
  yaw() { const f = this.forward(); return Math.atan2(-f.z, f.x); }

  // inputs: throttle -1..1, steer -1..1 (positive = left), handbrake 0/1
  control(dt) {
    const vc = this.vc;
    const v = this.speed, av = Math.abs(v);
    const maxSteer = lerp(0.62, 0.16, clamp(av / 45, 0, 1));
    this.steer = lerp(this.steer, this.steerInput * maxSteer, 1 - Math.exp(-10 * dt));
    vc.setWheelSteering(0, this.steer); vc.setWheelSteering(1, this.steer);
    let engine = 0, brake = 0;
    const t = this.throttle;
    const top = 52; // ~185 km/h
    if (t > 0) { if (v < -1) brake = 60 * t; else engine = 5200 * t * clamp(1 - v / top, 0, 1); }
    else if (t < 0) { if (v > 1) brake = 70 * -t; else engine = 2600 * t * clamp(1 + v / 15, 0, 1); }
    else brake = 2.5; // engine braking / rolling resistance
    if (this.dead) { engine = 0; brake = 4; }
    for (let i = 0; i < 4; i++) vc.setWheelBrake(i, brake);
    vc.setWheelEngineForce(2, engine); vc.setWheelEngineForce(3, engine);
    // handbrake locks the rear and lets it slide
    const hb = this.handbrake;
    vc.setWheelBrake(2, brake + hb * 40); vc.setWheelBrake(3, brake + hb * 40);
    vc.setWheelSideFrictionStiffness(2, hb ? 0.35 : 1.0); vc.setWheelSideFrictionStiffness(3, hb ? 0.35 : 1.0);

    // arcade helpers: downforce for grip at speed, gentle self-righting in the air
    let ground = 0;
    for (let i = 0; i < 4; i++) if (vc.wheelIsInContact(i)) ground++;
    if (ground >= 2) this.body.addForce({ x: 0, y: -av * av * 2.2, z: 0 }, true);
    this.grounded = ground;
  }

  prePhysics(dt) { this.control(dt); this.vc.updateVehicle(dt); }

  sync() {
    const t = this.body.translation(), r = this.body.rotation();
    this.obj.position.set(t.x, t.y, t.z);
    this.obj.quaternion.set(r.x, r.y, r.z, r.w);
    const vc = this.vc;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const len = vc.wheelSuspensionLength(i) ?? REST;
      w.pivot.position.y = CONN_Y - len;
      w.pivot.rotation.y = i < 2 ? this.steer : 0;
      const rot = vc.wheelRotation(i) ?? 0;
      w.mesh.rotation.z = WHEELS[i][1] < 0 ? rot : -rot; // left wheels are mirrored
    }
  }

  isUpsideDown() { const r = this.body.rotation(); return new THREE.Vector3(0, 1, 0).applyQuaternion(_q.set(r.x, r.y, r.z, r.w)).y < 0.2; }

  destroy() {
    const { world } = this.game.physics;
    world.removeVehicleController(this.vc);
    world.removeRigidBody(this.body);
    this.game.scene.remove(this.obj);
  }
}
