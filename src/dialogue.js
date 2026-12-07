import { CAST } from './people.js';
import { Sound } from './audio.js';
import { Music } from './music.js';
import { store } from './util.js';

// Subtitles, one line at a time. If public/assets/voice/<id>.mp3 exists the line lasts as long as the recording,
// otherwise it's timed by length. Voices can be dropped in later with no code changes (vite.config.js lists them).
/* global __VOICES__ */
const VOICES = typeof __VOICES__ === 'undefined' ? {} : __VOICES__; // id -> [seconds, gain]
const BASE = import.meta.env.BASE_URL + 'assets/voice/';
// voices go through a compressor so whispers and shouts both sit above the traffic
const cache = {}; let bus = null, vol = null;
function out() {
  const ctx = Sound.ctx; if (!ctx) return null;
  if (!bus) { bus = ctx.createDynamicsCompressor(); bus.threshold.value = -16; bus.ratio.value = 3; bus.attack.value = .004; bus.release.value = .18; vol = ctx.createGain(); vol.gain.value = store.get('vvoice', 1); bus.connect(vol); vol.connect(ctx.destination); }
  return bus;
}
function clip(id) {
  if (cache[id]) return cache[id];
  const a = new Audio(); a.preload = 'auto'; a.src = BASE + id + '.mp3';
  return (cache[id] = a);
}
export function setVoiceVolume(v) { store.set('vvoice', v); if (vol) vol.gain.value = v; }
// fetch a mission's recordings ahead of time, so no line starts late
export function preloadVoices(mission) { for (const id in VOICES) if (id.startsWith(mission + '/')) clip(id); }
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

export class Dialogue {
  constructor(game) { this.game = game; this.el = document.querySelector('#subs'); this.queue = []; this.cur = null; this.actors = {}; }
  get idle() { return !this.cur && !this.queue.length; }

  // lines: [{ who, text, id?, gap?, hold? }]. when: only plays while this is true (e.g. while in the car).
  play(lines, { when = null, onDone = null } = {}) {
    lines.forEach((l, i) => this.queue.push({ ...l, when, onDone: i === lines.length - 1 ? onDone : null }));
  }
  // how long a line lasts: its recording, or a reading-speed guess
  static lineTime(l) { const v = VOICES[l.id]; return l.hold ?? (v && v[0] ? v[0] : Dialogue.time(l.text)); }
  static time(text) { return Math.min(6.5, Math.max(1.35, 0.75 + text.length * 0.052)); }
  static length(lines) { return lines.reduce((t, l) => t + Dialogue.lineTime(l) + (l.gap ?? 0.28), 0); }

  clear() { this.stopVoice(); this.queue = []; this.cur = null; this.shown = false; this.speaker(null); this.hide(); }
  hide() { this.el.classList.remove('on'); }
  stopVoice() { if (this.voice) { this.voice.pause(); this.voice = null; Music.duck(false); } }
  // play a recording, if there is one
  speak(id) {
    this.stopVoice(); if (!id || !VOICES[id]) return;
    const a = this.voice = clip(id), bus = out();
    if (bus && !a.wired) { const g = Sound.ctx.createGain(); g.gain.value = VOICES[id][1]; Sound.ctx.createMediaElementSource(a).connect(g); g.connect(bus); a.wired = true; }
    a.currentTime = 0; Music.duck(true); a.play().catch(() => {});
  }
  pause(on) { const v = this.voice; if (v) { if (on) v.pause(); else if (!v.ended) v.play().catch(() => {}); } }

  // the person talking gestures; everyone else in the scene looks at them
  speaker(who) {
    const a = who && this.actors[who];
    for (const [k, p] of Object.entries(this.actors)) {
      p.h.talk = k === who && !p.h.anim;
      if (p.h.lookLock) continue;
      p.h.look = a ? (p === a ? (this.lastSpeaker && this.lastSpeaker !== a ? at(this.lastSpeaker.h) : p.h.look) : at(a.h)) : p.h.look;
    }
    if (a) this.lastSpeaker = a;
  }

  update(dt) {
    if (!this.cur) {
      if (!this.queue.length) return;
      const l = this.queue[0];
      if (l.when && !l.when()) return;
      this.queue.shift(); this.cur = l; this.t = Dialogue.lineTime(l); this.wait = l.gap ?? 0.28; this.said = false;
    }
    const l = this.cur;
    if (l.when && !l.when()) { if (this.shown) { this.hide(); this.shown = false; this.pause(true); } return; }
    if (!this.said) {
      this.said = true;
      const c = CAST[l.who] || { name: l.who, color: '#ddd' };
      this.el.innerHTML = `<b style="color:${c.color}">${c.name}</b>${esc(l.text)}`;
      this.speaker(l.who);
      this.speak(l.id);
    }
    if (!this.shown) { this.el.classList.add('on'); this.shown = true; if (this.voice?.paused) this.pause(false); }
    this.t -= dt;
    if (this.t > 0) return;
    if (this.t > -this.wait) { if (this.wait > .5 || !this.queue.length) { this.hide(); this.shown = false; } this.speaker(null); return; }
    this.stopVoice(); this.cur = null;
    if (!this.queue.length) { this.hide(); this.shown = false; }
    l.onDone?.();
  }
}
function at(h) { return { get x() { return h.x; }, get z() { return h.z; }, get y() { return h.y + 1.6 * h.scale; } }; }
