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
import { HORIZON, SUN_DIR } from './sky.js';
import { WheelBatch, Blobs } from './carmesh.js';
import { loadQuality, saveQuality, PRESETS } from './quality.js';
import { clamp, angleDiff, store } from './util.js';
import { Dialogue, setVoiceVolume } from './dialogue.js';
import { Cutscene } from './cutscene.js';
import { Markers } from './markers.js';
import { People } from './people.js';
import { Missions } from './missions/runner.js';
import { Music } from './music.js';
import { title } from './lettering.js';

const NO_INPUT = { down: () => false, pressed: () => false, mouseDown: false, rightDown: false };

const $ = (q) => document.querySelector(q);
const STATIC_ONLY = groups(0xffff, G_STATIC);
const HOSPITAL = new THREE.Vector3(2 * P + RW + 2, 1.2, 4 * P + 40);
const STATION = new THREE.Vector3(7 * P + RW + 2, 1.2, 7 * P + 50);

class Game {
  async init(onProgress = () => {}) {
    const breathe = () => new Promise((r) => setTimeout(r, 0)); // lets the loading screen move between heavy steps
    this.quality = loadQuality();
    const q = this.quality;
    const canvas = $('#game');
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: q.aa, powerPreference: 'high-performance', stencil: false });
    this.resScale = 1; this.basePR = Math.min(devicePixelRatio, q.maxDpr);
    r.setPixelRatio(this.basePR);
    r.setSize(innerWidth, innerHeight);
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = q.shadows; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = q.liveShadows;
    addEventListener('resize', () => { r.setSize(innerWidth, innerHeight); this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); });

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.15, 3000);

    this.physics = await createPhysics();
    await loadAll(r, q, (f) => onProgress(f * 0.55, 'Loading the city'));
    onProgress(0.58, 'Building the city'); await breathe();

    // clear California afternoon: one sun, sky-coloured ambient light, and haze that matches the horizon
    this.scene.environment = assets.env; this.scene.environmentIntensity = 0.55;
    this.hemi = new THREE.HemisphereLight(0xdfe8f5, 0xa39782, 1.25); this.scene.add(this.hemi);
    this.scene.background = assets.sky;
    this.scene.fog = new THREE.FogExp2(HORIZON, 1.35 / q.far);
    const sun = this.sun = new THREE.DirectionalLight(0xfff0d8, 2.7);
    this.sunDir = SUN_DIR.clone();
    sun.castShadow = q.shadows;
    if (q.shadows) {
      sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      const s = this.shadowHalf = q.liveShadows ? 75 : 105;
      Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 700 });
      sun.shadow.bias = -0.0004; sun.shadow.normalBias = q.liveShadows ? 0.025 : 0.08;
    }
    this.scene.add(sun, sun.target);

    this.post = new PostFX(r, this.scene, this.camera, q);
    this.city = new City(this.scene, this.physics, q);
    await this.city.build(async (f) => { onProgress(0.58 + f * 0.3); await breathe(); });
    onProgress(0.9, 'Waking everyone up'); await breathe();
    this.humans = new HumanRenderer(this.scene, q);
    this.wheels = new WheelBatch(this.scene, q.liveShadows);
    this.blobs = new Blobs(this.scene);
    this.fx = new Fx(this.scene, q.liveShadows);
    this.input = new Input(canvas);
    this.hud = new Hud(this);

    // start on a sunny midtown sidewalk (clear of the towers' shade) with a car parked at the curb
    const bx = 4, bz = 7;
    this.spawnPoint = new THREE.Vector3(bx * P + 43, 1.2, bz * P + RW + 2);
    this.player = new Player(this, this.spawnPoint.x, this.spawnPoint.z);
    this.player.yaw = -Math.PI / 2;
    this.traffic = new Traffic(this);
    this.peds = new Peds(this);
    this.police = new Police(this);
    this.pickups = new Pickups(this);
    this.people = new People(this); this.dialogue = new Dialogue(this); this.cut = new Cutscene(this); this.markers = new Markers(this); this.missions = new Missions(this);
    const parked = new Vehicle(this, bx * P + 35, 0.9, bz * P + PARK, 0, 0x7a1414);
    this.traffic.add(parked);
    this.camYaw = -Math.PI / 2 - 0.5; this.camPitch = 0.2; this.camDist = 4.6; this.lastMouse = 0; this.aimBlend = 0;
    this.rig = new CameraRig(this);
    this.rig.yaw = this.camYaw; this.rig.snapTo(this.spawnPoint.clone().add(new THREE.Vector3(0, 0.6, 0)));
    this.acc = 0; this.time = 0; this.respawnT = 0;
    this.fps = 60; this.fpsT = 0; this.frames = 0;
    this.setupMenu();
    // compile the shaders now, so the first seconds of play don't stutter
    onProgress(0.95); await breathe();
    this.city.update(0, this.spawnPoint); this.updateSun();
    await r.compileAsync(this.scene, this.camera);
    this.last = performance.now(); this.render(0); await breathe();
  }
  // the player pressed Space on the loading screen
  start() {
    this.running = true; this.last = performance.now();
    this.lockMouse();
    this.missions.begin();
    requestAnimationFrame((t) => this.frame(t));
  }
  lockMouse() { try { $('#game').requestPointerLock?.()?.catch?.(() => {}); } catch { /* the next click will do it */ } }

  focusPosition() { return this.player.vehicle ? this.player.vehicle.position.clone() : this.player.position; }
  actors() {
    const out = [];
    if (!this.player.vehicle) out.push(this.player);
    for (const p of this.peds.list) out.push(p);
    for (const c of this.police.cops) out.push(c);
    for (const p of this.people.list) if (p.hostile && !p.calm) out.push(p);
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
    sel.onchange = () => { saveQuality(sel.value); sessionStorage.setItem('sc_quick', '1'); if (this.missions.run) sessionStorage.setItem('sc_cp', JSON.stringify([this.missions.run.def.n, this.missions.cp])); $('#q-note').textContent = 'Reloading to apply…'; setTimeout(() => location.reload(), 300); };
    $('#resume').onclick = () => this.togglePause(false);
    $('#menu-title').innerHTML = title('Paused');
    $('#m-retry').onclick = () => { this.togglePause(false); if (this.missions.run) this.missions.fadeThen(() => this.missions.retry()); };
    $('#m-quit').onclick = () => { this.togglePause(false); if (this.missions.run) this.missions.fadeThen(() => this.missions.quit()); };
    $('#m-replay').onclick = () => { this.togglePause(false); this.missions.replay(1); };
    const slider = (id, get, set) => { const s = $('#' + id), v = $('#' + id + '-v'), paint = () => { v.textContent = Math.round(s.value * 100) + '%'; }; s.value = get; paint(); s.oninput = () => { set(+s.value); paint(); }; };
    slider('vmusic', Music.volume, (v) => Music.setVolume(v)); slider('vsfx', store.get('vsfx', 1), (v) => Sound.setVolume(v)); slider('vvoice', store.get('vvoice', 1), (v) => setVoiceVolume(v));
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
    Music.pause(this.paused); this.dialogue.pause(this.paused);
    if (this.paused) { this.input.keys.clear(); this.input.mouseDown = this.input.rightDown = false; document.exitPointerLock?.(); this.updateMissionMenu(); } else this.lockMouse();
  }
  updateMissionMenu() {
    const m = this.missions, on = !!m.run && m.result?.kind !== 'pass';
    $('#m-retry').classList.toggle('hidden', !on); $('#m-quit').classList.toggle('hidden', !on); $('#m-replay').classList.toggle('hidden', !!m.run || !m.save.done.includes(1));
  }

  // ---------------------------------------------------------------- vehicles
  enterExit() {
    const pl = this.player;
    if (pl.dead || pl.ragdoll > 0) return;
    if (pl.vehicle) {
      const car = pl.vehicle;
      const bail = car.fireT > 0 || car.dead; // a burning car can be jumped out of at any speed
      if (Math.abs(car.speed) > 12 && !bail) return;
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
      if (Math.abs(car.speed) > 9) { const v = car.body.linvel(); pl.knockDown(v.x * .6, v.z * .6); }
      return;
    }
    const pp = pl.position;
    let best = null, bd = 4.2;
    for (const c of this.traffic.cars) { if (c.dead || c.locked || c.wreck || c.driver === 'cop' || c.driver === 'npc') continue; const d = c.position.distanceTo(pp); if (d < bd) { bd = d; best = c; } } // never one with a cop or a bad guy at the wheel
    if (!best) return;
    if (best.driver === 'ai') { this.hud.toast('You pulled the driver out.'); this.police.crime('carjack', pp, false); this.ejectDriver(best); }
    if (best.police) this.police.crimeTheft(best);
    this.putInCar(best);
  }
  putInCar(car) {
    const pl = this.player;
    car.driver = 'player'; car.ai = null; car.handbrake = 0; car.siren = false; car.parked = false;
    pl.vehicle = car; pl.aiming = false;
    pl.collider.setEnabled(false);
    this.rig.lastMouse = -10;
  }
  // out of the car right now, whatever it's doing
  leaveCar() {
    const pl = this.player, car = pl.vehicle; if (!car) return;
    const p = car.position; car.driver = null; car.throttle = 0; car.handbrake = 1; pl.vehicle = null; pl.collider.setEnabled(true); pl.teleport(p.x + 2.3, Math.max(p.y, 0) + 1, p.z);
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
    } else if (act.kind === 'npc') act.hurt(dmg, attacker, dir, knock);
  }
  onGunfire(origin, shooter) {
    this.peds.panic(origin, 45);
    if (shooter && shooter.kind === 'player') this.police.crime('gunfire', origin, false);
  }
  onPedHit(p, car) {
    if (car === this.player.vehicle) { this.police.crime('runover', car.position, false); this.missions.pedHurt(); }
  }
  onVehicleDestroyed(car) {
    if (car === this.player.vehicle || car.lastAttacker) this.missions.carDestroyed();
    if (car === this.player.vehicle) this.killPlayer();
  }
  // any car's hard knock. Big ones hurt whoever is driving.
  onCrash(car, dv) {
    const mine = this.player.vehicle;
    if (mine && (car === mine || car.position.distanceTo(mine.position) < 7.5)) this.missions.carDamage(car, Math.min(300, (dv - 6) * 30));
    if (car === mine && dv > 13) this.hurtDriver((dv - 13) * 1.6);
    this.missionCrash?.(car, dv);
  }
  hurtDriver(dmg) { const pl = this.player; if (!pl.vehicle || pl.dead || dmg <= 0) return; this.damageActor(pl, dmg, null, null); }
  killPlayer(reason) {
    const pl = this.player;
    if (pl.dead) return;
    if (pl.vehicle) { const car = pl.vehicle; pl.vehicle = null; pl.collider.setEnabled(true); const p = car.position; pl.teleport(p.x + 2, p.y + 1, p.z); car.driver = null; }
    pl.dead = true; pl.health = 0;
    this.respawnT = this.missions.active ? 1.8 : 5; this.respawnKind = 'dead';
    if (!this.missions.active) this.hud.banner('YOU DIED', reason === 'drowned' ? 'You drowned.' : 'You were taken to the hospital.');
  }
  arrestPlayer() {
    const pl = this.player;
    if (pl.dead || this.respawnT > 0) return;
    pl.dead = true; this.respawnT = 4; this.respawnKind = 'arrest';
    if (!this.missions.active) this.hud.banner('ARRESTED', 'The police took your weapons.');
  }
  respawn() {
    if (this.missions.onPlayerDown(this.respawnKind)) return; // a mission shows its own failed screen
    this.toHospital();
  }
  toHospital() {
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
    if (pl.dead || pl.ragdoll > 0 || this.busy) { inp.takeWheel(); inp.takeClicks(); return; }
    const wheel = inp.takeWheel();
    if (this.noGuns) a.current = 'fists'; // some missions are fists only
    else { for (let i = 0; i < ORDER.length; i++) if (inp.pressed('Digit' + (i + 1))) a.select(ORDER[i]); if (wheel) a.cycle(wheel > 0 ? 1 : -1); }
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
    // swing at whoever is closest to where you're looking, turning to face them
    const pl = this.player, p = pl.position; let best = null, score = 9;
    pl.yaw = this.camYaw; pl.h.punch = 1;
    for (const act of this.actors()) {
      if (act === pl || act.dead) continue;
      const dx = act.h.x - p.x, dz = act.h.z - p.z, d = Math.hypot(dx, dz), off = Math.abs(angleDiff(this.camYaw, Math.atan2(dx, dz)));
      if (d < 2.3 && off < 1.25 && d + off < score) { score = d + off; best = act; }
    }
    if (!best) { Sound.play('whoosh', p); return; }
    const dir = new THREE.Vector3(best.h.x - p.x, 0, best.h.z - p.z), d = dir.length(); dir.normalize();
    pl.yaw = Math.atan2(dir.x, dir.z); if (d > 1.2 && pl.vel) pl.vel.set(dir.x * 4.5, 0, dir.z * 4.5); // a step in
    Sound.play('punch', p); this.fx.shake = Math.max(this.fx.shake, .12);
    this.fx.puff(best.h.x - dir.x * .25, best.h.y + 1.45, best.h.z - dir.z * .25);
    this.damageActor(best, WEAPONS.fists.dmg, pl, dir, 4);
    if (best.kind === 'ped' && !best.dead) best.flee = 8;
  }
  // true while the player shouldn't be in control (cutscenes, mission passed and failed screens)
  get busy() { return this.cut.active || this.locked || !!this.missions.result; }

  // ---------------------------------------------------------------- simulation
  step(dt) {
    const pl = this.player, inp = this.busy ? NO_INPUT : this.input;
    if (pl.vehicle) {
      const car = pl.vehicle;
      car.throttle = (inp.down('KeyW') || inp.down('ArrowUp') ? 1 : 0) - (inp.down('KeyS') || inp.down('ArrowDown') ? 1 : 0);
      car.steerInput = (inp.down('KeyA') || inp.down('ArrowLeft') ? 1 : 0) - (inp.down('KeyD') || inp.down('ArrowRight') ? 1 : 0);
      car.handbrake = inp.down('Space') || this.busy ? 1 : 0;
      if (car.isUpsideDown() && Math.abs(car.speed) < 1 && inp.pressed('KeyR')) {
        const p = car.position; car.body.setTranslation({ x: p.x, y: p.y + 1.5, z: p.z }, true);
        car.body.setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), car.yaw()), true);
        car.body.setLinvel({ x: 0, y: 0, z: 0 }, true); car.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
      const t = car.body.translation();
      pl.teleport(t.x, -50, t.z);
      if (t.y < -2) { this.enterExit(); this.killPlayer('drowned'); }
    }
    const h = pl.h; pl.a = pl.b || { x: h.x, y: h.y, z: h.z, yaw: h.yaw };
    if (pl.b) { h.x = pl.b.x; h.y = pl.b.y; h.z = pl.b.z; }
    pl.update(dt, inp, this.camYaw);
    pl.b = { x: h.x, y: h.y, z: h.z, yaw: h.yaw };
    if (Math.hypot(pl.a.x - pl.b.x, pl.a.z - pl.b.z) > 3) pl.a = pl.b;
    for (const c of this.traffic.cars) c.prePhysics(dt);
    this.physics.world.step();
    for (const c of this.traffic.cars) { c.postPhysics(); c.snapshot(); }
    // cars hitting the player on foot
    if (!pl.vehicle && !pl.dead) {
      const pp = pl.position;
      for (const c of this.traffic.cars) {
        const cp = c.pos; if (Math.abs(cp.x - pp.x) > 6 || Math.abs(cp.z - pp.z) > 6 || Math.abs(c.speed) < 5) continue;
        const f = c.forward(new THREE.Vector3());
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
    if (this.cut.active) { this.cut.apply(this.camera); this.fx.shake = 0; return; }
    if (!this.busy) rig.look(mx, my, this.time, this.player.aiming);
    if (this.fx.shake > 0) { rig.shake = Math.max(rig.shake, this.fx.shake); this.fx.shake = 0; }
    rig.update(dt || 0.016, this.time);
    this.camYaw = rig.yaw;
  }

  updateSun() {
    const f = this.focusPosition(), sun = this.sun, q = this.quality;
    if (!q.shadows) return;
    if (!q.liveShadows) {
      // cached city shadows: aim ahead of where we're looking, refresh only after moving a while
      const fw = this.rig.forward(new THREE.Vector3()).setY(0).normalize();
      f.addScaledVector(fw, 45);
      if (this.shadowAt && this.shadowAt.distanceTo(f) < 26) return;
      this.shadowAt = f.clone(); this.renderer.shadowMap.needsUpdate = true;
    }
    const s = this.shadowHalf * 2 / q.shadowSize;
    f.x = Math.round(f.x / s) * s; f.z = Math.round(f.z / s) * s; f.y = 0;
    sun.target.position.copy(f); sun.position.copy(f).addScaledVector(this.sunDir, 350);
  }
  // hold a smooth frame rate by nudging the render resolution
  adaptResolution(dt) {
    this.rtT = (this.rtT || 0) + dt; this.rtN = (this.rtN || 0) + 1;
    if (this.rtT < 1) return;
    const fps = this.rtN / this.rtT; this.rtT = 0; this.rtN = 0;
    if (document.hidden || !this.running || this.time < 5) return; // ignore loading hiccups
    let k = this.resScale;
    if (fps < 45) k = Math.max(this.quality.minScale, k - (fps < 30 ? .15 : .07));
    else if (fps > 57) { this.good = (this.good || 0) + 1; if (this.good > 1) { k = Math.min(1, k + .06); this.good = 0; } } else this.good = 0;
    if (fps < 57) this.good = 0;
    if (Math.abs(k - this.resScale) > .01) { this.resScale = k; this.renderer.setPixelRatio(this.basePR * k); this.post.resize(); }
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
    this.frames++; this.fpsT += dt; this.adaptResolution((t - (this.lastRaw || t)) / 1000); this.lastRaw = t;
    if (this.fpsT > 0.5) { this.fps = Math.round(this.frames / this.fpsT); this.frames = 0; this.fpsT = 0; }
    if (this.running && !this.paused) this.tick(dt);
    this.render(dt);
  }
  tick(dt) {
    this.time += dt;
    if (this.input.pressed('KeyF') && !this.busy) this.enterExit();
    this.handleWeapons(dt);
    this.acc += dt;
    let n = 0;
    while (this.acc >= 1 / 60 && n < 4) { this.step(1 / 60); this.acc -= 1 / 60; n++; this.input.hits.delete('Space'); this.input.hits.delete('KeyR'); }
    if (n >= 4) this.acc = 0;
    this.traffic.update(dt);
    this.peds.update(dt);
    this.police.update(dt);
    this.pickups.update(dt, this.time);
    this.people.update(dt); this.dialogue.update(dt); this.cut.update(dt); this.markers.update(dt, this.time); this.missions.update(dt);
    this.player.h.guard = this.player.arsenal.weapon.melee && this.people.hostileNear(this.player.h, 7);
    this.city.update(dt, this.camera.position);
    for (const c of this.traffic.cars) c.updateEffects(dt, this.time);
    this.fx.update(dt);
    if (this.respawnT > 0) { this.respawnT -= dt; if (this.respawnT <= 0) this.respawn(); }
    const mine = this.player.vehicle; if (mine && mine.fireT > 0 && !this.fireWarned) { this.fireWarned = true; this.hud.toast('The car is on fire. Get out!', 3500); } if (!mine) this.fireWarned = false;
  }
  render(dt) {
    // glide between physics ticks so motion is smooth at any refresh rate
    const a = clamp(this.acc * 60, 0, 1), pl = this.player, h = pl.h;
    if (pl.b && !pl.vehicle) { h.x = pl.a.x + (pl.b.x - pl.a.x) * a; h.y = pl.a.y + (pl.b.y - pl.a.y) * a; h.z = pl.a.z + (pl.b.z - pl.a.z) * a; h.yaw = pl.a.yaw + angleDiff(pl.a.yaw, pl.b.yaw) * a; }
    const cam = this.camera.position, blobs = this.blobs, bs = this.quality.liveShadows ? .7 : 1; // soft contact shadow, also where the sun doesn't reach
    this.wheels.begin(); this.blobs.begin();
    for (const c of this.traffic.cars) c.sync(a, this.wheels, blobs, cam);
    this.updateCamera(this.paused ? 0 : dt);
    h.aimPitch = this.rig.pitch;
    this.humans.update(this.paused ? 0 : dt, cam);
    for (const p of this.humans.list) if (p.visible && Math.hypot(p.x - cam.x, p.z - cam.z) < 50) { const w = (p.down > .5 ? 1.5 : .85) * bs; blobs.add(p.x, p.y + .03, p.z, 0, w, w); }
    this.wheels.end(); this.blobs.end();
    Sound.setListener(this.camera.position);
    this.updateEngineSound();
    this.updateSun();
    this.post.render(this.scene, this.camera);
    this.hud.update(dt);
    this.input.endFrame();
  }
}

function dist(b, p) { return Math.hypot((b.x0 + b.x1) / 2 - p.x, (b.z0 + b.z1) / 2 - p.z); }

export const game = window.__game = new Game();
