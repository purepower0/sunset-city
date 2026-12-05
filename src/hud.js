import { N, P, SIZE, BEACH_Z, SHORE_Z, districtOf } from './city.js';

const NAMES = { downtown: 'Downtown', midtown: 'Midtown', residential: 'Palm Heights', beach: 'Sunset Beach' };
const $ = (q) => document.querySelector(q);

export class Hud {
  constructor(game) {
    this.game = game;
    this.map = $('#minimap'); this.ctx = this.map.getContext('2d');
    this.speed = $('#speed'); this.area = $('#area'); this.fps = $('#fps'); this.hint = $('#hint'); this.toastEl = $('#toast');
    this.lastArea = '';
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
      const q = car.position; c.fillStyle = '#c8ccd2'; c.fillRect(q.x - 2.5, q.z - 2.5, 5, 5);
    }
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
