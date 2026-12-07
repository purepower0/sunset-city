import { N, P, SIZE, BEACH_Z, SHORE_Z, districtOf } from './city.js';
import { store } from './util.js';

const NAMES = { downtown: 'Downtown', midtown: 'Midtown', residential: 'Palm Heights', beach: 'Sunset Beach' };
const MAP_M = 260; // margin around the city on the painted map
const $ = (q) => document.querySelector(q);

export class Hud {
  constructor(game) {
    this.game = game;
    this.map = $('#minimap'); this.ctx = this.map.getContext('2d');
    this.speed = $('#speed'); this.area = $('#area'); this.fps = $('#fps'); this.hint = $('#hint'); this.toastEl = $('#toast');
    this.lastArea = '';
    this.starsEl = $('#stars'); this.wname = $('#wname'); this.wammo = $('#wammo');
    this.hp = $('#hp'); this.ar = $('#ar'); this.cross = $('#cross'); this.hurtEl = $('#hurt');
    this.objEl = $('#objective'); this.objText = $('#objective b'); this.objDist = $('#objective span'); this.barEl = $('#mbar'); this.barFill = $('#mbar .bar2 i'); this.slideEl = $('.mb-slide'); this.prompt = '';
    this.bannerEl = $('#banner'); this.hurtV = 0; this.lastStars = -1;
  }
  flashStars() { this.starsEl.classList.remove('flash'); void this.starsEl.offsetWidth; this.starsEl.classList.add('flash'); }
  hurt(d) { this.hurtV = Math.min(1, this.hurtV + d / 30); }
  banner(title, sub) {
    if (!title) { this.bannerEl.classList.add('hidden'); return; }
    $('#banner-t').textContent = title; $('#banner-s').textContent = sub || '';
    this.bannerEl.classList.remove('hidden');
  }
  toast(msg, ms = 2500) {
    this.toastEl.textContent = msg; this.toastEl.classList.add('on');
    clearTimeout(this._t); this._t = setTimeout(() => this.toastEl.classList.remove('on'), ms);
  }
  // what to do now, and (optionally) where: { x, z } or a car
  objective(text, target = null) { this.target = text ? target : null; this.lastD = null; this.objEl.classList.toggle('on', !!text); if (text) this.objText.textContent = text; this.objDist.textContent = ''; }
  // the mission bar: bar({ label, value, bed }) shows it, bar({ value, hit }) updates it, bar(null) hides it
  bar(o) {
    if (!o) { this.barEl.classList.remove('on', 'low', 'hit'); return; }
    if (o.label) { this.barEl.querySelector('b').textContent = o.label; this.barEl.querySelector('.mb-bed').style.display = o.bed ? '' : 'none'; this.barEl.classList.add('on'); }
    this.barFill.style.width = o.value + '%'; this.barEl.classList.toggle('low', o.value < 30);
    if (o.hit) { this.barEl.classList.remove('hit'); void this.barEl.offsetWidth; this.barEl.classList.add('hit'); }
  }
  barSlide(x, y) { this.slideEl.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; }
  // a one-line hint, shown once ever
  tip(id, text) { const seen = store.get('tips', {}); if (seen[id]) return; seen[id] = 1; store.set('tips', seen); this.toast(text, 5500); }
  areaAt(x, z) {
    if (z > SHORE_Z) return 'Pacific Ocean';
    if (z > BEACH_Z) return 'Sunset Beach';
    if (x < 0 || z < 0 || x > SIZE) return 'Outskirts';
    const bx = Math.min(N - 1, Math.floor(x / P)), bz = Math.min(N - 1, Math.floor(z / P));
    return NAMES[districtOf(bx, bz)];
  }
  update() {
    const g = this.game, pl = g.player;
    const p = g.focusPosition();
    const car = pl.vehicle;
    if (car !== this.lastCar) { this.lastCar = car; this.carT = g.time; this.speed.style.display = car ? 'block' : 'none'; }
    if (car) { const v = Math.round(Math.abs(car.speed) * 3.6); if (v !== this.lastV) { this.lastV = v; this.speed.innerHTML = `${v}<small> km/h</small>`; } }
    const area = this.areaAt(p.x, p.z);
    if (area !== this.lastArea) { this.lastArea = area; this.area.textContent = area; this.area.classList.remove('flash'); void this.area.offsetWidth; this.area.classList.add('flash'); }
    if (this.lastFps !== g.fps) { this.lastFps = g.fps; this.fps.textContent = `${g.fps} fps · ${g.quality.name}`; }
    if (this.target) { const t = this.target.position || this.target, d = Math.round(Math.hypot(t.x - p.x, t.z - p.z) / 5) * 5; if (d !== this.lastD) { this.lastD = d; this.objDist.textContent = d + ' m'; } }
    // context hint
    let hint = this.prompt; this.prompt = '';
    if (hint) { /* a mission prompt wins */ } else if (car) hint = car.isUpsideDown() ? 'R: flip the car' : g.time - this.carT < 5 ? 'F: get out · Space: handbrake' : '';
    else if (g.traffic.cars.some((c) => !c.dead && !c.locked && !c.wreck && c.driver !== 'cop' && c.driver !== 'npc' && Math.hypot(c.pos.x - p.x, c.pos.z - p.z) < 4.2)) hint = 'F: get in';
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
    // 30 redraws a second is plenty for the minimap; none while it's hidden
    const now = performance.now(); if (!g.cut.active && now - (this.mapT || 0) > 30) { this.mapT = now; this.drawMap(p, g.camYaw); }
    // wanted stars
    const s = g.police.stars, search = s > 0 && !g.police.seen;
    const key = s + (search ? 's' : '');
    if (key !== this.lastStars) { this.lastStars = key; this.starsEl.innerHTML = s ? [1, 2, 3, 4, 5].map((i) => `<span class="${i <= s ? 'on' : 'off'}">★</span>`).join('') : ''; this.starsEl.classList.toggle('search', search); }
    // weapon, ammo, health
    const a = pl.arsenal, w = a.weapon;
    this.wname.textContent = w.name;
    this.wammo.textContent = w.melee ? '' : a.reloading > 0 ? 'Reloading…' : `${a.clip[a.current]} / ${a.ammo[a.current]}`;
    this.hp.style.width = Math.max(0, pl.health) + '%'; this.ar.style.width = Math.max(0, pl.armor) + '%';
    this.ar.parentElement.style.visibility = pl.armor > 0 ? 'visible' : 'hidden';
    const showCross = !pl.dead && !w.melee && (pl.aiming || car || g.input.mouseDown);
    this.cross.style.display = showCross || (!w.melee && !car) ? 'block' : 'none';
    this.cross.classList.toggle('dot', !pl.aiming && !car);
    this.hurtV = Math.max(0, this.hurtV - 0.02);
    this.hurtEl.style.opacity = Math.max(this.hurtV, pl.health < 30 && !pl.dead ? 0.35 + Math.sin(g.time * 6) * 0.1 : 0);
  }
  // a dot that sticks to the rim of the minimap when it's far away
  mapDot(c, q, p, r, color, s) {
    const max = (this.map.width / 2 - 11) / s, dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz), k = d > max ? max / d : 1;
    c.fillStyle = color; c.strokeStyle = 'rgba(0,0,0,.65)'; c.lineWidth = 3; c.beginPath(); c.arc(p.x + dx * k, p.z + dz * k, r, 0, 7); c.fill(); c.stroke();
  }
  paintMap(s) {
    const a = document.createElement('canvas'); a.width = Math.ceil((SIZE + MAP_M * 2) * s); a.height = Math.ceil((SIZE + MAP_M * 3) * s);
    const c = a.getContext('2d'); c.scale(s, s); c.translate(MAP_M, MAP_M);
    c.fillStyle = '#2f3b2c'; c.fillRect(-MAP_M, -MAP_M, SIZE + MAP_M * 2, SIZE + MAP_M * 3);
    c.fillStyle = '#d9c99a'; c.fillRect(-MAP_M, BEACH_Z, SIZE + MAP_M * 2, SHORE_Z - BEACH_Z);
    c.fillStyle = '#2b5f78'; c.fillRect(-MAP_M, SHORE_Z, SIZE + MAP_M * 2, MAP_M * 3);
    c.fillStyle = '#a98a63'; c.fillRect(592, BEACH_Z, 16, SHORE_Z + 120 - BEACH_Z); c.fillRect(578, SHORE_Z + 76, 44, 44); // the pier
    for (const b of this.game.city.blocks) {
      c.fillStyle = b.park ? '#4c6b3c' : b.district === 'downtown' ? '#7c8088' : b.district === 'midtown' ? '#8a8a86' : '#7d8a6e';
      c.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
    }
    c.strokeStyle = '#3a3d42'; c.lineWidth = 14; c.beginPath();
    for (let k = 0; k <= N; k++) { c.moveTo(k * P, 0); c.lineTo(k * P, SIZE); c.moveTo(0, k * P); c.lineTo(SIZE, k * P); }
    c.stroke();
    return a;
  }
  drawMap(p, yaw) {
    // the streets are painted once; each update just turns that picture and adds the dots on top
    const c = this.ctx, W = this.map.width, H = this.map.height, s = 0.55; // px per metre
    const art = this.mapArt ||= this.paintMap(s);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#2f3b2c'; c.fillRect(0, 0, W, H);
    c.save();
    c.beginPath(); c.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); c.clip();
    c.translate(W / 2, H / 2);
    c.rotate(Math.PI + yaw);
    c.scale(-s, s); // world x grows to the left when looking +Z
    c.translate(-p.x, -p.z);
    c.drawImage(art, -MAP_M, -MAP_M, art.width / s, art.height / s);
    // cars
    for (const car of this.game.traffic.cars) {
      if (car === this.game.player.vehicle) continue;
      const q = car.pos;
      if (car.police && !car.dead) { c.fillStyle = Math.floor(this.game.time * 4) % 2 ? '#ff3b3b' : '#3b7bff'; c.beginPath(); c.arc(q.x, q.z, 5, 0, 7); c.fill(); }
      else { c.fillStyle = '#c8ccd2'; c.fillRect(q.x - 2.5, q.z - 2.5, 5, 5); }
    }
    for (const cop of this.game.police.cops) if (!cop.dead) { c.fillStyle = '#5a8cff'; c.beginPath(); c.arc(cop.h.x, cop.h.z, 3.5, 0, 7); c.fill(); }
    for (const pk of this.game.pickups.list) if (pk.g.visible) { c.fillStyle = pk.type === 'health' ? '#5cff7a' : pk.type === 'armor' ? '#4fb6ff' : '#ffd27a'; c.fillRect(pk.pos.x - 3, pk.pos.z - 3, 6, 6); }
    for (const m of this.game.markers.list) if (m.map !== false) this.mapDot(c, this.game.markers.pos(m), p, 9, '#ffa24a', s);
    for (const car of this.game.traffic.cars) if (car.chaser && !car.dead) this.mapDot(c, car.position, p, 6, '#ff4436', s);
    for (const n of this.game.people.list) if (n.hostile && !n.dead) this.mapDot(c, n.h, p, 5, '#ff4436', s);
    const heli = this.game.police.heli;
    if (heli && !heli.dead) { c.fillStyle = '#ff3b3b'; c.beginPath(); c.arc(heli.obj.position.x, heli.obj.position.z, 7, 0, 7); c.fill(); }
    c.restore();
    // player arrow (always points up = camera direction)
    const car = this.game.player.vehicle;
    const heading = car ? car.yaw() : null;
    c.save(); c.translate(W / 2, H / 2);
    if (car) { const f = car.forward(); c.rotate(-(Math.atan2(f.x, f.z) - yaw)); }
    else c.rotate(-(this.game.player.yaw - yaw));
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(0, 3); c.lineTo(-6, 7); c.closePath(); c.fill();
    c.restore();
    c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 4; c.beginPath(); c.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); c.stroke();
  }
}
