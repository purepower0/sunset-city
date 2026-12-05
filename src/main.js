import * as THREE from 'three';
import { createPhysics, groups, G_STATIC, SHOT_FILTER } from './physics.js';
import { loadAll, assets } from './assets.js';
import { City, P, RW, PARK } from './city.js';
import { Vehicle } from './vehicle.js';
import { HumanRenderer } from './humans.js';
import { Player } from './player.js';
import { Traffic } from './traffic.js';
import { Peds } from './peds.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { Fx } from './fx.js';
import { Police } from './police.js';
import { Pickups } from './pickups.js';
import { Sound } from './audio.js';
import { WEAPONS, ORDER, fireWeapon } from './weapons.js';
import { castShot } from './combat.js';
import { CameraRig } from './camera.js';
import { PostFX } from './postfx.js';
import { loadQuality, saveQuality, PRESETS } from './quality.js';
import { clamp, damp, angleDiff, store } from './util.js';

const $ = (q) => document.querySelector(q);
const STATIC_ONLY = groups(0xffff, G_STATIC);
const HOSPITAL = new THREE.Vector3(2 * P + RW + 2, 1.2, 4 * P + 40);
const STATION = new THREE.Vector3(7 * P + RW + 2, 1.2, 7 * P + 50);

class Game {
  async init() {
    this.quality = loadQuality();
    const q = this.quality;
    const canvas = $('#game');
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: q.aa, powerPreference: 'high-performance', stencil: false });
    r.setPixelRatio(Math.min(devicePixelRatio, q.maxDpr) * q.scale);
    r.setSize(innerWidth, innerHeight);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.95;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = q.shadows; r.shadowMap.type = THREE.PCFSoftShadowMap;
    addEventListener('resize', () => { r.setSize(innerWidth, innerHeight); this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); });

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.15, 3000);

    const bar = $('#load-bar');
    this.physics = await createPhysics();
    await loadAll(r, q, (f) => { bar.style.width = Math.round(f * 100) + '%'; });

    // lighting: HDRI sky for ambient light + reflections, one shadow-casting sun
    this.scene.environment = assets.env;
    this.scene.environmentIntensity = 0.75;
    this.scene.background = assets.sky;
    this.scene.backgroundIntensity = 1.0;
    this.scene.fog = new THREE.FogExp2(0xcfc6b8, 1.2 / q.far); // warm afternoon haze, ~75% at the draw distance
    const sun = this.sun = new THREE.DirectionalLight(0xffd6a0, 3.4);
    // aim the sun where it actually is in the sky photo (kept above ~22 degrees so streets aren't all in shade)
    this.sunDir = assets.sunDir.clone();
    if (this.sunDir.y < 0.38) { this.sunDir.y = 0.38; this.sunDir.normalize(); }
    this.hemi = new THREE.HemisphereLight(0xbfd4ff, 0x8a7a66, 0.25); this.scene.add(this.hemi);
    sun.castShadow = q.shadows;
    if (q.shadows) {
      sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      const s = q.shadowSize >= 4096 ? 90 : 70;
      Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 600 });
      sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.05; sun.shadow.radius = 2;
    }
    this.scene.add(sun, sun.target);

    this.post = new PostFX(r, this.scene, this.camera, q);
    this.city = new City(this.scene, this.physics, q);
    this.humans = new HumanRenderer(this.scene);
    this.fx = new Fx(this.scene);
    this.input = new Input(canvas);
    this.hud = new Hud(this);

    // start on a midtown sidewalk with a car parked at the curb
    const bx = 4, bz = 6;
    this.spawnPoint = new THREE.Vector3(bx * P + RW + 2, 1.2, bz * P + 30);
    this.player = new Player(this, this.spawnPoint.x, this.spawnPoint.z);
    this.player.yaw = -Math.PI / 2;
    this.traffic = new Traffic(this);
    this.peds = new Peds(this);
    this.police = new Police(this);
    this.pickups = new Pickups(this);
    const parked = new Vehicle(this, bx * P + PARK, 0.9, bz * P + 36, Math.PI / 2, 0x7a1414);
    this.traffic.add(parked);
    this.camYaw = -Math.PI / 2 - 0.5; this.camPitch = 0.2; this.camDist = 4.6; this.lastMouse = 0; this.aimBlend = 0;
    this.rig = new CameraRig(this);
    this.rig.yaw = this.camYaw; this.rig.snapTo(this.spawnPoint.clone().add(new THREE.Vector3(0, 0.6, 0)));
    this.acc = 0; this.time = 0; this.respawnT = 0;
    this.fps = 60; this.fpsT = 0; this.frames = 0;
    this.setupMenu();
    $('#loading').classList.add('hidden');
    $('#start').classList.remove('hidden');
    $('#start-btn').onclick = () => { $('#start').classList.add('hidden'); canvas.requestPointerLock?.(); this.running = true; };
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  focusPosition() { return this.player.vehicle ? this.player.vehicle.position.clone() : this.player.position; }
  actors() {
    const out = [];
    if (!this.player.vehicle) out.push(this.player);
    for (const p of this.peds.list) out.push(p);
    for (const c of this.police.cops) out.push(c);
    return out;
  }
  // true when nothing static blocks the line between a and b
  clearLine(a, b) {
    const { R, world } = this.physics;
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    if (len < 0.01) return true;
    return !world.castRay(new R.Ray(a, d.divideScalar(len)), len, true, undefined, STATIC_ONLY);
  }

  setupMenu() {
    const sel = $('#quality');
    sel.innerHTML = Object.entries(PRESETS).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('');
    sel.value = this.quality.id;
    sel.onchange = () => { saveQuality(sel.value); $('#q-note').textContent = 'Reloading to apply…'; setTimeout(() => location.reload(), 300); };
    $('#resume').onclick = () => this.togglePause(false);
    const rig = () => this.rig;
    const sens = $('#sens'), fov = $('#fov'), inv = $('#invy');
    sens.value = store.get('sens', 1); fov.value = store.get('fov', 64); inv.checked = store.get('invertY', false);
    const show = () => { $('#sens-v').textContent = (+sens.value).toFixed(2); $('#fov-v').textContent = fov.value + '°'; };
    show();
    sens.oninput = () => { store.set('sens', +sens.value); if (rig()) rig().sens = +sens.value; show(); };
    fov.oninput = () => { store.set('fov', +fov.value); if (rig()) rig().baseFov = +fov.value; show(); };
    inv.onchange = () => { store.set('invertY', inv.checked); if (rig()) rig().invertY = inv.checked; };
    addEventListener('keydown', (e) => { if (e.code === 'Escape' || e.code === 'KeyP') { if (this.running) this.togglePause(); } });
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && this.running && !this.paused) this.togglePause(true); });
  }
  togglePause(force) {
    this.paused = force ?? !this.paused;
    $('#menu').classList.toggle('hidden', !this.paused);
    this.input.noLock = this.paused;
    if (!this.paused) $('#game').requestPointerLock?.();
  }

  // ---------------------------------------------------------------- vehicles
  enterExit() {
    const pl = this.player;
    if (pl.dead || pl.ragdoll > 0) return;
    if (pl.vehicle) {
      const car = pl.vehicle;
      if (Math.abs(car.speed) > 12) return;
      const p = car.position, f = car.forward(new THREE.Vector3());
      const left = new THREE.Vector3(f.z, 0, -f.x);
      let out = p.clone().addScaledVector(left, 2.3);
      if (this.blocked(out)) out = p.clone().addScaledVector(left, -2.3);
      if (this.blocked(out)) out = p.clone().add(new THREE.Vector3(0, 2.5, 0));
      car.driver = null; car.throttle = 0; car.handbrake = 1;
      pl.vehicle = null;
      pl.collider.setEnabled(true);
      pl.teleport(out.x, out.y + 1.0, out.z);
      pl.yaw = Math.atan2(f.x, f.z);
      return;
    }
    const pp = pl.position;
    let best = null, bd = 4.2;
    for (const c of this.traffic.cars) { const d = c.position.distanceTo(pp); if (d < bd && !c.dead) { bd = d; best = c; } }
    if (!best) return;
    if (best.driver === 'ai') { this.hud.toast('You pulled the driver out.'); this.police.crime('carjack', pp, false); this.ejectDriver(best); }
    if (best.driver === 'cop') return; // can't take a cruiser with a cop at the wheel
    if (best.police) this.police.crimeTheft(best);
    best.driver = 'player'; best.ai = null; best.handbrake = 0; best.siren = false;
    pl.vehicle = best;
    pl.collider.setEnabled(false);
    this.rig.lastMouse = -10;
  }
  ejectDriver(car) {
    // the old driver stumbles out and runs off
    const p = car.position, f = car.forward(new THREE.Vector3());
    const side = new THREE.Vector3(-f.z, 0, f.x);
    const blk = this.city.blocks.reduce((a, b) => (dist(b, p) < dist(a, p) ? b : a));
    this.peds.spawnAt?.(p.clone().addScaledVector(side, 2.2), blk);
  }
  blocked(v) {
    const { R, world } = this.physics;
    let hit = false;
    world.intersectionsWithShape({ x: v.x, y: v.y + 0.9, z: v.z }, { x: 0, y: 0, z: 0, w: 1 }, new R.Capsule(0.5, 0.32), () => { hit = true; return false; }, undefined, groups(0xffff, G_STATIC | 0x2));
    return hit;
  }

  // ---------------------------------------------------------------- combat events
  damageActor(act, dmg, attacker, dir, knock = 0) {
    if (act.dead) return;
    const byPlayer = attacker && attacker.kind === 'player';
    if (act.kind === 'player') {
      if (attacker && (attacker.kind === 'cop' || attacker.kind === 'heli')) dmg *= 0.45; // keep police fights survivable
      const absorbed = Math.min(act.armor, dmg * 0.7);
      act.armor -= absorbed; act.health -= dmg - absorbed;
      this.hud.hurt(dmg);
      if (knock > 3 && dir) act.knockDown(dir.x * knock, dir.z * knock);
      if (act.health <= 0) this.killPlayer();
    } else if (act.kind === 'ped') {
      act.hp -= dmg;
      if (act.hp <= 0) {
        const v = dir ? dir.clone().multiplyScalar(knock || 2).setY(1.5 + (knock || 0) * 0.3) : null;
        this.peds.kill(act, v);
        if (byPlayer) this.police.crime('murder', new THREE.Vector3(act.h.x, 0, act.h.z), false);
      } else if (byPlayer) { act.flee = 8; this.police.crime('assault', new THREE.Vector3(act.h.x, 0, act.h.z), false); }
    } else if (act.kind === 'cop') {
      act.hp -= dmg;
      if (byPlayer) this.police.crime(act.hp <= 0 ? 'copKill' : 'copAssault', new THREE.Vector3(act.h.x, 0, act.h.z));
      if (act.hp <= 0) this.police.killCop(act, dir, knock);
    }
  }
  onGunfire(origin, shooter) {
    this.peds.panic(origin, 45);
    if (shooter && shooter.kind === 'player') this.police.crime('gunfire', origin, false);
  }
  onPedHit(p, car) {
    if (car === this.player.vehicle) this.police.crime('runover', car.position, false);
  }
  onVehicleDestroyed(car) {
    if (car === this.player.vehicle) { this.enterExit(); }
  }
  killPlayer(reason) {
    const pl = this.player;
    if (pl.dead) return;
    if (pl.vehicle) { const car = pl.vehicle; pl.vehicle = null; pl.collider.setEnabled(true); const p = car.position; pl.teleport(p.x + 2, p.y + 1, p.z); car.driver = null; }
    pl.dead = true; pl.health = 0;
    this.respawnT = 5; this.respawnKind = 'dead';
    this.hud.banner('YOU DIED', reason === 'drowned' ? 'You drowned.' : 'You were taken to the hospital.');
  }
  arrestPlayer() {
    const pl = this.player;
    if (pl.dead || this.respawnT > 0) return;
    pl.dead = true; this.respawnT = 4; this.respawnKind = 'arrest';
    this.hud.banner('ARRESTED', 'The police took your weapons.');
  }
  respawn() {
    const pl = this.player;
    const at = this.respawnKind === 'arrest' ? STATION : HOSPITAL;
    this.police.reset();
    pl.dead = false; pl.health = 100; pl.armor = 0; pl.ragdoll = 0; pl.h.down = 0; pl.kick.set(0, 0, 0);
    if (this.respawnKind === 'arrest') { const a = pl.arsenal; a.owned = new Set(['fists', 'pistol']); a.current = 'pistol'; a.ammo.pistol = 36; a.clip.pistol = 12; }
    pl.teleport(at.x, at.y, at.z);
    this.hud.banner(null);
  }

  // ---------------------------------------------------------------- player shooting
  handleWeapons(dt) {
    const pl = this.player, inp = this.input, a = pl.arsenal;
    a.update(dt);
    if (pl.dead || pl.ragdoll > 0) return;
    for (let i = 0; i < ORDER.length; i++) if (inp.pressed('Digit' + (i + 1))) a.select(ORDER[i]);
    const wheel = inp.takeWheel(); if (wheel) a.cycle(wheel > 0 ? 1 : -1);
    if (!pl.vehicle && inp.pressed('KeyR')) a.reload();
    const w = a.weapon;
    const clicks = inp.takeClicks();
    const wants = w.auto ? inp.mouseDown : clicks > 0 || (inp.mouseDown && w.melee && a.cooldown <= -0.2);
    if (!wants) return;
    if (pl.vehicle && w.melee) return;
    if (!a.tryFire()) return;
    // aim point: what's under the crosshair
    const cam = this.camera, camDir = new THREE.Vector3(); cam.getWorldDirection(camDir);
    if (w.melee) { this.punch(); return; }
    const aimHit = castShot(this, cam.position.clone().addScaledVector(camDir, pl.vehicle ? 8 : 3), camDir, 400, pl);
    const origin = pl.vehicle ? pl.vehicle.position.clone().add(new THREE.Vector3(0, 1.5, 0)).addScaledVector(camDir, 1.6) : pl.muzzle(camDir);
    const dir = aimHit.point.clone().sub(origin).normalize();
    fireWeapon(this, pl, w, origin, dir, pl.aiming ? 1.6 : pl.vehicle ? 0.6 : 1);
    this.fx.shake = Math.max(this.fx.shake, w.pellets ? 0.25 : 0.08);
  }
  punch() {
    const pl = this.player, p = pl.position, f = new THREE.Vector3(Math.sin(pl.yaw), 0, Math.cos(pl.yaw));
    pl.yaw = this.camYaw; pl.h.punch = 1;
    for (const act of this.actors()) {
      if (act === pl || act.dead) continue;
      const dx = act.h.x - p.x, dz = act.h.z - p.z, d = Math.hypot(dx, dz);
      if (d < 1.9 && (dx * f.x + dz * f.z) / (d || 1) > 0.4) {
        Sound.play('punch', p);
        this.damageActor(act, WEAPONS.fists.dmg, pl, f, 4);
        if (act.kind === 'ped' && !act.dead) { act.hp -= 0; act.flee = 8; }
        return;
      }
    }
  }

  // ---------------------------------------------------------------- simulation
  step(dt) {
    const pl = this.player, inp = this.input;
    if (pl.vehicle) {
      const car = pl.vehicle;
      car.throttle = (inp.down('KeyW') || inp.down('ArrowUp') ? 1 : 0) - (inp.down('KeyS') || inp.down('ArrowDown') ? 1 : 0);
      car.steerInput = (inp.down('KeyA') || inp.down('ArrowLeft') ? 1 : 0) - (inp.down('KeyD') || inp.down('ArrowRight') ? 1 : 0);
      car.handbrake = inp.down('Space') ? 1 : 0;
      if (car.isUpsideDown() && Math.abs(car.speed) < 1 && inp.pressed('KeyR')) {
        const p = car.position; car.body.setTranslation({ x: p.x, y: p.y + 1.5, z: p.z }, true);
        car.body.setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), car.yaw()), true);
        car.body.setLinvel({ x: 0, y: 0, z: 0 }, true); car.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
      const t = car.body.translation();
      pl.teleport(t.x, -50, t.z);
      if (t.y < -2) { this.enterExit(); this.killPlayer('drowned'); }
    }
    pl.update(dt, inp, this.camYaw);
    for (const c of this.traffic.cars) c.prePhysics(dt);
    this.physics.world.step();
    for (const c of this.traffic.cars) c.postPhysics();
    // cars hitting the player on foot
    if (!pl.vehicle && !pl.dead) {
      const pp = pl.position;
      for (const c of this.traffic.cars) {
        if (Math.abs(c.speed) < 5) continue;
        const cp = c.position, f = c.forward(new THREE.Vector3());
        const dx = pp.x - cp.x, dz = pp.z - cp.z;
        if (Math.abs(dx * f.x + dz * f.z) < 2.7 && Math.abs(dx * f.z - dz * f.x) < 1.3 && Math.abs(pp.y - cp.y) < 2) {
          const v = c.body.linvel(), sp = Math.hypot(v.x, v.z);
          if (pl.ragdoll <= 0) this.damageActor(pl, sp * 2.2, c.driver === 'cop' ? { kind: 'cop' } : null, null);
          pl.knockDown(v.x * 0.8, v.z * 0.8);
        }
      }
    }
  }

  updateCamera(dt) {
    const [mx, my] = this.input.takeMouse();
    const rig = this.rig;
    rig.look(mx, my, this.time, this.player.aiming);
    if (this.fx.shake > 0) { rig.shake = Math.max(rig.shake, this.fx.shake); this.fx.shake = 0; }
    rig.update(dt || 0.016, this.time);
    this.camYaw = rig.yaw;
  }

  updateSun() {
    // shadow camera follows the focus point, snapped to texels to avoid shimmering
    const f = this.focusPosition();
    const sun = this.sun;
    if (this.quality.shadows) {
      const s = sun.shadow.camera.right * 2 / this.quality.shadowSize;
      f.x = Math.round(f.x / s) * s; f.z = Math.round(f.z / s) * s;
    }
    sun.target.position.copy(f);
    sun.position.copy(f).addScaledVector(this.sunDir, 300);
  }

  updateEngineSound() {
    const car = this.player.vehicle;
    if (!this.engine && Sound.ctx) this.engine = Sound.loop('engine', 'sawtooth');
    if (!this.engine) return;
    if (!car || car.dead || this.paused) { this.engine.g.gain.value = 0; return; }
    const sp = Math.abs(car.speed), gear = sp % 14 / 14;
    this.engine.o.frequency.value = 38 + gear * 55 + Math.min(sp, 14) * 2 + Math.abs(car.throttle) * 12;
    this.engine.f.frequency.value = 500 + Math.abs(car.throttle) * 900;
    this.engine.g.gain.value = 0.05 + Math.abs(car.throttle) * 0.05;
  }

  frame(t) {
    requestAnimationFrame((tt) => this.frame(tt));
    const dt = Math.min(0.1, (t - this.last) / 1000); this.last = t;
    this.frames++; this.fpsT += dt;
    if (this.fpsT > 0.5) { this.fps = Math.round(this.frames / this.fpsT); this.frames = 0; this.fpsT = 0; }
    if (this.running && !this.paused) this.tick(dt);
    this.render(dt);
  }
  tick(dt) {
    this.time += dt;
    if (this.input.pressed('KeyF') || this.input.pressed('KeyE')) this.enterExit();
    this.handleWeapons(dt);
    this.acc += dt;
    let n = 0;
    while (this.acc >= 1 / 60 && n < 4) { this.step(1 / 60); this.acc -= 1 / 60; n++; this.input.hits.delete('Space'); this.input.hits.delete('KeyR'); }
    if (n >= 4) this.acc = 0;
    this.traffic.update(dt);
    this.peds.update(dt);
    this.police.update(dt);
    this.pickups.update(dt, this.time);
    this.city.update(dt, this.camera.position);
    for (const c of this.traffic.cars) c.updateEffects(dt, this.time);
    this.fx.update(dt);
    if (this.respawnT > 0) { this.respawnT -= dt; if (this.respawnT <= 0) this.respawn(); }
  }
  render(dt) {
    for (const c of this.traffic.cars) c.sync();
    this.updateCamera(this.paused ? 0 : dt);
    this.player.h.aimPitch = this.rig.pitch;
    this.humans.update(this.paused ? 0 : dt, this.camera.position);
    Sound.setListener(this.camera.position);
    this.updateEngineSound();
    this.updateSun();
    this.post.render(this.scene, this.camera);
    this.hud.update(dt);
    this.input.endFrame();
  }
}

function dist(b, p) { return Math.hypot((b.x0 + b.x1) / 2 - p.x, (b.z0 + b.z1) / 2 - p.z); }

const game = new Game();
window.__game = game;
game.init().catch((e) => { console.error(e); $('#load-text').textContent = 'Failed to load: ' + e.message; });
