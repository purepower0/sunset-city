import * as THREE from 'three';
import { Vehicle } from './vehicle.js';
import { WEAPONS, fireWeapon } from './weapons.js';
import { explode } from './combat.js';
import { Sound } from './audio.js';
import { N, P, RW, LANES } from './city.js';
import { PERSON_GROUPS } from './physics.js';
import { clamp, angleDiff } from './util.js';

// heat needed for each star; crimes add heat, stars never drop while cops can see you
const STAR_HEAT = [0, 1, 4, 10, 20, 34];
const CARS_PER_STAR = [0, 1, 2, 3, 4, 5];
const CRIMES = { gunfire: 1, assault: 1, carjack: 1, runover: 2, murder: 3, copAssault: 3, copKill: 7, explosion: 3, copCarTheft: 3 };

export class Police {
  constructor(game) {
    this.game = game;
    this.heat = 0; this.stars = 0; this.lostT = 0; this.seen = false; this.seeT = 0;
    this.lastKnown = new THREE.Vector3();
    this.cops = []; this.cars = []; this.heli = null;
    this.spawnT = 0; this.roadblockT = 20; this.clearT = 0;
    const { R, world } = game.physics;
    this.cc = world.createCharacterController(0.03);
    this.cc.enableAutostep(0.45, 0.2, false); this.cc.enableSnapToGround(0.4);
  }

  // ---------------------------------------------------------------- crimes & wanted level
  crime(type, pos, witnessed = true) {
    if (this.game.player.dead) return;
    if (!witnessed && !this.someoneSees(pos || this.game.player.position)) return;
    const before = this.stars;
    // shooting into the air only earns one star; hurting people is what escalates
    if (type === 'gunfire') this.heat = Math.max(this.heat, 1) + 0.1;
    else this.heat = Math.min(60, this.heat + (CRIMES[type] || 1));
    // attacking police always means at least 2 stars, killing one at least 3
    if (type === 'copAssault') this.heat = Math.max(this.heat, STAR_HEAT[2]);
    if (type === 'copKill') this.heat = Math.max(this.heat, STAR_HEAT[3]);
    this.updateStars();
    if (this.stars > before) { Sound.play('star'); this.game.hud.flashStars(); }
    if (before === 0 && this.stars > 0) {
      // cruisers and cops that were heading off rejoin the chase
      for (const car of this.cars) if (!car.dead && car.copAI.leave && !car.copAI.stolen) { car.copAI.leave = false; if (car.driver === null && !car.copAI.parked && !car.copAI.deployed) car.driver = 'cop'; car.siren = true; }
      for (const c of this.cops) c.leave = false;
    }
    this.lastKnown.copy(pos || this.game.player.position);
    this.lostT = 0;
  }
  updateStars() { let s = 0; for (let i = 1; i <= 5; i++) if (this.heat >= STAR_HEAT[i]) s = i; this.stars = s; }
  someoneSees(pos) {
    // a cop in view, or a bystander close enough to call it in
    for (const c of this.cops) if (!c.dead && dist2(c.h, pos) < 70 * 70) return true;
    for (const car of this.cars) if (!car.dead && car.position.distanceTo(pos) < 70) return true;
    for (const p of this.game.peds.list) if (!p.dead && dist2(p.h, pos) < 30 * 30) return true;
    return false;
  }
  clear() {
    this.heat = 0; this.stars = 0; this.lostT = 0;
    for (const car of this.cars) { car.siren = false; if (car.copAI) car.copAI.leave = true; }
    for (const c of this.cops) c.leave = true;
    this.clearT = 0;
  }
  onExplosion(pos, attacker) { if (attacker && attacker.kind === 'player') this.crime('explosion', pos, false); }

