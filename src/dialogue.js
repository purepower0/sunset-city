import { CAST } from './people.js';

// Subtitles, one line at a time. If public/assets/voice/<id>.mp3 exists the line lasts as long as the recording,
// otherwise it's timed by length. Voices can be dropped in later with no code changes (vite.config.js lists them).
/* global __VOICES__ */
const VOICES = new Set(typeof __VOICES__ === 'undefined' ? [] : __VOICES__);
const BASE = import.meta.env.BASE_URL + 'assets/voice/';
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

export class Dialogue {
  constructor(game) { this.game = game; this.el = document.querySelector('#subs'); this.queue = []; this.cur = null; this.actors = {}; }
  get idle() { return !this.cur && !this.queue.length; }

  // lines: [{ who, text, id?, gap?, hold? }]. when: only plays while this is true (e.g. while in the car).
  play(lines, { when = null, onDone = null } = {}) {
    lines.forEach((l, i) => this.queue.push({ ...l, when, onDone: i === lines.length - 1 ? onDone : null }));
  }
  static time(text) { return Math.min(6.5, Math.max(1.35, 0.75 + text.length * 0.052)); }
  static length(lines) { return lines.reduce((t, l) => t + (l.hold ?? Dialogue.time(l.text)) + (l.gap ?? 0.28), 0); }

  clear() { this.stopVoice(); this.queue = []; this.cur = null; this.shown = false; this.speaker(null); this.hide(); }
  hide() { this.el.classList.remove('on'); }
  stopVoice() { if (this.voice) { this.voice.pause(); this.voice = null; } }
  pause(on) { if (this.voice) { if (on) this.voice.pause(); else this.voice.play().catch(() => {}); } }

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
      this.queue.shift(); this.cur = l; this.t = l.hold ?? Dialogue.time(l.text); this.wait = l.gap ?? 0.28; this.said = false;
    }
    const l = this.cur;
    if (l.when && !l.when()) { if (this.shown) { this.hide(); this.shown = false; this.pause(true); } return; }
    if (!this.said) {
      this.said = true;
      const c = CAST[l.who] || { name: l.who, color: '#ddd' };
      this.el.innerHTML = `<b style="color:${c.color}">${c.name}</b>${esc(l.text)}`;
      this.speaker(l.who);
      if (l.id && VOICES.has(l.id)) { const v = this.voice = new Audio(BASE + l.id + '.mp3'); v.onloadedmetadata = () => { if (this.voice === v) this.t = v.duration; }; v.play().catch(() => {}); }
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
