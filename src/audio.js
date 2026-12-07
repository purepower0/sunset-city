import { store } from './util.js';

// Synthesized sound: no audio files to download. Positional volume by distance to the listener.
let ctx = null, master = null, noiseBuf = null;
const listener = { x: 0, y: 0, z: 0 };

function init() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.5 * store.get('vsfx', 1);
    const comp = ctx.createDynamicsCompressor(); master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch { ctx = null; }
}
addEventListener('pointerdown', init); addEventListener('keydown', init);

function vol(pos, range = 120) {
  if (!pos) return 1;
  const d = Math.hypot(pos.x - listener.x, pos.y - listener.y, pos.z - listener.z);
  return Math.max(0, 1 - d / range) ** 1.6;
}
function noise(dur, v, f0, f1, type = 'lowpass', q = 0.7) {
  const t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
function tone(type, f0, f1, dur, v) {
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

export const Sound = {
  muted: false,
  setListener(p) { listener.x = p.x; listener.y = p.y; listener.z = p.z; },
  play(name, pos) {
    if (!ctx || this.muted) return;
    const k = vol(pos, name === 'explosion' ? 400 : name.startsWith('gun') ? 250 : 80);
    if (k <= 0.01) return;
    switch (name) {
      case 'gun_pistol': noise(0.18, 0.9 * k, 3500, 200); tone('square', 160, 50, 0.08, 0.25 * k); break;
      case 'gun_smg': noise(0.1, 0.7 * k, 4000, 300); tone('square', 200, 70, 0.05, 0.18 * k); break;
      case 'gun_shotgun': noise(0.4, 1.2 * k, 2500, 80); tone('sine', 110, 35, 0.25, 0.5 * k); break;
      case 'gun_rifle': noise(0.22, 1.0 * k, 5000, 180); tone('sawtooth', 220, 50, 0.07, 0.25 * k); break;
      case 'punch': noise(0.08, 0.6 * k, 900, 200); break;
      case 'whoosh': noise(0.14, 0.22 * k, 1400, 500, 'bandpass', 1.2); break;
      case 'thud': noise(0.16, 0.8 * k, 500, 90); tone('sine', 95, 45, 0.16, 0.5 * k); break;
      case 'slide': noise(0.22, 0.4 * k, 700, 160, 'lowpass', 1.5); tone('triangle', 130, 70, 0.1, 0.25 * k); break;
      case 'door': noise(0.12, 0.7 * k, 900, 140); tone('sine', 120, 60, 0.12, 0.35 * k); break;
      case 'bell': for (const [f, v, d] of [[311, .16, 3.4], [623, .1, 2.6], [747, .07, 2], [933, .05, 1.5], [1245, .03, 1]]) tone('sine', f, f * .998, d, v); break;
      case 'screech': noise(0.75, 0.5, 2600, 1900, 'bandpass', 9); noise(0.7, 0.35, 1700, 1300, 'bandpass', 12); break;
      case 'bang': noise(1.5, 1.5, 2400, 60); noise(0.5, 0.9, 5000, 900, 'bandpass', 1); tone('sine', 85, 28, 0.9, 0.9); setTimeout(() => ctx && noise(0.9, 0.4, 3500, 700, 'bandpass', 2), 350); break;
      case 'fail': tone('triangle', 220, 110, 0.9, 0.3); tone('sine', 110, 55, 1.2, 0.3); break;
      case 'impact': noise(0.05, 0.25 * k, 6000, 2000, 'bandpass', 2); break;
      case 'hit': noise(0.06, 0.5 * k, 1200, 300); break;
      case 'explosion': noise(1.6, 1.6 * k, 1400, 40); tone('sine', 70, 25, 1.2, 0.9 * k); break;
      case 'crash': noise(0.35, Math.min(1, 0.9 * k), 1800, 120, 'lowpass', 1.5); tone('triangle', 90, 40, 0.2, 0.3 * k); break;
      case 'pickup': tone('triangle', 660, 1320, 0.15, 0.3); break;
      case 'empty': tone('square', 1800, 1500, 0.03, 0.15); break;
      case 'reload': noise(0.05, 0.3, 3000, 1500, 'bandpass', 3); setTimeout(() => ctx && noise(0.05, 0.3, 2500, 1200, 'bandpass', 3), 180); break;
      case 'star': tone('triangle', 520, 0, 0.12, 0.25); setTimeout(() => ctx && tone('triangle', 390, 0, 0.2, 0.25), 120); break;
    }
  },
  // looping sources: engine and sirens, updated every frame
  loop(id, type) {
    if (!ctx) return null;
    const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = type; f.type = 'lowpass'; f.frequency.value = 900;
    g.gain.value = 0; o.connect(f); f.connect(g); g.connect(master); o.start();
    return { o, g, f, stop() { try { o.stop(); } catch {} g.disconnect(); } };
  },
  setVolume(v) { store.set('vsfx', v); if (master) master.gain.value = 0.5 * v; },
  vol, get ctx() { return ctx; },
};
