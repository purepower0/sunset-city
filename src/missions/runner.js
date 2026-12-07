import * as THREE from 'three';
import { Vehicle } from '../vehicle.js';
import { Person } from '../people.js';
import { Music, DROP } from '../music.js';
import { Sound } from '../audio.js';
import { title } from '../lettering.js';
import { preloadVoices } from '../dialogue.js';
import { store } from '../util.js';
import M01 from './m01.js';

// Runs the story. A mission is a list of steps: { id, checkpoint?, start(m), update(m, dt), done(m), fail(m), end(m) }.
// `m` is the Run below: everything spawned through it is removed when the mission ends, however it ends.
const DEFS = [M01];
const $ = (q) => document.querySelector(q);
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');

class Run {
  constructor(missions, def) { this.ms = missions; this.game = missions.game; this.def = def; this.people = {}; this.cars = []; this.objs = []; this.marks = []; this.timers = []; this.data = {}; this.cost = 0; this.t = 0; }
  // ---- spawning
  person(id, who, x, z, yaw, o) { this.drop(id); const p = this.people[id] = this.game.people.add(new Person(this.game, who, x, z, yaw, o)); return p; }
  drop(id) { const p = this.people[id]; if (p) { this.game.people.remove(p); delete this.people[id]; } }
  car(type, x, z, yaw, color, o = {}) { const c = new Vehicle(this.game, x, o.y ?? 0.9, z, yaw, color, { type }); c.keep = true; c.handbrake = 1; this.game.traffic.add(c); this.cars.push(c); return c; }
  own(car) { this.cars.push(car); return car; }
  prop(obj, x, y, z, yaw = 0) { obj.position.set(x, y, z); obj.rotation.y = yaw; this.game.scene.add(obj); this.objs.push(obj); return obj; }
  mark(o) { const k = this.game.markers.add(o); this.marks.push(k); return k; }
  unmark(k) { if (k) { this.game.markers.remove(k); this.marks = this.marks.filter((x) => x !== k); } }
  // ---- telling the player things
  objective(text, target = null) { this.game.hud.objective(text, target); }
  say(lines, o) { this.game.dialogue.play(lines, o); }
  after(secs, fn) { this.timers.push({ t: secs, fn }); }
  // the street is kept clear of parked and passing cars around a spot
  clearCars(x, z, r) { const tr = this.game.traffic; for (const c of [...tr.cars]) { if (c.keep || c === this.game.player.vehicle) continue; const p = c.position; if (Math.hypot(p.x - x, p.z - z) < r) tr.remove(c); } }
  clearPeds(x, z, r) { const ps = this.game.peds; for (const p of [...ps.list]) if (Math.hypot(p.h.x - x, p.h.z - z) < r) ps.remove(p); }
  player(x, z, yaw) {
    const g = this.game, pl = g.player;
    g.leaveCar(); pl.teleport(x, g.city.heightAt(x, z) + 1.0, z); pl.yaw = yaw; pl.h.yaw = yaw; pl.h.x = x; pl.h.z = z; pl.a = pl.b = null; if (pl.vel) pl.vel.set(0, 0, 0);
    g.rig.yaw = yaw; g.rig.pitch = .14; g.rig.snapTo(new THREE.Vector3(x, 1.7, z)); g.camYaw = yaw;
  }
  update(dt) { this.t += dt; for (const k of [...this.timers]) { k.t -= dt; if (k.t <= 0) { this.timers.splice(this.timers.indexOf(k), 1); k.fn(); } } }
  cleanup() {
    const g = this.game;
    for (const id of Object.keys(this.people)) this.drop(id);
    if (g.player.vehicle && this.cars.includes(g.player.vehicle)) g.leaveCar();
    for (const c of this.cars) if (g.traffic.cars.includes(c)) g.traffic.remove(c);
    for (const o of this.objs) { g.scene.remove(o); o.userData.dispose?.(); }
    for (const k of this.marks) g.markers.remove(k);
    this.cars = []; this.objs = []; this.marks = []; this.timers = [];
    g.dialogue.clear(); g.dialogue.actors = {}; g.hud.objective(null); g.hud.bar(null); this.def.cleanup?.(this);
  }
}

