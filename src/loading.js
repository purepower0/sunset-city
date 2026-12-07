import { TRACK, CARDS, OPENING, AFTER, AFTER_FROM, AFTER_EVERY, TIPS } from './loading-cues.js';
import { title, logo } from './lettering.js';

// The loading screen: illustrated cards cut to the main theme while the game loads behind it.
// Everything that moves is a CSS transform or opacity animation scheduled several seconds ahead, so it
// stays smooth (and on the beat) even while the game is busy building the city.
const BASE = import.meta.env.BASE_URL;
const CUT = 'cubic-bezier(.76,0,.18,1)', OUT = 'cubic-bezier(.16,1,.3,1)';
const el = (cls, html = '', parent) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; parent?.append(d); return d; };
const saved = (k) => { try { return JSON.parse(localStorage.getItem('sc_' + k)); } catch { return null; } };

export class LoadingScreen {
  constructor() {
    this.root = document.querySelector('#loading');
    this.stage = this.root.querySelector('.ld-stage');
    this.bar = this.root.querySelector('#load-bar'); this.text = this.root.querySelector('#load-text'); this.prompt = this.root.querySelector('.ld-prompt'); this.tip = this.root.querySelector('.ld-tip');
    this.entered = new Promise((r) => { this.enter = r; });
    this.isReady = false; this.state = 'wait'; this.z = 5; this.queue = [];
    // a graphics change reloads the page: skip the show and get straight back in
    this.quick = !!sessionStorage.getItem('sc_quick'); sessionStorage.removeItem('sc_quick');
    const dead = new Set((saved('story')?.done || []).includes(8) ? ['toast'] : []); // Toast's card goes after mission 8
    this.after = AFTER.filter((c) => !dead.has(c));
    this.build();
    this.nextTip(); this.tipTimer = setInterval(() => this.nextTip(), 6500);
    this.onKey = (e) => { if (e.repeat || e.code === 'Escape' || e.code.startsWith('F')) return; if (e.code === 'Space') e.preventDefault(); this.press(e.code === 'Space' || e.code === 'Enter'); };
    this.onClick = () => this.press(false);
    addEventListener('keydown', this.onKey); this.root.addEventListener('pointerdown', this.onClick);
    this.setPrompt(this.quick ? '' : 'Click to enter');
    if (this.quick) this.state = 'quick';
  }

  build() {
    this.cards = {};
    for (const [id, c] of Object.entries(CARDS)) {
      const wipe = el('ld-wipe', '', this.stage), inner = el('ld-inner', '', wipe), art = el('ld-art', '', inner);
      art.style.setProperty('--fx', c.fx);
      const img = new Image(); img.alt = ''; img.decoding = 'async'; img.draggable = false;
      art.append(img);
      for (const g of c.glow || []) el('ld-glow ' + g, '', art);
      const name = c.name ? el('ld-name ' + c.side, `<div class="ld-clip"><div class="ld-word">${title(c.name)}</div></div><i></i>`, inner) : null;
      this.cards[id] = { id, ...c, wipe, inner, art, img, nameEl: name, ok: true };
      img.onerror = () => { this.cards[id].ok = false; };
    }
    el('ld-vig', '', this.stage); el('ld-grain', '', this.stage);
    this.black = el('ld-black', '', this.stage); this.flash = el('ld-flash', '', this.stage);
    this.logo = el('ld-logo', logo(), this.stage);
    // a little film grain, made once
    const n = document.createElement('canvas'); n.width = n.height = 160; const x = n.getContext('2d'), im = x.createImageData(160, 160);
    for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    x.putImageData(im, 0, 0); this.stage.querySelector('.ld-grain').style.backgroundImage = `url(${n.toDataURL()})`;
    // the first two pictures load first, the rest after them
    const load = (id) => { const i = this.cards[id].img; i.src = `${BASE}assets/loading/${id}.webp`; return i.decode().catch(() => {}); };
    load('city').then(() => this.root.classList.add('has-city'));
    load('andrew').then(() => load('june')).then(() => load('vernon')).then(() => Promise.all(['pickett', 'toast'].map(load)));
    this.audio = new Audio(); this.audio.preload = 'auto'; this.audio.src = BASE + TRACK.src; this.audio.volume = .9 * (saved('vmusic') ?? .8);
    // the same city picture, dark and blurred, waits behind everything
    if (this.quick) this.root.classList.add('quick');
  }

