import * as THREE from 'three';
import { castShot, applyShot } from './combat.js';
import { Sound } from './audio.js';

// Weapon stats. spread in radians, rate = seconds between shots.
export const WEAPONS = {
  fists:   { name: 'Fists', melee: true, dmg: 18, rate: 0.45, range: 1.7 },
  pistol:  { name: 'Pistol', dmg: 26, rate: 0.28, clip: 12, spread: 0.012, range: 140, sound: 'gun_pistol', auto: false },
  smg:     { name: 'SMG', dmg: 15, rate: 0.075, clip: 30, spread: 0.035, range: 110, sound: 'gun_smg', auto: true },
  shotgun: { name: 'Shotgun', dmg: 14, pellets: 8, rate: 0.85, clip: 6, spread: 0.07, range: 45, sound: 'gun_shotgun', auto: false },
  rifle:   { name: 'Assault Rifle', dmg: 30, rate: 0.11, clip: 30, spread: 0.018, range: 220, sound: 'gun_rifle', auto: true },
};
export const ORDER = ['fists', 'pistol', 'smg', 'shotgun', 'rifle'];

const _d = new THREE.Vector3();

// Shared trigger logic for the player and NPCs. Returns true if a shot was fired.
export function fireWeapon(game, shooter, w, origin, dir, accuracy = 1) {
  if (w.melee) return false;
  const pellets = w.pellets || 1;
  game.fx.muzzle(origin, dir);
  Sound.play(w.sound, origin);
  for (let i = 0; i < pellets; i++) {
    const s = w.spread / accuracy;
    _d.copy(dir).add(new THREE.Vector3((Math.random() - 0.5) * 2 * s, (Math.random() - 0.5) * 2 * s, (Math.random() - 0.5) * 2 * s)).normalize();
    const hit = castShot(game, origin, _d.clone(), w.range, shooter);
    if (i < 3 || Math.random() < 0.3) game.fx.tracer(origin, hit.point);
    if (hit.kind !== 'none') applyShot(game, hit, w.dmg, shooter, _d.clone());
  }
  game.onGunfire(origin, shooter);
  return true;
}

export class Arsenal {
  constructor() {
    this.ammo = { fists: Infinity, pistol: 60, smg: 0, shotgun: 0, rifle: 0 };
    this.clip = { fists: Infinity, pistol: 12, smg: 0, shotgun: 0, rifle: 0 };
    this.owned = new Set(['fists', 'pistol']);
    this.current = 'pistol';
    this.cooldown = 0; this.reloading = 0;
  }
  get weapon() { return WEAPONS[this.current]; }
  give(id, ammo) {
    const fresh = !this.owned.has(id);
    this.owned.add(id);
    this.ammo[id] = (this.ammo[id] || 0) + ammo;
    if (fresh) { this.current = id; this.topUp(id); }
  }
  topUp(id) {
    const w = WEAPONS[id]; if (w.melee) return;
    const need = Math.min(w.clip - this.clip[id], this.ammo[id]);
    this.clip[id] += need; this.ammo[id] -= need;
  }
  select(id) { if (this.owned.has(id) && id !== this.current) { this.current = id; this.reloading = 0; this.cooldown = 0.2; } }
  cycle(dir) {
    const list = ORDER.filter((k) => this.owned.has(k));
    const i = list.indexOf(this.current);
    this.select(list[(i + dir + list.length) % list.length]);
  }
  reload() {
    const id = this.current, w = this.weapon;
    if (w.melee || this.reloading > 0 || this.clip[id] >= w.clip || this.ammo[id] <= 0) return;
    this.reloading = id === 'shotgun' ? 1.6 : 1.3; Sound.play('reload');
  }
  update(dt) {
    this.cooldown -= dt;
    if (this.reloading > 0) { this.reloading -= dt; if (this.reloading <= 0) this.topUp(this.current); }
  }
  // returns true when a round may be fired now (and consumes it)
  tryFire() {
    const id = this.current, w = this.weapon;
    if (this.cooldown > 0 || this.reloading > 0) return false;
    if (!w.melee) {
      if (this.clip[id] <= 0) { if (this.ammo[id] > 0) this.reload(); else { Sound.play('empty'); this.cooldown = 0.3; } return false; }
      this.clip[id]--;
      if (this.clip[id] === 0 && this.ammo[id] > 0) setTimeout(() => this.reload(), 150);
    }
    this.cooldown = w.rate;
    return true;
  }
}