export class Missions {
  constructor(game) {
    this.game = game; this.run = null; this.result = null; this.start0 = null;
    this.save = { v: 1, done: [], wrecked: 0, ...store.get('story', {}) };
    this.el = $('#result'); this.titleEl = $('#mtitle');
  }
  get active() { return !!this.run; }
  persist() { store.set('story', this.save); }
  isDone(def) { return this.save.done.includes(def.n); }

  // called once when the player enters the game: a new game goes straight into mission 1
  begin() {
    // the graphics were changed mid-mission: carry on from the checkpoint
    const cp = JSON.parse(sessionStorage.getItem('sc_cp') || 'null'), d = cp && DEFS.find((x) => x.n === cp[0]); sessionStorage.removeItem('sc_cp');
    if (d) { this.start(d, cp[1]); if (cp[1]) this.game.cut.fade(0, .6); return; }
    const next = DEFS.find((d) => !this.isDone(d)); if (next && next.auto && !this.save.skip) this.start(next); else { this.game.cut.setBlack(1); this.game.cut.fade(0, 1.2); this.offer(); }
  }

  // a start marker for the next mission, when none is running
  offer() {
    const d = DEFS.find((x) => !this.isDone(x)); if (this.start0) { this.game.markers.remove(this.start0); this.start0 = null; }
    if (d && !this.run) { this.start0 = this.game.markers.add({ x: d.at[0], z: d.at[1], r: 1.8 }); this.next = d; } else this.next = null;
  }
  start(def, step = 0) {
    const g = this.game;
    if (this.run) this.finishRun();
    if (this.start0) { g.markers.remove(this.start0); this.start0 = null; }
    this.hideResult();
    this.run = new Run(this, def); this.cp = step; preloadVoices('m' + String(def.n).padStart(2, '0'));
    this.prepare(); g.police.reset(); g.police.off = !def.police;
    def.begin?.(this.run);
    this.go(step, step > 0);
    g.updateMissionMenu();
  }
  // the player is put back on their feet for a start or retry
  prepare() { const g = this.game, pl = g.player; g.respawnT = 0; pl.dead = false; pl.health = 100; pl.ragdoll = 0; pl.getUpT = 0; pl.h.down = 0; pl.kick.set(0, 0, 0); g.hud.banner(null); g.locked = false; }
  go(i, retry = false) {
    const r = this.run, s = r.def.steps[i]; this.i = i; r.retry = retry;
    if (!s) { this.pass(); return; }
    if (s.checkpoint) this.cp = i;
    s.start?.(r);
  }
  advance() { const r = this.run; r.def.steps[this.i].end?.(r); this.go(this.i + 1); }

  update(dt) {
    const g = this.game, r = this.run;
    if (this.result) { this.updateResult(dt); return; }
    if (!r) {
      const m = this.start0, pl = g.player;
      if (m && !pl.vehicle && !pl.dead && g.markers.inside(m, pl.position)) { g.hud.prompt = `E: start "${this.next.name}"`; if (g.input.pressed('KeyE')) { const d = this.next; this.fadeThen(() => this.start(d)); } }
      return;
    }
    r.update(dt);
    const s = r.def.steps[this.i];
    s.update?.(r, dt);
    if (!this.run || this.run !== r || r.def.steps[this.i] !== s) return; // the update moved us on
    if (g.player.dead) return; // handled when the body hits the ground
    const why = s.fail?.(r); if (why) { this.fail(why); return; }
    if (s.done?.(r)) this.advance();
  }
  fadeThen(fn) { if (this.fading) return; this.fading = true; this.game.locked = true; this.game.cut.fade(1, .45); setTimeout(() => { this.fading = false; fn(); }, 520); }

  // ---------------------------------------------------------------- damage estimate
  carDamage(car, points) { if (this.run && points > 0) this.run.cost += Math.min(points, 1000) * 60; void car; }
  carDestroyed() { if (this.run) this.run.cost += 25000; }
  pedHurt() { if (this.run) this.run.cost += 8000; }