  setPrompt(t) { if (this.prompt.textContent !== t) this.prompt.textContent = t; this.prompt.classList.toggle('on', !!t); }
  nextTip() { const t = TIPS[Math.floor(Math.random() * TIPS.length)]; if (t === this.tip.textContent) return this.nextTip(); this.tip.textContent = t; }
  progress(f, text) { this.bar.style.transform = `scaleX(${Math.min(1, f)})`; if (text) this.text.textContent = text; }
  fail(msg) { this.text.textContent = 'Failed to load: ' + msg; this.setPrompt(''); this.root.classList.add('failed'); }

  ready() {
    this.isReady = true; this.progress(1); this.text.textContent = ''; this.root.classList.add('ready');
    if (this.state === 'show' || this.state === 'quick') this.setPrompt('Press Space');
  }

  press(isSpace) {
    if (this.state === 'wait') this.begin();
    else if ((this.state === 'show' || this.state === 'quick') && this.isReady && (isSpace || this.state === 'quick')) this.leave();
  }

  // ---------------------------------------------------------------- the show
  begin() {
    this.state = 'show'; this.setPrompt(this.isReady ? 'Press Space' : '');
    this.root.classList.add('showing');
    const a = this.audio;
    const go = () => {
      if (this.t0 !== undefined) { // sound arrived late: join the show where it is now
        const want = this.now(); if (want < TRACK.loopAt) a.currentTime = want; return;
      }
      this.t0 = performance.now() - (a.paused ? 0 : (a.currentTime - TRACK.start) * 1000);
      this.plan(); this.timer = setInterval(() => this.plan(), 200);
    };
    try { a.currentTime = TRACK.start; } catch { /* not loaded yet: the metadata handler below seeks */ }
    a.addEventListener('loadedmetadata', () => { if (a.currentTime < TRACK.start - .5) a.currentTime = TRACK.start + (this.t0 === undefined ? 0 : this.now() - TRACK.start); }, { once: true });
    a.addEventListener('playing', go, { once: true });
    a.addEventListener('timeupdate', () => { if (a.currentTime >= TRACK.loopAt) a.currentTime -= TRACK.loopAt - TRACK.loopTo; });
    a.play().catch(() => {});
    setTimeout(() => { if (this.t0 === undefined) go(); }, 900); // no sound? the show goes on
    this.nextAfter = 0; this.lastId = null; this.todo = OPENING.map(([id, at], i) => ({ id, at, until: OPENING[i + 1]?.[1] ?? TRACK.black }));
    this.dropped = false;
  }
  now() { return TRACK.start + (performance.now() - this.t0) / 1000; } // keeps counting past the loop point

  // schedule everything that starts within the next 9 seconds
  plan() {
    const t = this.now(), ahead = 9;
    while (this.todo.length && this.todo[0].at < t + ahead) { const c = this.todo.shift(); this.card(c.id, c.at, c.until); }
    if (!this.dropped && TRACK.black < t + ahead) { this.dropped = true; this.drop(); }
    while (this.dropped && AFTER_FROM + this.nextAfter * AFTER_EVERY < t + ahead) {
      const at = AFTER_FROM + this.nextAfter * AFTER_EVERY, id = this.after[this.nextAfter % this.after.length];
      this.nextAfter++; if (at > t - 1) this.card(id, at, at + AFTER_EVERY);
    }
  }
  anim(node, frames, at, dur, o = {}) { return node.animate(frames, { delay: (at - this.now()) * 1000, duration: dur * 1000, fill: 'both', easing: 'linear', ...o }); }

