import * as THREE from 'three';

// All people (player + pedestrians) are drawn with a few InstancedMeshes, one per body part,
// so 50 people cost ~6 draw calls. Each human is a simple pose description animated in code.
// (Phase 5 swaps this for a proper rigged, animated character model.)
const MAX = 96;
const SKIN = [0xf1c7a5, 0xd9a47e, 0xb67d56, 0x8d5a3b, 0x5e3a26, 0xe8b893];
const SHIRT = [0xf2f2f2, 0x1f2833, 0x6b7f8f, 0x8c2f2f, 0x2f5d50, 0xc9a66b, 0x384a7a, 0x111111, 0xa8a8a8, 0x7a5c99, 0xd96c3f];
const PANTS = [0x23293a, 0x3b3f45, 0x1a1a1a, 0x6e6252, 0x2c3e5c, 0x8a8170];
const HAIR = [0x1b1410, 0x3a2515, 0x6b4a2b, 0x0d0d0d, 0x9c8a6e, 0x2b2b2b];

function mergeBoxes(list) {
  // [w, h, d, x, y, z] boxes -> one geometry
  const pos = [], nrm = [], idx = [];
  for (const [w, h, d, x, y, z] of list) {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z), o = pos.length / 3;
    pos.push(...g.attributes.position.array); nrm.push(...g.attributes.normal.array);
    for (const i of g.index.array) idx.push(i + o);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _t = new THREE.Matrix4(), _c = new THREE.Color();

export class HumanRenderer {
  constructor(scene) {
    const mat = () => new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0 });
    const mk = (geo, count) => { const im = new THREE.InstancedMesh(geo, mat(), count); im.castShadow = true; im.frustumCulled = false; im.count = 0; scene.add(im); return im; };
    const torso = new THREE.CapsuleGeometry(0.16, 0.36, 4, 10); torso.scale(1.2, 1, 0.72);
    const hips = new THREE.CapsuleGeometry(0.15, 0.08, 4, 10); hips.scale(1.15, 1, 0.75);
    this.parts = {
      head: mk(new THREE.SphereGeometry(0.105, 14, 10).scale(0.92, 1.12, 1), MAX),
      hair: mk(new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.95, 1.1, 1.05), MAX),
      neck: mk(new THREE.CylinderGeometry(0.05, 0.055, 0.12, 8), MAX),
      torso: mk(torso, MAX),
      hips: mk(hips, MAX),
      upper: mk(new THREE.CapsuleGeometry(0.052, 0.26, 4, 8).translate(0, -0.15, 0), MAX * 2),
      fore: mk(new THREE.CapsuleGeometry(0.044, 0.24, 4, 8).translate(0, -0.14, 0), MAX * 2),
      thigh: mk(new THREE.CapsuleGeometry(0.075, 0.36, 4, 8).translate(0, -0.21, 0), MAX * 2),
      shin: mk(new THREE.CapsuleGeometry(0.06, 0.38, 4, 8).translate(0, -0.21, 0), MAX * 2),
      shoe: mk(new THREE.BoxGeometry(0.11, 0.08, 0.26).translate(0, -0.04, 0.05), MAX * 2),
      // weapons point down the forearm (local -Y), so an aiming arm aims the gun
      gunShort: mk(mergeBoxes([[0.045, 0.2, 0.06, 0, -0.12, 0.0], [0.04, 0.05, 0.11, 0, -0.03, -0.05]]), MAX),
      gunLong: mk(mergeBoxes([[0.05, 0.62, 0.07, 0, -0.2, 0.0], [0.045, 0.06, 0.14, 0, -0.03, -0.06], [0.04, 0.2, 0.09, 0, 0.18, -0.02]]), MAX),
      cap: mk(mergeBoxes([[0.22, 0.07, 0.24, 0, 0, 0], [0.2, 0.015, 0.1, 0, -0.03, 0.14]]), MAX),
    };
    this.list = [];
  }

  create(opts = {}) {
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const h = {
      x: 0, y: 0, z: 0, yaw: 0, phase: Math.random() * 10, move: 0, run: 0, visible: true,
      down: 0, downYaw: 0, scale: opts.scale ?? (0.94 + Math.random() * 0.12),
      skin: opts.skin ?? pick(SKIN), shirt: opts.shirt ?? pick(SHIRT), pants: opts.pants ?? pick(PANTS), hair: opts.hair ?? pick(HAIR),
      aim: 0, weapon: opts.weapon || null, cap: opts.cap || null,
    };
    this.list.push(h);
    return h;
  }
  remove(h) { const i = this.list.indexOf(h); if (i >= 0) this.list.splice(i, 1); }

  update() {
    const P = this.parts;
    const idx = {}; for (const k in P) idx[k] = 0;
    const put = (k, m, color) => { const i = idx[k]++; P[k].setMatrixAt(i, m); P[k].setColorAt(i, _c.setHex(color)); };
    for (const h of this.list) {
      if (!h.visible) continue;
      // root transform (and fall-over when knocked down)
      _m.makeTranslation(h.x, h.y, h.z).multiply(_r.makeRotationY(h.yaw));
      if (h.down > 0) _m.multiply(_r.makeRotationX(-h.down * Math.PI / 2 * 0.98)).multiply(_t.makeTranslation(0, h.down * 0.12, 0));
      _m.multiply(_r.makeScale(h.scale, h.scale, h.scale));
      const root = _m.clone();
      const s = Math.sin(h.phase), c = Math.cos(h.phase);
      const amp = h.move * (0.45 + h.run * 0.35) * (1 - h.down);
      const bob = Math.abs(c) * 0.035 * h.move * (1 + h.run);
      const lean = h.run * h.move * 0.12;
      const torso = root.clone().multiply(_t.makeTranslation(0, 1.0 + bob, 0)).multiply(_r.makeRotationX(lean));
      put('hips', torso.clone().multiply(_t.makeTranslation(0, -0.02, 0)), h.pants);
      put('torso', torso.clone().multiply(_t.makeTranslation(0, 0.3, 0)).multiply(_r.makeRotationY(s * 0.08 * h.move)), h.shirt);
      const neck = torso.clone().multiply(_t.makeTranslation(0, 0.58, 0));
      put('neck', neck, h.skin);
      put('head', neck.clone().multiply(_t.makeTranslation(0, 0.15, 0.01)), h.skin);
      put('hair', neck.clone().multiply(_t.makeTranslation(0, 0.175, -0.004)), h.hair);
      for (const side of [-1, 1]) {
        const ph = side * s;
        // legs
        const thighA = ph * amp, kneeA = Math.max(0, -Math.cos(h.phase + (side > 0 ? 0 : Math.PI))) * amp * 1.4 + 0.05;
        const hip = torso.clone().multiply(_t.makeTranslation(side * 0.095, -0.05, 0)).multiply(_r.makeRotationX(-thighA - lean));
        put('thigh', hip, h.pants);
        const knee = hip.clone().multiply(_t.makeTranslation(0, -0.42, 0)).multiply(_r.makeRotationX(kneeA));
        put('shin', knee, h.pants);
        put('shoe', knee.clone().multiply(_t.makeTranslation(0, -0.44, 0)).multiply(_r.makeRotationX(-kneeA * 0.5 + thighA * 0.3)), 0x1c1c1c);
        // arms swing opposite to legs; an aiming arm points forward
        const aiming = h.aim && side > 0;
        const armA = aiming ? -Math.PI / 2 : ph * amp * 0.9;
        const sh = torso.clone().multiply(_t.makeTranslation(side * 0.235, 0.52, 0)).multiply(_r.makeRotationX(armA)).multiply(_r.makeRotationZ(side * (aiming ? 0 : 0.07)));
        put('upper', sh, h.shirt);
        const el = sh.clone().multiply(_t.makeTranslation(0, -0.3, 0)).multiply(_r.makeRotationX(aiming ? 0 : -0.25 - Math.max(0, -ph) * amp * 0.6));
        put('fore', el, h.skin);
        if (side > 0 && h.weapon && h.weapon !== 'fists') {
          const hand = el.clone().multiply(_t.makeTranslation(0, -0.28, 0.02));
          put(h.weapon === 'pistol' ? 'gunShort' : 'gunLong', hand, 0x1d1e20);
        }
      }
      if (h.cap) put('cap', neck.clone().multiply(_t.makeTranslation(0, 0.24, 0)), h.cap);
    }
    for (const k in P) {
      P[k].count = idx[k];
      P[k].instanceMatrix.needsUpdate = true;
      if (P[k].instanceColor) P[k].instanceColor.needsUpdate = true;
    }
  }
}