  // ---------------------------------------------------------------- passing and failing
  showTitle(def) { this.titleEl.innerHTML = `<div>${title(def.name)}</div>`; this.titleEl.classList.remove('on'); void this.titleEl.offsetWidth; this.titleEl.classList.add('on'); }
  pass() {
    const r = this.run, g = this.game, cost = Math.round(r.cost / 100) * 100;
    g.locked = true; g.dialogue.clear(); g.hud.objective(null); g.hud.bar(null);
    if (!this.save.done.includes(r.def.n)) this.save.done.push(r.def.n);
    this.save.wrecked += cost; this.save.skip = false; this.persist();
    Music.play({ from: DROP, vol: .75, fade: .05, length: 4.5 });
    this.el.className = 'pass';
    this.el.innerHTML = `<div class="r-title">${title('Mission passed')}</div><div class="r-sub">${r.def.name}</div>
      <div class="r-est"><label>Andrew's estimate</label><div class="r-num">${title(money(0))}</div>${r.def.quote ? `<p class="r-quote">${r.def.quote}</p>` : ''}</div>
      <div class="r-keys"><span><kbd>Enter</kbd>Continue</span></div>`;
    this.result = { kind: 'pass', t: 0, cost, shown: -1 };
  }
  fail(why) {
    if (!this.run || this.result) return;
    const g = this.game;
    g.locked = true; g.dialogue.clear(); g.hud.bar(null); g.hud.objective(null); Music.stop(.6); Sound.play('fail');
    this.el.className = 'fail';
    this.el.innerHTML = `<div class="r-title">${title('Mission failed')}</div><div class="r-sub">${why}</div><div class="r-keys"><span><kbd>Enter</kbd>Try again</span><span><kbd>Backspace</kbd>Quit mission</span></div>`;
    this.result = { kind: 'fail', t: 0 };
  }
  // the player died or was arrested; returns true if the mission deals with it instead of the hospital
  onPlayerDown(kind) { if (!this.run) return false; if (!this.result) this.fail(kind === 'arrest' ? 'You were arrested.' : 'You died.'); return true; }

  updateResult(dt) {
    const R = this.result, inp = this.game.input; R.t += dt;
    if (R.kind === 'pass') {
      if (R.t > 2.2 && !R.said) { R.said = true; this.game.dialogue.speak(this.run.def.quoteId); }
      const k = Math.min(1, Math.max(0, (R.t - 1) / 1.3)), n = Math.round(R.cost * (1 - (1 - k) ** 3) / 100) * 100;
      if (n !== R.shown) { R.shown = n; this.el.querySelector('.r-num').innerHTML = title(money(n)); }
    }
    if (R.t < .8 || R.busy) return;
    if (inp.pressed('Enter') || inp.pressed('NumpadEnter')) { R.busy = true; this.fadeThen(() => (R.kind === 'pass' ? this.leave() : this.retry())); }
    else if (R.kind === 'fail' && inp.pressed('Backspace')) { R.busy = true; this.fadeThen(() => this.quit()); }
  }
  hideResult() { this.result = null; this.el.className = 'hidden'; this.el.innerHTML = ''; }
  finishRun() { const r = this.run; r.cleanup(); this.run = null; this.hideResult(); this.game.cut.stop(); this.game.police.off = false; this.game.locked = false; this.game.updateMissionMenu(); return r; }

  retry() { const def = this.run.def, cp = this.cp; this.finishRun(); this.run = new Run(this, def); this.prepare(); this.game.police.reset(); this.game.police.off = !def.police; def.begin?.(this.run); this.go(cp, true); this.game.updateMissionMenu(); this.game.cut.fade(0, .5); }
  // after the passed screen: tidy up and drop the player back in the city
  leave() { const r = this.finishRun(), to = r.def.after; this.prepare(); if (to) r.player(...to); this.game.cut.setBlack(1); this.game.cut.fade(0, 1); this.offer(); r.def.left?.(this.game); }
  quit() {
    const g = this.game, r = this.finishRun(), was = g.player.dead; this.prepare(); Music.stop(.4);
    if (was) { g.respawnKind = 'dead'; g.toHospital(); } else if (r.def.quitAt) r.player(...r.def.quitAt);
    this.save.skip = true; this.persist(); // they chose to leave: don't force it on them next time
    g.cut.setBlack(1); g.cut.fade(0, .8); this.offer(); g.hud.toast('Mission quit. Its marker is on your map.', 4000);
  }
  replay(n = 1) { const d = DEFS.find((x) => x.n === n); if (d) this.fadeThen(() => this.start(d)); }
}