  // ---------------------------------------------------------------- spawning
  spawnCar(near) {
    for (let tries = 0; tries < 25; tries++) {
      const node = [clamp(Math.round(near.x / P) + Math.floor(Math.random() * 5) - 2, 0, N), clamp(Math.round(near.z / P) + Math.floor(Math.random() * 5) - 2, 0, N)];
      const x = node[0] * P + (Math.random() < 0.5 ? -1 : 1) * 30, z = node[1] * P;
      const alongX = Math.random() < 0.5;
      const px = alongX ? x : node[0] * P + LANES[0], pz = alongX ? z + LANES[0] : node[1] * P + (x - node[0] * P);
      const d = Math.hypot(px - near.x, pz - near.z);
      if (d < 90 || d > 190 || px < 0 || pz < 0 || px > N * P || pz > N * P) continue;
      const yaw = Math.atan2(-(near.z - pz), near.x - px);
      const car = new Vehicle(this.game, px, 0.9, pz, yaw, null, { police: true });
      this.setupCopCar(car, 2);
      return car;
    }
    return null;
  }
  setupCopCar(car, crew) {
    car.driver = 'cop'; car.siren = true;
    car.copAI = { crew, stuckT: 0, reverseT: 0, node: null, deployed: false, leave: false };
    this.cars.push(car);
    this.game.traffic.add(car);
    if (!car.sirenSound) {
      car.sirenSound = Sound.loop('siren', 'triangle');
    }
  }
  spawnCop(x, z, car) {
    const { R, world } = this.game.physics;
    const lvl = this.stars;
    const weapon = lvl >= 5 ? 'rifle' : lvl >= 3 ? 'smg' : 'pistol';
    const h = this.game.humans.create({ shirt: 0x1b2a44, pants: 0x161d2c, cap: 0x121826, weapon, scale: 0.98 + Math.random() * 0.08 });
    const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, 1.2, z));
    const collider = world.createCollider(R.ColliderDesc.capsule(0.55, 0.32).setCollisionGroups(PERSON_GROUPS), body);
    const cop = { kind: 'cop', h, body, collider, hp: 100, dead: false, weapon, fireT: 1 + Math.random(), vy: 0, car, arrestT: 0, downT: 0, vel: new THREE.Vector3(), strafe: Math.random() < 0.5 ? -1 : 1, strafeT: 0 };
    this.cops.push(cop);
    return cop;
  }
  roadblock() {
    // two cruisers across the road ahead of the player's car
    const pc = this.game.player.vehicle; if (!pc) return;
    const f = pc.forward(new THREE.Vector3()); const p = pc.position;
    const ahead = p.clone().addScaledVector(f, 140);
    const alongX = Math.abs(f.x) > Math.abs(f.z);
    // snap to the road line the player is travelling on
    let cx, cz;
    if (alongX) { cz = Math.round(p.z / P) * P; cx = clamp(ahead.x, 20, N * P - 20); if (Math.abs(p.z - cz) > 12) return; }
    else { cx = Math.round(p.x / P) * P; cz = clamp(ahead.z, 20, N * P - 20); if (Math.abs(p.x - cx) > 12) return; }
    for (const off of [-3.2, 3.2]) {
      const x = alongX ? cx + off * 0.3 : cx + off, z = alongX ? cz + off : cz + off * 0.3;
      const yaw = alongX ? Math.PI / 2 + (off > 0 ? 0.35 : -0.35) : (off > 0 ? 0.35 : -0.35);
      const car = new Vehicle(this.game, x, 0.9, z, yaw, null, { police: true });
      this.setupCopCar(car, 0);
      car.driver = null; car.copAI.parked = true; car.handbrake = 1;
      const side = alongX ? [x - Math.sign(f.x) * 4, z] : [x, z - Math.sign(f.z) * 4];
      this.spawnCop(side[0], side[1], car);
    }
    this.game.hud.toast('Roadblock ahead!', 1500);
  }

  // ---------------------------------------------------------------- update
  update(dt) {
    const g = this.game, pl = g.player;
    const target = g.focusPosition();
    // can any cop see the player?
    this.seeT -= dt;
    if (this.seeT <= 0) {
      this.seeT = 0.25;
      this.seen = false;
      if (this.stars > 0) {
        const eye = target.clone().add(new THREE.Vector3(0, 1.2, 0));
        for (const c of this.cops) if (!c.dead && dist2(c.h, target) < 90 * 90 && g.clearLine(new THREE.Vector3(c.h.x, c.h.y + 1.6, c.h.z), eye)) { this.seen = true; break; }
        if (!this.seen) for (const car of this.cars) if (!car.dead && car.position.distanceTo(target) < 90 && g.clearLine(car.position.clone().add(new THREE.Vector3(0, 1.5, 0)), eye)) { this.seen = true; break; }
        if (!this.seen && this.heli && !this.heli.dead && this.heli.obj.position.distanceTo(target) < 220) this.seen = true;
      }
    }
    if (this.stars > 0) {
      if (this.seen) { this.lostT = 0; this.lastKnown.copy(target); }
      else {
        this.lostT += dt;
        if (this.lostT > 10 + this.stars * 5) { this.clear(); g.hud.toast('You lost the cops.', 2500); }
      }
      // reinforcements
      this.spawnT -= dt;
      const active = this.cars.filter((c) => !c.dead && !c.copAI.leave && !c.copAI.parked).length;
      if (this.spawnT <= 0 && active < CARS_PER_STAR[this.stars]) { this.spawnT = 3; this.spawnCar(target); }
      if (this.stars >= 3 && pl.vehicle) { this.roadblockT -= dt; if (this.roadblockT <= 0) { this.roadblockT = 35; this.roadblock(); } }
      if (this.stars >= 4 && !this.heli) this.heli = new Heli(this);
    }
    if (this.heli) { this.heli.update(dt); if (this.heli.gone) this.heli = null; }
    for (const car of [...this.cars]) this.driveCar(car, dt);
    for (const cop of [...this.cops]) this.updateCop(cop, dt);
    // sirens: loudest nearby cruiser
    for (const car of this.cars) if (car.sirenSound) {
      const on = car.siren && !car.dead;
      const k = on ? Sound.vol(car.position, 220) * 0.12 : 0;
      car.sirenSound.g.gain.value = k;
      const ctx = Sound.ctx; if (ctx) car.sirenSound.o.frequency.value = 700 + 250 * Math.sin(ctx.currentTime * 7);
    }
  }

  driveCar(car, dt) {
    const g = this.game, ai = car.copAI;
    if (!g.traffic.cars.includes(car)) { // despawned by traffic manager
      this.cars.splice(this.cars.indexOf(car), 1); if (car.sirenSound) { car.sirenSound.stop(); car.sirenSound = null; } return;
    }
    if (car.dead || car.driver !== 'cop') { car.siren = car.siren && !car.dead && car.driver !== 'player' && !ai.leave; if (car.driver === 'player') this.crimeTheft(car); return; }
    const pl = g.player, pos = car.position;
    const tgt = this.stars > 0 ? (this.seen ? g.focusPosition() : this.lastKnown.clone()) : null;
    if (!tgt || ai.leave) { car.throttle = 0; car.handbrake = 1; car.siren = false; return; }
    const d = Math.hypot(tgt.x - pos.x, tgt.z - pos.z);
    // on-foot suspect close by: stop and get out
    if (!pl.vehicle && d < 40 && this.seen) {
      car.throttle = car.speed > 1 ? -1 : 0; car.steerInput = 0;
      if (Math.abs(car.speed) < 2 && !ai.deployed) {
        ai.deployed = true; car.driver = null; car.handbrake = 1;
        const f = car.forward(new THREE.Vector3()), side = new THREE.Vector3(f.z, 0, -f.x);
        for (let i = 0; i < Math.max(1, ai.crew); i++) {
          const s = i === 0 ? 1 : -1, q = pos.clone().addScaledVector(side, 2.2 * s);
          this.spawnCop(q.x, q.z, car);
        }
      }
      return;
    }
    // navigation: straight at the target when close and visible, otherwise along the street grid
    let aim;
    if (d < 70 && g.clearLine(pos.clone().add(new THREE.Vector3(0, 1, 0)), tgt.clone().add(new THREE.Vector3(0, 1, 0)))) {
      aim = tgt.clone();
      if (pl.vehicle) { const v = pl.vehicle.body.linvel(); aim.x += v.x * 0.6; aim.z += v.z * 0.6; }
    } else {
      const cn = [Math.round(pos.x / P), Math.round(pos.z / P)];
      const tn = [clamp(Math.round(tgt.x / P), 0, N), clamp(Math.round(tgt.z / P), 0, N)];
      if (!ai.node || Math.hypot(ai.node[0] * P - pos.x, ai.node[1] * P - pos.z) < 14 || ai.nodeT <= 0) {
        // next intersection: step along the axis that gets closest to the target node
        const onX = Math.abs(pos.z - cn[1] * P) < RW + 2, onZ = Math.abs(pos.x - cn[0] * P) < RW + 2;
        let next = cn.slice();
        const dx = tn[0] - cn[0], dz = tn[1] - cn[1];
        if (dx === 0 && dz === 0) next = tn;
        // mid-block: keep going along this road; head for the nearest intersection if the target is off to the side
        else if (onX && !onZ) next = dx ? [cn[0] + Math.sign(dx), cn[1]] : cn;
        else if (onZ && !onX) next = dz ? [cn[0], cn[1] + Math.sign(dz)] : cn;
        else next = Math.abs(dx) >= Math.abs(dz) ? [cn[0] + Math.sign(dx), cn[1]] : [cn[0], cn[1] + Math.sign(dz)];
        ai.node = [clamp(next[0], 0, N), clamp(next[1], 0, N)]; ai.nodeT = 8;
      }
      ai.nodeT -= dt;
      aim = new THREE.Vector3(ai.node[0] * P, 0, ai.node[1] * P);
    }
    const want = Math.atan2(-(aim.z - pos.z), aim.x - pos.x);
    let err = angleDiff(car.yaw(), want);
    const sp = car.speed;
    if (ai.reverseT > 0) {
      ai.reverseT -= dt; car.throttle = -1; car.steerInput = -Math.sign(ai.revSteer || 1); car.handbrake = 0; return;
    }
    car.steerInput = clamp(err * 2.5, -1, 1);
    const top = [0, 22, 30, 36, 40, 44][this.stars];
    const sharp = Math.abs(err) > 0.9;
    car.throttle = sharp && sp > 12 ? -0.6 : sp < top ? 1 : 0.2;
    car.handbrake = sharp && sp > 16 ? 1 : 0;
    // too close in a non-ramming mood: ease off
    if (this.stars < 3 && pl.vehicle && d < 12) car.throttle = Math.min(car.throttle, sp > pl.vehicle.speed ? -0.3 : 0.3);
    // stuck against something: back up
    if (Math.abs(sp) < 1 && car.throttle > 0.5) { ai.stuckT += dt; if (ai.stuckT > 1.2) { ai.stuckT = 0; ai.reverseT = 1.3; ai.revSteer = err || 1; } } else ai.stuckT = 0;
    if (car.isUpsideDown()) { ai.flipT = (ai.flipT || 0) + dt; if (ai.flipT > 3) { car.driver = null; ai.leave = true; } }
  }
  crimeTheft(car) { if (!car.copAI.stolen) { car.copAI.stolen = true; this.crime('copCarTheft'); } }

  updateCop(cop, dt) {
    const g = this.game, pl = g.player, h = cop.h;
    if (cop.dead) {
      cop.downT += dt; h.down = Math.min(1, h.down + dt * 4); h.move = 0; h.aim = 0; h.speed = 0;
      cop.vel.y -= 15 * dt; h.x += cop.vel.x * dt; h.y += cop.vel.y * dt; h.z += cop.vel.z * dt;
      const gy = g.peds.groundAt(h.x, h.z); if (h.y < gy) { h.y = gy; cop.vel.multiplyScalar(0.5); cop.vel.y = 0; }
      if (cop.downT > 30) this.removeCop(cop);
      return;
    }
    const t = cop.body.translation();
    const me = new THREE.Vector3(t.x, t.y, t.z);
    const tgt = g.focusPosition();
    const d = Math.hypot(tgt.x - me.x, tgt.z - me.z);
    if (d > 220 || (cop.leave && d > 60)) { this.removeCop(cop); return; }
    let mx = 0, mz = 0, speed = 0, face = h.yaw;
    const canSee = this.seen && d < 80 && g.clearLine(me.clone().add(new THREE.Vector3(0, 0.7, 0)), tgt.clone().add(new THREE.Vector3(0, 0.8, 0)));
    h.aim = 0;
    if (!cop.leave && this.stars > 0 && !pl.dead) {
      const goal = canSee ? tgt : this.lastKnown;
      const dir = Math.atan2(goal.x - me.x, goal.z - me.z);
      face = dir;
      const shootRange = this.stars >= 2 ? 22 : 0;
      if (this.stars <= 1 && !pl.vehicle) {
        // one star: run up and arrest
        if (d > 1.4) { speed = 4.6; }
        else { cop.arrestT += dt; if (cop.arrestT > 1.0 && pl.speed < 3) { g.arrestPlayer(); } }
      } else if (canSee && d < shootRange) {
        // strafe while shooting
        cop.strafeT -= dt; if (cop.strafeT <= 0) { cop.strafeT = 1 + Math.random() * 2; cop.strafe = -cop.strafe; if (Math.random() < 0.3) cop.strafe = 0; }
        speed = Math.abs(cop.strafe) * 1.8; h.aim = 1;
        mx = Math.cos(dir) * cop.strafe; mz = -Math.sin(dir) * cop.strafe;
        cop.fireT -= dt;
        if (cop.fireT <= 0) {
          const w = WEAPONS[cop.weapon];
          cop.fireT = w.rate * (w.auto ? 1.2 : 2.2) + Math.random() * 0.4;
          if (w.auto && Math.random() < 0.3) cop.fireT += 1.2; // bursts
          const origin = me.clone().add(new THREE.Vector3(Math.sin(dir) * 0.6 - Math.cos(dir) * 0.25, 0.55, Math.cos(dir) * 0.6 + Math.sin(dir) * 0.25));
          // deliberately imperfect aim; worse at range and against fast targets
          const sp = pl.vehicle ? Math.abs(pl.vehicle.speed) : pl.speed;
          const err = 0.35 + d * 0.035 + sp * 0.05;
          const aimAt = tgt.clone().add(new THREE.Vector3((Math.random() - 0.5) * err * 2, (pl.vehicle ? 0.9 : 0.6) + (Math.random() - 0.5) * err, (Math.random() - 0.5) * err * 2));
          fireWeapon(g, cop, w, origin, aimAt.sub(origin).normalize(), 1);
        }
      } else if (d > 6) speed = 4.8;
      if (speed > 2) { mx = Math.sin(dir); mz = Math.cos(dir); }
    } else if (cop.leave) { speed = 1.6; face = h.yaw; mx = Math.sin(face); mz = Math.cos(face); }
    const len = Math.hypot(mx, mz) || 1;
    cop.vy -= 18 * dt;
    const desired = { x: mx / len * speed * dt, y: cop.vy * dt, z: mz / len * speed * dt };
    this.cc.computeColliderMovement(cop.collider, desired, undefined, PERSON_GROUPS);
    const mv = this.cc.computedMovement();
    if (this.cc.computedGrounded()) cop.vy = -1;
    cop.body.setNextKinematicTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z });
    h.x = t.x + mv.x; h.y = t.y + mv.y - 0.87; h.z = t.z + mv.z;
    h.yaw += angleDiff(h.yaw, face) * Math.min(1, dt * 10);
    const sp = Math.hypot(mv.x, mv.z) / Math.max(dt, 1e-4);
    h.move = clamp(sp / 3, 0, 1); h.run = clamp((sp - 2) / 5, 0, 1); h.speed = sp;
    // run over by a car?
    for (const car of g.traffic.cars) {
      if (Math.abs(car.speed) < 4) continue;
      const cp = car.position; if (Math.hypot(cp.x - h.x, cp.z - h.z) > 3.2) continue;
      const f = car.forward(new THREE.Vector3()), dx = h.x - cp.x, dz = h.z - cp.z;
      if (Math.abs(dx * f.x + dz * f.z) < 2.7 && Math.abs(dx * f.z - dz * f.x) < 1.3) {
        const lv = car.body.linvel();
        g.damageActor(cop, 200, car === pl.vehicle ? pl : null, new THREE.Vector3(lv.x, 0, lv.z).normalize(), Math.hypot(lv.x, lv.z) * 0.6);
      }
    }
  }

  killCop(cop, dir, knock) {
    cop.dead = true; cop.downT = 0; cop.hp = 0; cop.h.aim = 0;
    cop.vel.set((dir?.x || 0) * (knock || 1), 2 + (knock || 0) * 0.2, (dir?.z || 0) * (knock || 1));
    cop.collider.setEnabled(false);
    this.game.pickups.drop(cop.weapon, new THREE.Vector3(cop.h.x, cop.h.y, cop.h.z));
  }
  removeCop(cop) {
    const i = this.cops.indexOf(cop); if (i >= 0) this.cops.splice(i, 1);
    this.game.humans.remove(cop.h);
    this.game.physics.world.removeRigidBody(cop.body);
  }
  reset() {
    for (const c of [...this.cops]) this.removeCop(c);
    for (const car of [...this.cars]) this.game.traffic.remove(car);
    this.cars = [];
    if (this.heli) { this.heli.destroy(); this.heli = null; }
    this.heat = 0; this.stars = 0; this.lostT = 0;
  }
}