  card(id, at, until, cut = true) {
    const c = this.cards[id]; if (!c.ok) return;
    for (const n of [c.wipe, c.inner, c.art, ...(c.nameEl ? [c.nameEl, ...c.nameEl.querySelectorAll('.ld-word,i')] : [])]) for (const a of n.getAnimations()) a.cancel();
    c.wipe.style.zIndex = ++this.z; c.wipe.style.visibility = 'visible';
    // slanted wipe: the frame slides in while its contents slide the other way, so the picture holds still
    const K = 14, dir = this.z % 2 ? 1 : -1, off = dir * 100;
    if (cut) {
      this.anim(c.wipe, [{ transform: `translateX(${off}%) skewX(-${K}deg)` }, { transform: `translateX(0%) skewX(-${K}deg)` }], at - .08, .34, { easing: CUT });
      this.anim(c.inner, [{ transform: `skewX(${K}deg) translateX(${-off * 1.4}vw)` }, { transform: `skewX(${K}deg) translateX(0vw)` }], at - .08, .34, { easing: CUT });
    }
    const len = until - at + 1.2, z = { in: ['scale(1.02)', 'scale(1.2)'], out: ['scale(1.2)', 'scale(1.03)'], drift: ['scale(1.13) translateX(2.6%)', 'scale(1.13) translateX(-2.6%)'] }[c.move];
    this.anim(c.art, [{ transform: z[0] }, { transform: z[1] }], at - .1, len);
    if (c.nameEl) {
      this.anim(c.nameEl.querySelector('.ld-word'), [{ transform: 'translateY(105%)' }, { transform: 'none' }], at + .3, .55, { easing: OUT });
      this.anim(c.nameEl.querySelector('i'), [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], at + .42, .6, { easing: OUT });
      this.anim(c.nameEl, [{ transform: `translateX(${c.side === 'left' ? -14 : 14}px)` }, { transform: `translateX(${c.side === 'left' ? 14 : -14}px)` }], at, len);
    }
    if (this.logoOut !== true && at > TRACK.drop + 1) { this.logoOut = true; this.anim(this.logo, [{ opacity: 1 }, { opacity: 0 }], at - .06, .18); }
  }

  drop() {
    const b = TRACK.black, d = TRACK.drop;
    this.anim(this.black, [{ opacity: 1 }, { opacity: 1 }], b, d - b, { fill: 'none' });
    const city = this.cards.city;
    city.wipe.style.zIndex = ++this.z; city.wipe.style.visibility = 'visible';
    this.anim(city.wipe, [{ opacity: 0, transform: 'skewX(0deg)' }, { opacity: 1, transform: 'skewX(0deg)' }], d - .02, .01);
    this.anim(city.inner, [{ transform: 'none' }, { transform: 'none' }], d - .02, .01);
    this.anim(city.art, [{ transform: 'scale(1.22)' }, { transform: 'scale(1.03)' }], d - .05, AFTER_FROM - d + 1.4, { easing: 'cubic-bezier(.1,.7,.3,1)' });
    this.anim(this.flash, [{ opacity: 1 }, { opacity: 0 }], d, .9, { easing: 'cubic-bezier(.2,.6,.3,1)', fill: 'forwards' });
    this.anim(this.logo, [{ opacity: 0, transform: 'scale(2.6)' }, { opacity: 1, transform: 'scale(.97)', offset: .55 }, { opacity: 1, transform: 'scale(1.015)', offset: .75 }, { opacity: 1, transform: 'scale(1)' }], d - .04, .3, { easing: 'ease-in' });
    this.anim(this.logo.firstChild, [{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }], d + .2, 6.4);
    const s = [[0, 0], [-14, 8], [11, -9], [-8, -6], [6, 5], [-3, 2], [0, 0]].map(([x, y]) => ({ transform: `translate(${x}px,${y}px) scale(1.03)` }));
    this.anim(this.stage, s, d + .12, .42, { easing: 'linear', fill: 'none' });
  }

  // ---------------------------------------------------------------- into the game
  leave() {
    this.state = 'done'; this.setPrompt('');
    clearInterval(this.timer); clearInterval(this.tipTimer); removeEventListener('keydown', this.onKey);
    this.enter();
    this.root.classList.add('leaving');
    // music fades over two seconds
    const a = this.audio, v0 = a.volume, t0 = performance.now();
    const f = setInterval(() => { const k = 1 - (performance.now() - t0) / 2000; if (k <= 0) { clearInterval(f); a.pause(); a.removeAttribute('src'); a.load(); } else a.volume = v0 * k; }, 50);
    setTimeout(() => this.root.remove(), 900);
  }
}
