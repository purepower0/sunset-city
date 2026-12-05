import { N, P, SIZE, BEACH_Z, SHORE_Z, districtOf } from './city.js';
import { WEAPONS } from './weapons.js';

const NAMES = { downtown: 'Downtown', midtown: 'Midtown', residential: 'Palm Heights', beach: 'Sunset Beach' };
const $ = (q) => document.querySelector(q);

export class Hud {
  constructor(game) {
    this.game = game;
    this.map = $('#minimap'); this.ctx = this.map.getContext('2d');
    this.speed = $('#speed'); this.area = $('#area'); this.fps = $('#fps'); this.hint = $('#hint'); this.toastEl = $('#toast');
    this.lastArea = '';
    this.starsEl = $('#stars'); this.wname = $('#wname'); this.wammo = $('#wammo');
    this.hp = $('#hp'); this.ar = $('#ar'); this.cross = $('#cross'); this.hurtEl = $('#hurt');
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
    this.speed.style.display = car ? 'block' : 'none';
    if (car) this.speed.innerHTML = `${Math.round(Math.abs(car.speed) * 3.6)}<small> km/h</small>`;
    const area = this.areaAt(p.x, p.z);
    if (area !== this.lastArea) { this.lastArea = area; this.area.textContent = area; this.area.classList.remove('flash'); void this.area.offsetWidth; this.area.classList.add('flash'); }
    this.fps.textContent = `${g.fps} fps · ${g.quality.name}`;
    // context hint
    let hint = '';
    if (car) hint = car.isUpsideDown() ? 'R: flip car' : 'F: get out · Space: handbrake';
    else if (g.traffic.cars.some((c) => c.position.distanceTo(pl.position) < 4.2)) hint = 'F: enter vehicle';
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
    this.drawMap(p, g.camYaw);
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
  drawMap(p, yaw) {
    const c = this.ctx, W = this.map.width, H = this.map.height, s = 0.55; // px per metre
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#2f3b2c'; c.fillRect(0, 0, W, H);
    c.save();
    c.beginPath(); c.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); c.clip();
    c.translate(W / 2, H / 2);
    c.rotate(Math.PI + yaw);
    c.scale(-s, s); // world x grows to the left when looking +Z
    c.translate(-p.x, -p.z);
    // land / beach / sea
    c.fillStyle = '#d9c99a'; c.fillRect(-300, BEACH_Z, SIZE + 600, SHORE_Z - BEACH_Z);
    c.fillStyle = '#2b5f78'; c.fillRect(-2000, SHORE_Z, SIZE + 4000, 3000);
    // blocks
    for (const b of this.game.city.blocks) {
      c.fillStyle = b.park ? '#4c6b3c' : b.district === 'downtown' ? '#7c8088' : b.district === 'midtown' ? '#8a8a86' : '#7d8a6e';
      c.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
    }
    // roads drawn as gaps; add centre lines for readability
    c.strokeStyle = '#3a3d42'; c.lineWidth = 14;
    c.beginPath();
    for (let k = 0; k <= N; k++) { c.moveTo(k * P, 0); c.lineTo(k * P, SIZE); c.moveTo(0, k * P); c.lineTo(SIZE, k * P); }
    c.stroke();
    // cars
    for (const car of this.game.traffic.cars) {
      if (car === this.game.player.vehicle) continue;
      const q = car.position;
      if (car.police && !car.dead) { c.fillStyle = Math.floor(this.game.time * 4) % 2 ? '#ff3b3b' : '#3b7bff'; c.beginPath(); c.arc(q.x, q.z, 5, 0, 7); c.fill(); }
      else { c.fillStyle = '#c8ccd2'; c.fillRect(q.x - 2.5, q.z - 2.5, 5, 5); }
    }
    for (const cop of this.game.police.cops) if (!cop.dead) { c.fillStyle = '#5a8cff'; c.beginPath(); c.arc(cop.h.x, cop.h.z, 3.5, 0, 7); c.fill(); }
    for (const pk of this.game.pickups.list) if (pk.g.visible) { c.fillStyle = pk.type === 'health' ? '#5cff7a' : pk.type === 'armor' ? '#4fb6ff' : '#ffd27a'; c.fillRect(pk.pos.x - 3, pk.pos.z - 3, 6, 6); }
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
