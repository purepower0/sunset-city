import * as THREE from 'three';
import { Sound } from './audio.js';
import { CURB, N, P, RW } from './city.js';
import { WEAPONS } from './weapons.js';

// Glowing pickups: weapons, ammo, health and body armor.
const TYPES = {
  pistol: { color: 0xffd27a, ammo: 36 }, smg: { color: 0xffd27a, ammo: 90 }, shotgun: { color: 0xffd27a, ammo: 24 }, rifle: { color: 0xffd27a, ammo: 90 },
  health: { color: 0x5cff7a }, armor: { color: 0x4fb6ff },
};
const FIXED = [
  // [type, block x, block z] placed on sidewalks around the city
  ['smg', 3, 3], ['shotgun', 8, 4], ['rifle', 6, 9], ['smg', 10, 7], ['shotgun', 1, 9], ['rifle', 9, 1],
  ['armor', 5, 2], ['armor', 2, 6], ['armor', 9, 10], ['health', 4, 7], ['health', 7, 5], ['health', 11, 3], ['health', 1, 1],
  ['pistol', 6, 6], ['smg', 4, 10],
];

export class Pickups {
  constructor(game) {
    this.game = game; this.list = [];
    this.geos = {
      gun: new THREE.BoxGeometry(0.7, 0.18, 0.12),
      health: new THREE.BoxGeometry(0.45, 0.45, 0.2),
      armor: new THREE.BoxGeometry(0.5, 0.6, 0.18),
    };
    for (const [type, bx, bz] of FIXED) {
      const x = bx * P + RW + 2 + Math.random() * 20, z = bz * P + RW + 1.5;
      this.add(type, new THREE.Vector3(x, CURB, z), 60);
    }
  }
  add(type, pos, respawn = 0) {
    const t = TYPES[type];
    const mat = new THREE.MeshStandardMaterial({ color: t.color, emissive: t.color, emissiveIntensity: 0.9, roughness: 0.4 });
    const mesh = new THREE.Mesh(type === 'health' ? this.geos.health : type === 'armor' ? this.geos.armor : this.geos.gun, mat);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: t.color, transparent: true, opacity: 0.5 }));
    ring.position.y = 0.03;
    const g = new THREE.Group(); g.add(mesh, ring); g.position.copy(pos);
    this.game.scene.add(g);
    const p = { type, pos: pos.clone(), g, mesh, respawn, wait: 0, life: respawn ? Infinity : 45 };
    this.list.push(p);
    return p;
  }
  drop(type, pos) { if (type && WEAPONS[type] && !WEAPONS[type].melee) this.add(type, pos.clone().setY(Math.max(pos.y, 0) + 0.05)); }
  update(dt, t) {
    const pl = this.game.player;
    const pp = pl.vehicle ? null : pl.position;
    for (const p of [...this.list]) {
      if (p.wait > 0) { p.wait -= dt; if (p.wait <= 0) p.g.visible = true; continue; }
      p.life -= dt;
      if (p.life <= 0) { this.game.scene.remove(p.g); this.list.splice(this.list.indexOf(p), 1); continue; }
      p.mesh.rotation.y = t * 2; p.mesh.position.y = 0.7 + Math.sin(t * 3) * 0.1;
      if (pp && !pl.dead && Math.hypot(pp.x - p.pos.x, pp.z - p.pos.z) < 1.3 && Math.abs(pp.y - 0.9 - p.pos.y) < 1.5) this.collect(p);
    }
  }
  collect(p) {
    const pl = this.game.player, hud = this.game.hud;
    if (p.type === 'health') { if (pl.health >= 100) return; pl.health = 100; hud.toast('+ Health', 1200); }
    else if (p.type === 'armor') { if (pl.armor >= 100) return; pl.armor = 100; hud.toast('+ Body armor', 1200); }
    else { pl.arsenal.give(p.type, TYPES[p.type].ammo); hud.toast(`+ ${WEAPONS[p.type].name}`, 1200); }
    Sound.play('pickup');
    if (p.respawn) { p.wait = p.respawn; p.g.visible = false; }
    else { this.game.scene.remove(p.g); this.list.splice(this.list.indexOf(p), 1); }
  }
}
