import { Sound } from './audio.js';
import { store } from './util.js';

// The main theme inside the game: streamed, faded and optionally muffled (for quiet scenes).
const SRC = import.meta.env.BASE_URL + 'assets/music/theme.m4a';
export const DROP = 33.5, LOOP_END = 33.5 + 2.8235 * 39;
let el = null, gain = null, low = null, loop = null, level = 0;

function setup() {
  if (gain) return true;
  const ctx = Sound.ctx; if (!ctx) return false;
  el = new Audio(); el.preload = 'auto'; el.src = SRC;
  low = ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 20000;
  gain = ctx.createGain(); gain.gain.value = 0;
  ctx.createMediaElementSource(el).connect(low); low.connect(gain); gain.connect(ctx.destination);
  el.addEventListener('timeupdate', () => { if (loop && el.currentTime >= loop[1]) el.currentTime = loop[0] + (el.currentTime - loop[1]); });
  return true;
}
const ramp = (to, t) => { const now = Sound.ctx.currentTime; gain.gain.cancelScheduledValues(now); gain.gain.setTargetAtTime(to, now, Math.max(.02, t / 3)); };

export const Music = {
  volume: store.get('vmusic', 0.8), dip: 1,
  // from: seconds into the track; level 0..1; loop: [from, to]; muffle: cutoff in Hz; length: stop after this long
  play({ from = 0, vol = 1, loop: lp = null, muffle = 20000, fade = 1, length = 0 } = {}) {
    if (!setup()) return;
    loop = lp; level = vol;
    clearTimeout(this.t);
    el.currentTime = from; low.frequency.value = muffle; ramp(level * this.volume * this.dip, fade);
    el.play().catch(() => {});
    if (length) this.t = setTimeout(() => this.stop(1.2), length * 1000);
  },
  // dip under someone talking
  duck(on) { const k = on ? .5 : 1; if (k === this.dip) return; this.dip = k; if (gain && level) ramp(level * this.volume * k, on ? .35 : 1.2); },
  stop(fade = 1) { if (!gain || !level) return; level = 0; clearTimeout(this.t); ramp(0, fade); this.t = setTimeout(() => { if (!level) el.pause(); }, fade * 1500); },
  setVolume(v) { this.volume = v; store.set('vmusic', v); if (gain) ramp(level * v * this.dip, .1); },
  pause(on) { if (!gain) return; if (on) el.pause(); else if (level) el.play().catch(() => {}); },
};
