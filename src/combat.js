import * as THREE from 'three';
import { Sound } from './audio.js';
import { SHOT_FILTER } from './physics.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _w = new THREE.Vector3();

// distance along a ray to a vertical capsule (a person), or Infinity
function rayCapsule(o, d, x, y0, y1, z, r, maxT) {
  // closest approach between the ray and the capsule's axis segment
  _a.set(x, y0, z); _b.set(x, y1, z);
  const u = d, v = _w.subVectors(_b, _a), w0 = new THREE.Vector3().subVectors(o, _a);
  const a = 1, b = u.dot(v), c = v.dot(v), dd = u.dot(w0), e = v.dot(w0);
  const den = a * c - b * b;
  let sc = den > 1e-6 ? (b * e - c * dd) / den : 0, tc = den > 1e-6 ? (a * e - b * dd) / den : 0;
  tc = Math.max(0, Math.min(1, tc));
  sc = Math.max(0, (tc * b - dd) / a);
  if (sc > maxT) return Infinity;
  const p = o.clone().addScaledVector(u, sc), q = _a.clone().addScaledVector(v, tc);
  const dist = p.distanceTo(q);
  if (dist > r) return Infinity;
  return Math.max(0, sc - Math.sqrt(r * r - dist * dist));
}

// Hitscan against the world, people, vehicles and the helicopter.
export function castShot(game, origin, dir, maxDist, ignore) {
  const { R, world } = game.physics;
  let best = { t: maxDist, kind: 'none' };
  const hit = world.castRayAndGetNormal(new R.Ray(origin, dir), maxDist, true, undefined, SHOT_FILTER, undefined, ignore?.vehicle ? ignore.vehicle.body : undefined);
  if (hit) {
    const body = hit.collider.parent();
    const veh = body && body.userData && body.userData.vehicle;
    best = { t: hit.timeOfImpact, kind: veh ? 'vehicle' : 'static', target: veh, normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z) };
  }
  for (const act of game.actors()) {
    if (act === ignore || !act.h.visible || act.dead && act.h.down >= 1 && act.kind !== 'player') continue;
    const h = act.h;
    const t = h.down > 0.5
      ? rayCapsule(origin, dir, h.x, h.y + 0.2, h.y + 0.25, h.z, 0.5, best.t)
      : rayCapsule(origin, dir, h.x, h.y + 0.25, h.y + 1.6 * h.scale, h.z, 0.3, best.t);
    if (t < best.t) best = { t, kind: 'human', target: act };
  }
  const heli = game.police?.heli;
  if (heli && !heli.dead) {
    const c = heli.obj.position, oc = new THREE.Vector3().subVectors(origin, c);
    const bq = oc.dot(dir), cq = oc.lengthSq() - 9, disc = bq * bq - cq;
    if (disc > 0) { const t = -bq - Math.sqrt(disc); if (t > 0 && t < best.t) best = { t, kind: 'heli', target: heli }; }
  }
  best.point = origin.clone().addScaledVector(dir, best.t);
  if (!best.normal) best.normal = dir.clone().negate();
  return best;
}

export function applyShot(game, hit, dmg, attacker, dir) {
  const fx = game.fx;
  if (hit.kind === 'human') {
    const h = hit.target.h;
    const head = hit.point.y > h.y + 1.45 * h.scale && h.down < 0.5;
    fx.impact(hit.point, hit.normal, 'blood');
    game.damageActor(hit.target, dmg * (head ? 2.5 : 1), attacker, dir);
    Sound.play('hit', hit.point);
  } else if (hit.kind === 'vehicle') {
    fx.impact(hit.point, hit.normal);
    hit.target.damage(dmg * 0.6, attacker);
    if (hit.target === game.player.vehicle && attacker?.kind !== 'player') game.hurtDriver(dmg * (attacker?.kind === 'heli' ? 0.1 : 0.16)); // some rounds get through to the driver
    Sound.play('impact', hit.point);
  } else if (hit.kind === 'heli') {
    fx.impact(hit.point, hit.normal);
    hit.target.damage(dmg, attacker);
  } else if (hit.kind === 'static') {
    fx.impact(hit.point, hit.normal);
    Sound.play('impact', hit.point);
  }
}

export function explode(game, pos, radius, attacker) {
  game.fx.explosion(pos, radius);
  Sound.play('explosion', pos);
  for (const act of game.actors()) {
    const h = act.h, d = Math.hypot(h.x - pos.x, h.y + 1 - pos.y, h.z - pos.z);
    if (d < radius * 1.6) {
      const k = 1 - d / (radius * 1.6);
      const away = new THREE.Vector3(h.x - pos.x, 0, h.z - pos.z).normalize();
      game.damageActor(act, 160 * k, attacker, away, 14 * k);
    }
  }
  for (const car of game.traffic.cars) {
    const p = car.position, d = p.distanceTo(pos);
    if (d < radius * 2 && d > 0.1) {
      const k = 1 - d / (radius * 2);
      const imp = new THREE.Vector3().subVectors(p, pos).normalize().multiplyScalar(9000 * k);
      car.body.applyImpulse({ x: imp.x, y: 6000 * k, z: imp.z }, true);
      car.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * 4000 * k, y: 0, z: (Math.random() - 0.5) * 4000 * k }, true);
      car.damage(900 * k, attacker);
    }
  }
  if (game.police) game.police.onExplosion(pos, attacker);
}
