import * as THREE from 'three';
import { createPhysics } from './physics.js';
import { loadAll, assets } from './assets.js';
import { City, P, CURB, N, districtOf } from './city.js';
import { Vehicle } from './vehicle.js';
import { HumanRenderer } from './humans.js';
import { Player } from './player.js';
import { Traffic } from './traffic.js';
import { Peds } from './peds.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { loadQuality, saveQuality, PRESETS } from './quality.js';
import { clamp, damp, angleDiff } from './util.js';

const $ = (q) => document.querySelector(q);
const DISTRICT_NAMES = { downtown: 'Downtown', midtown: 'Midtown', residential: 'Palm Heights', beach: 'Sunset Beach' };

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
    this.scene.environmentIntensity = 0.85;
    this.scene.background = assets.sky;
    this.scene.backgroundIntensity = 0.9;
    this.scene.fog = new THREE.FogExp2(0xbfd0de, 1.38 / q.far); // ~85% haze at the draw distance
    const sun = this.sun = new THREE.DirectionalLight(0xfff1dd, 2.6);
    this.sunDir = new THREE.Vector3(0.45, 0.75, 0.35).normalize();
    sun.castShadow = q.shadows;
    if (q.shadows) {
      sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      const s = q.shadowSize >= 2048 ? 75 : 55;
      Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 500 });
      sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
    }
    this.scene.add(sun, sun.target);

    this.city = new City(this.scene, this.physics, q);
    this.humans = new HumanRenderer(this.scene);
    this.input = new Input(canvas);
    this.hud = new Hud(this);

    // start on a midtown sidewalk with a car parked at the curb
    const bx = 4, bz = 6;
    this.spawnPoint = new THREE.Vector3(bx * P + 7 + 2, 1.2, bz * P + 30);
    this.player = new Player(this, this.spawnPoint.x, this.spawnPoint.z);
    this.player.yaw = -Math.PI / 2;
    this.traffic = new Traffic(this);
    this.peds = new Peds(this);
    const parked = new Vehicle(this, bx * P + 5.3, 0.9, bz * P + 36, Math.PI / 2, 0x7a1414);
    this.traffic.add(parked);
    this.camYaw = -Math.PI / 2 - 0.5; this.camPitch = 0.2; this.camDist = 4.6; this.lastMouse = 0;
    this.camPos = new THREE.Vector3().copy(this.spawnPoint).add(new THREE.Vector3(-5, 2, 0));
    this.acc = 0; this.time = 0;
    this.fps = 60; this.fpsT = 0; this.frames = 0;
    this.setupMenu();
    $('#loading').classList.add('hidden');
    $('#start').classList.remove('hidden');
    $('#start-btn').onclick = () => { $('#start').classList.add('hidden'); canvas.requestPointerLock?.(); this.running = true; };
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  focusPosition() { return this.player.vehicle ? this.player.vehicle.position.clone() : this.player.position; }

  setupMenu() {
    const sel = $('#quality');
    sel.innerHTML = Object.entries(PRESETS).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('');
    sel.value = this.quality.id;
    sel.onchange = () => { saveQuality(sel.value); $('#q-note').textContent = 'Reloading to apply…'; setTimeout(() => location.reload(), 300); };
    $('#resume').onclick = () => this.togglePause(false);
    addEventListener('keydown', (e) => { if (e.code === 'Escape' || e.code === 'KeyP') { if (this.running) this.togglePause(); } });
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && this.running && !this.paused && !this.skipPauseOnUnlock) this.togglePause(true); });
  }
  togglePause(force) {
    this.paused = force ?? !this.paused;
    $('#menu').classList.toggle('hidden', !this.paused);
    this.input.noLock = this.paused;
    if (!this.paused) $('#game').requestPointerLock?.();
  }

  enterExit() {
    const pl = this.player;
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
    for (const c of this.traffic.cars) { const d = c.position.distanceTo(pp); if (d < bd) { bd = d; best = c; } }
    if (!best) return;
    if (best.driver === 'ai') this.hud.toast('You pulled the driver out.');
    best.driver = 'player'; best.ai = null; best.handbrake = 0;
    pl.vehicle = best;
    pl.collider.setEnabled(false);
    this.lastMouse = -10;
  }
  blocked(v) {
    const { R, world } = this.physics;
    let hit = false;
    world.intersectionsWithShape({ x: v.x, y: v.y + 0.9, z: v.z }, { x: 0, y: 0, z: 0, w: 1 }, new R.Capsule(0.5, 0.32), () => { hit = true; return false; });
    return hit;
  }

  onPedHit(p, car) {
    if (car === this.player.vehicle) this.hud.toast('Pedestrian down!', 1200);
  }

  step(dt) {
    const pl = this.player, inp = this.input;
    // player driving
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
      if (t.y < -2) { this.hud.toast('Your car sank. Swim back next time.'); this.enterExit(); pl.respawn(); }
    }
    pl.update(dt, inp, this.camYaw);
    for (const c of this.traffic.cars) c.prePhysics(dt);
    this.physics.world.step();
    // AI cars hitting the player on foot
    if (!pl.vehicle) {
      const pp = pl.position;
      for (const c of this.traffic.cars) {
        if (Math.abs(c.speed) < 5) continue;
        const cp = c.position, f = c.forward(new THREE.Vector3());
        const dx = pp.x - cp.x, dz = pp.z - cp.z;
        if (Math.abs(dx * f.x + dz * f.z) < 2.7 && Math.abs(dx * f.z - dz * f.x) < 1.3 && Math.abs(pp.y - cp.y) < 2) {
          const v = c.body.linvel(); pl.knockDown(v.x * 0.8, v.z * 0.8);
        }
      }
    }
  }

  updateCamera(dt) {
    const [mx, my] = this.input.takeMouse();
    if (mx || my) this.lastMouse = this.time;
    this.camYaw -= mx * 0.0025;
    this.camPitch = clamp(this.camPitch + my * 0.0022, -0.35, 1.2);
    const pl = this.player, cam = this.camera;
    let target, dist, height;
    if (pl.vehicle) {
      const car = pl.vehicle, p = car.position, f = car.forward(new THREE.Vector3());
      // chase cam: swing behind the car unless the player looked around recently
      const v = car.body.linvel();
      const sp = Math.hypot(v.x, v.z);
      const behind = sp > 3 && car.speed < -1 ? Math.atan2(-f.x, -f.z) : Math.atan2(f.x, f.z);
      if (this.time - this.lastMouse > 1.6) {
        this.camYaw += angleDiff(this.camYaw, behind) * Math.min(1, dt * 3.2);
        this.camPitch = damp(this.camPitch, 0.2, 2, dt);
      }
      target = p.clone().add(new THREE.Vector3(0, 1.4, 0));
      dist = 7.2 + clamp(sp / 40, 0, 1) * 2; height = 1.1;
      cam.fov = damp(cam.fov, 65 + clamp(sp / 45, 0, 1) * 14, 3, dt);
    } else {
      const p = pl.position;
      target = p.add(new THREE.Vector3(0, 0.75, 0));
      dist = this.camDist; height = 0.25;
      cam.fov = damp(cam.fov, 62, 3, dt);
    }
    cam.updateProjectionMatrix();
    const dir = new THREE.Vector3(Math.sin(this.camYaw) * Math.cos(this.camPitch), Math.sin(this.camPitch), Math.cos(this.camYaw) * Math.cos(this.camPitch));
    let want = target.clone().addScaledVector(dir, -dist).add(new THREE.Vector3(0, height, 0));
    // keep the camera out of walls
    const { R, world } = this.physics;
    const to = want.clone().sub(target), len = to.length();
    const hit = world.castRay(new R.Ray(target, to.clone().normalize()), len, true, undefined, undefined, undefined, pl.vehicle ? pl.vehicle.body : pl.body);
    if (hit && hit.timeOfImpact < len) want = target.clone().addScaledVector(to.normalize(), Math.max(0.6, hit.timeOfImpact - 0.3));
    this.camPos.lerp(want, 1 - Math.exp(-(pl.vehicle ? 14 : 20) * dt));
    cam.position.copy(this.camPos);
    cam.lookAt(target);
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
    sun.position.copy(f).addScaledVector(this.sunDir, 200);
  }

  frame(t) {
    requestAnimationFrame((tt) => this.frame(tt));
    const dt = Math.min(0.1, (t - this.last) / 1000); this.last = t;
    this.frames++; this.fpsT += dt;
    if (this.fpsT > 0.5) { this.fps = Math.round(this.frames / this.fpsT); this.frames = 0; this.fpsT = 0; }
    if (this.running && !this.paused) {
      this.time += dt;
      if (this.input.pressed('KeyF') || this.input.pressed('KeyE')) this.enterExit();
      this.acc += dt;
      let n = 0;
      while (this.acc >= 1 / 60 && n < 4) { this.step(1 / 60); this.acc -= 1 / 60; n++; this.input.hits.delete('Space'); this.input.hits.delete('KeyR'); }
      if (n >= 4) this.acc = 0;
      this.traffic.update(dt);
      this.peds.update(dt);
      this.city.update(dt, this.camera.position);
    }
    for (const c of this.traffic.cars) c.sync();
    this.humans.update();
    this.updateCamera(this.paused ? 0 : dt);
    this.updateSun();
    this.renderer.render(this.scene, this.camera);
    this.hud.update(dt);
    this.input.endFrame();
  }
}

const game = new Game();
window.__game = game;
game.init().catch((e) => { console.error(e); $('#load-text').textContent = 'Failed to load: ' + e.message; });