function dist2(h, p) { const dx = h.x - p.x, dz = h.z - p.z; return dx * dx + dz * dz; }

// ---------------------------------------------------------------- police helicopter
class Heli {
  constructor(police) {
    this.police = police; this.game = police.game;
    this.kind = 'heli'; this.hp = 450; this.dead = false; this.gone = false;
    const g = new THREE.Group();
    const navy = new THREE.MeshStandardMaterial({ color: 0x1a2438, roughness: 0.35, metalness: 0.5 });
    const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.4, metalness: 0.3 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0a0f14, roughness: 0.05, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(1.1, 2.2, 6, 12).rotateZ(Math.PI / 2).scale(1, 0.95, 0.85), navy);
    const belly = new THREE.Mesh(new THREE.CapsuleGeometry(1.0, 2.0, 4, 10).rotateZ(Math.PI / 2).scale(1, 0.5, 0.8), white); belly.position.y = -0.45;
    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(1.0, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(-Math.PI / 2).scale(1.1, 0.9, 0.82), glass); cockpit.position.set(1.3, 0.1, 0);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 4.6, 8).rotateZ(Math.PI / 2), navy); boom.position.set(-3.4, 0.35, 0);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.3, 0.08), navy); fin.position.set(-5.5, 0.9, 0);
    const skidL = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.08, 0.1), dark); skidL.position.set(0.2, -1.35, 0.85);
    const skidR = skidL.clone(); skidR.position.z = -0.85;
    this.rotor = new THREE.Mesh(new THREE.BoxGeometry(10, 0.05, 0.3), dark); this.rotor.position.y = 1.25;
    const rotor2 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 10), dark); this.rotor.add(rotor2);
    this.tail = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.15, 0.04), dark); this.tail.position.set(-5.6, 1.0, 0.12);
    g.add(body, belly, cockpit, boom, fin, skidL, skidR, this.rotor, this.tail);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const p = this.game.focusPosition();
    g.position.set(p.x + 180, 80, p.z - 120);
    this.obj = g; this.game.scene.add(g);
    this.vel = new THREE.Vector3(); this.fireT = 2; this.orbit = Math.random() * 6;
    this.sound = Sound.loop('heli', 'sawtooth');
    this.game.hud.toast('Police helicopter inbound', 2000);
  }
  damage(amount, attacker) {
    if (this.dead) return;
    this.hp -= amount;
    if (attacker && attacker.kind === 'player') this.police.crime('copAssault');
    if (this.hp <= 0) { this.dead = true; this.spin = 0; this.game.hud.toast('Helicopter down!', 2000); }
  }
  update(dt) {
    const o = this.obj, g = this.game;
    this.rotor.rotation.y += dt * 30; this.tail.rotation.z += dt * 40;
    if (this.sound) { this.sound.g.gain.value = Sound.vol(o.position, 300) * 0.25; this.sound.o.frequency.value = 22; this.sound.f.frequency.value = 300; }
    if (this.dead) {
      this.vel.y -= 12 * dt; this.spin += dt * 3; o.rotation.y += this.spin * dt * 4;
      o.position.addScaledVector(this.vel, dt);
      g.fx.fire(o.position); g.fx.carSmoke(o.position, true);
      if (o.position.y < 1.5) { explode(g, o.position.clone(), 9, g.player); this.destroy(); }
      return;
    }
    const police = this.police;
    if (police.stars < 4) { // fly away
      this.vel.lerp(new THREE.Vector3(30, 8, -30), dt); o.position.addScaledVector(this.vel, dt);
      if (o.position.distanceTo(g.focusPosition()) > 500) this.destroy();
      return;
    }
    // circle the last known position, keep ~45 m up
    this.orbit += dt * 0.25;
    const c = police.seen ? g.focusPosition() : police.lastKnown;
    const goal = new THREE.Vector3(c.x + Math.cos(this.orbit) * 35, 45, c.z + Math.sin(this.orbit) * 35);
    const want = goal.sub(o.position).multiplyScalar(0.8).clampLength(0, 32);
    this.vel.lerp(want, Math.min(1, dt * 1.2));
    o.position.addScaledVector(this.vel, dt);
    o.rotation.y = Math.atan2(-this.vel.z, this.vel.x) * 0.0 + Math.atan2(-(c.z - o.position.z), c.x - o.position.x);
    o.rotation.z = -clamp(this.vel.length() / 60, 0, 0.25);
    // door gunner
    this.fireT -= dt;
    if (this.fireT <= 0 && police.seen && !g.player.dead) {
      this.fireT = 0.14; this.burst = (this.burst || 0) + 1;
      if (this.burst > 8) { this.burst = 0; this.fireT = 2.5; }
      const origin = o.position.clone().add(new THREE.Vector3(0, -1, 0));
      const tgt = c.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 0.8, (Math.random() - 0.5) * 3));
      fireWeapon(g, this, WEAPONS.rifle, origin, tgt.sub(origin).normalize(), 0.5);
    }
  }
  destroy() { this.gone = true; this.dead = true; this.game.scene.remove(this.obj); if (this.sound) { this.sound.stop(); this.sound = null; } }
}
