import * as THREE from 'three';
import { Dialogue } from './dialogue.js';

// Cutscenes: a list of camera shots. Each shot glides from `at` to `to` while looking at `look` (to `lookTo`),
// and lasts as long as its lines (or `dur`). Hold Space to skip.
const ease = { lin: (t) => t, io: (t) => t * t * (3 - 2 * t), out: (t) => 1 - (1 - t) ** 3 };
const $ = (q) => document.querySelector(q);
const _l = new THREE.Vector3(), _m = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0);
const V = (a) => (typeof a === 'function' ? a() : a);

export class Cutscene {
  constructor(game) {
    this.game = game; this.active = false; this.hold = false; this.black = 0; this.blackTo = 0; this.blackRate = 2; this.skipT = 0;
    this.blackEl = $('#black'); this.skipEl = $('#skip'); this.skipBar = $('#skip i'); this.pos = new THREE.Vector3(); this.look = new THREE.Vector3();
  }
  // shots: [{ at, to?, look, lookTo?, fov?, fovTo?, lines?, dur?, pad?, ease?, shake?, start?(), end?(), fade? }]
  play(shots, { onEnd = null, keep = false } = {}) {
    this.shots = shots; this.i = -1; this.onEnd = onEnd; this.keep = keep; this.active = true; this.hold = false; this.skipT = 0; this.armed = false; this.skipEl.style.visibility = '';
    document.body.classList.add('cine'); this.game.humans.cine = true;
    this.next();
  }
  next() {
    this.shots[this.i]?.end?.();
    this.i++;
    const s = this.shots[this.i];
    if (!s) { this.finish(); return; }
    this.t = 0; this.cues = [...(s.cues || [])];
    s.start?.();
    if (s.lines) { this.game.dialogue.play(s.lines); this.len = Math.max(s.dur || 0, (s.lead || 0) + Dialogue.length(s.lines) + (s.pad ?? 0)); }
    else this.len = s.dur || 3;
    this.seed = this.i * 7.3;
  }
  finish() {
    this.skipEl.style.visibility = 'hidden';
    if (this.keep) { this.hold = true; this.i = this.shots.length - 1; } else this.close();
    const f = this.onEnd; this.onEnd = null; f?.();
  }
  // skipping still runs every shot's setup, so the world ends up where it should
  skip() {
    this.game.dialogue.clear(); $('#mtitle').classList.remove('on');
    const from = this.i; this.shots[from]?.end?.();
    for (let k = from + 1; k < this.shots.length; k++) { this.shots[k].start?.(); this.shots[k].end?.(); }
    this.i = this.shots.length - 1; this.t = this.len = this.shots[this.i].dur || 4;
    this.game.dialogue.clear();
    this.finish();
  }
  close() { this.active = false; this.hold = false; this.game.humans.cine = false; document.body.classList.remove('cine'); this.skipEl.style.visibility = ''; }
  stop() { this.onEnd = null; if (this.active) this.close(); }

  fade(to, secs = .5) { this.blackTo = to; this.blackRate = 1 / Math.max(.01, secs); if (secs <= 0.01) this.setBlack(to); }
  setBlack(v) { this.black = this.blackTo = v; this.blackEl.style.opacity = v; }

  update(dt) {
    if (this.black !== this.blackTo) { const d = this.blackTo - this.black, st = this.blackRate * dt; this.black = Math.abs(d) <= st ? this.blackTo : this.black + Math.sign(d) * st; this.blackEl.style.opacity = this.black; }
    if (!this.active) return;
    this.t += dt;
    if (this.hold) return;
    while (this.cues.length && this.t >= this.cues[0][0]) this.cues.shift()[1]();
    if (!this.game.input.down('Space')) this.armed = true; // a Space still held from before doesn't count
    const held = this.armed && this.game.input.down('Space');
    this.skipT = held ? this.skipT + dt : 0;
    this.skipBar.style.transform = `scaleX(${Math.min(1, this.skipT / .7)})`;
    if (this.skipT > .7) { this.skipT = 0; this.armed = false; this.skip(); return; }
    if (this.t >= this.len && (!this.shots[this.i].lines || this.game.dialogue.idle)) this.next();
  }
  apply(cam) {
    const s = this.shots[Math.max(0, Math.min(this.i, this.shots.length - 1))]; if (!s) return;
    const k = (ease[s.ease || 'io'])(Math.min(1, this.t / Math.max(.1, s.glide || this.len)));
    const A = V(s.at), B = V(s.to) || A, L = V(s.look), M = V(s.lookTo) || L, mix = (a, b, i) => a[i] + (b[i] - a[i]) * k;
    this.pos.set(mix(A, B, 0), mix(A, B, 1), mix(A, B, 2)); _l.set(mix(L, M, 0), mix(L, M, 1), mix(L, M, 2));
    // a breath of handheld movement
    const t = this.game.time + this.seed, h = (s.hand ?? 1) * .012 * this.pos.distanceTo(_l) * .25;
    _l.x += (Math.sin(t * .9) + Math.sin(t * 1.7 + 2) * .5) * h; _l.y += (Math.sin(t * 1.1 + 1) + Math.sin(t * 2.3) * .4) * h * .8;
    cam.position.copy(this.pos); _m.lookAt(cam.position, _l, _up); cam.quaternion.setFromRotationMatrix(_m);
    const f = s.fov || 38, fov = f + ((s.fovTo || f) - f) * k; if (Math.abs(cam.fov - fov) > .01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }
}
