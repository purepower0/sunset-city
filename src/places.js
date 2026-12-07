import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { assets } from './assets.js';
import { ground } from './textures.js';
import { rng } from './util.js';

// Story places. The cemetery (block 2,6): a chapel at the west end facing the open grave, rows of headstones,
// a ring path, and the gate on the north street where the hearse waits.
export const CEMETERY = { bx: 2, bz: 6, x: 250, z: 650, y: 0.16, ring: 12.3, chapel: [224.9, 650] };
const F = { x0: 215, x1: 285, z0: 615.2, z1: 685 }; // fence line
const GATE = [246.8, 253.2];

let M = null;
function mats() {
  if (M) return M;
  const std = (color, roughness, metalness = 0, env = 1) => new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: env });
  const flat = (color) => new THREE.MeshLambertMaterial({ color });
  M = {
    stucco: ground('stucco', 3, 0xfff6e8), tiles: ground('tiles', 2.6), wood: ground('wood', 1.7, 0x9a6c48), stone: ground('concrete', 2.4, 0xe9e2d4),
    granite: ground('concrete', 1.2, 0x8b8e95), marble: ground('concrete', 1.5, 0xe6e2da), dark: std(0x17181c, .35, .1), iron: flat(0x1a1b1f), brass: std(0xc9963a, .28, 1, 1.2), chrome: std(0xd4d6da, .18, 1, 1.2),
    glass: std(0x1d3247, .1, .45, 1.3), casket: std(0x5c2612, .2, .05, 1.35), satin: flat(0xcfc7b8), drape: flat(0x1f4a30), dirt: ground('concrete', .9, 0x6b4a31),
    rose: flat(0xb31526), white: flat(0xd9d2c4), leaf: flat(0x3a6a2c), chair: flat(0xb4b0a6), bag: new THREE.MeshLambertMaterial({ map: bagLabel() }), bagdark: flat(0x1d4b86), grit: ground('concrete', .35, 0xa9acb0),
  };
  return M;
}

function canvas(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
// the label on the bags in the coffin
function bagLabel() {
  const t = canvas(512, 348, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#2c6fbf'); g.addColorStop(1, '#174a8c'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = '#f4c531'; x.beginPath(); x.moveTo(0, h * .63); x.lineTo(w, h * .5); x.lineTo(w, h); x.lineTo(0, h); x.fill();
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = '900 italic 84px "Arial Black", Impact, sans-serif'; x.fillText('MR. PAWS', w / 2, 104);
    x.font = '800 40px Arial, sans-serif'; x.fillText('CAT LITTER', w / 2, 158);
    x.fillStyle = '#16345e'; x.font = '800 32px Arial, sans-serif'; x.textAlign = 'left'; x.fillText('EXTRA HEAVY', 30, 290); x.font = '700 26px Arial, sans-serif'; x.fillText('40 LB', 30, 324);
    // a cat, sitting
    x.fillStyle = '#16345e'; x.beginPath(); x.ellipse(412, 290, 44, 50, 0, 0, 7); x.fill(); x.beginPath(); x.arc(412, 228, 32, 0, 7); x.fill();
    x.beginPath(); x.moveTo(383, 218); x.lineTo(386, 178); x.lineTo(410, 202); x.moveTo(441, 218); x.lineTo(438, 178); x.lineTo(414, 202); x.fill();
    x.fillStyle = '#f4c531'; x.beginPath(); x.ellipse(400, 226, 5, 8, 0, 0, 7); x.ellipse(424, 226, 5, 8, 0, 0, 7); x.fill();
    for (let i = 0; i < 26; i++) { x.strokeStyle = `rgba(255,255,255,${.04 + (i % 4) * .02})`; x.lineWidth = 2; x.beginPath(); const px = (i * 97) % w, py = (i * 61) % h; x.moveTo(px, py); x.lineTo(px + 30 - (i * 13) % 60, py + 24 - (i * 29) % 48); x.stroke(); }
  });
  t.flipY = false; return t; // Blender's texture coordinates run the other way up
}
function engraved(lines, w = 512, h = 320, color = 'rgba(28,28,30,.92)') {
  return canvas(w, h, (x) => { x.clearRect(0, 0, w, h); x.textAlign = 'center'; x.textBaseline = 'middle'; for (const [t, y, font] of lines) { x.font = font; x.fillStyle = 'rgba(255,255,255,.35)'; x.fillText(t, w / 2 + 1.5, y + 2); x.fillStyle = color; x.fillText(t, w / 2, y); } });
}
function decal(tex, w, h) { return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 })); }

// a movable copy of one model from the cemetery set (casket, wreath, chair...)
export function prop(name, shadows = true) {
  const src = assets.models.cemetery.getObjectByName(name), o = src.clone(true), m = mats();
  o.position.set(0, 0, 0); o.rotation.set(0, 0, 0);
  o.traverse((n) => { if (n.isMesh) { n.material = m[n.material.name] || n.material; n.castShadow = shadows; n.receiveShadow = true; } });
  const g = new THREE.Group(); g.add(o); return g;
}

// Called while the city is being laid out: paths, trees and collision, with no models yet.
export function layCemetery(city, B, CURB) {
  const { x: cx, z: cz, ring } = CEMETERY, path = B('driveway'), y = CURB + .03;
  path.box(cx - 2.6, CURB, 614, cx + 2.6, y, cz - ring + .6, null);
  path.box(234.2, CURB, cz - 2.2, cx - ring + .6, y, cz + 2.2, null);
  const n = 40, r0 = ring - 1.3, r1 = ring + 1.3;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2, P = (r, t) => [cx + Math.cos(t) * r, y + .005, cz + Math.sin(t) * r], q = [P(r0, b), P(r1, b), P(r1, a), P(r0, a)];
    path.quad(...q, [0, 1, 0], q.map((p) => [p[0], p[2]]));
  }
  // cypresses line the paths and the back fence; a few shade trees stand among the graves
  const t = (x, z, k, kind) => city.palms.push([x, CURB, z, k, kind]);
  for (const z of [619.5, 625, 630.5]) { t(cx - 4.4, z, .5, 3); t(cx + 4.4, z, .55, 3); }
  for (const z of [640.2, 659.8]) { t(236.2, z, .8, 3); t(231.5, z - Math.sign(z - 650) * .6, .95, 3); }
  for (let z = 621; z < 684; z += 7) t(217.4, z + (z * 7 % 2) - 1, .6 + (z * 13 % 5) / 12, 3);
  for (let x = 224; x < 283; x += 9.5) t(x, 682.6, .5 + (x * 7 % 5) / 12, 3);
  for (const [x, z, k] of [[277, 667, .8], [222, 624, .5], [275.5, 626, .65], [243, 676, .6]]) t(x, z, k, 2);
  // solid parts
  const c = city.colliders, h = CURB + 1.9;
  c.push([F.x0, 0, F.z0 - .2, GATE[0], h, F.z0 + .2], [GATE[1], 0, F.z0 - .2, F.x1, h, F.z0 + .2], [F.x0, 0, F.z1 - .2, F.x1, h, F.z1 + .2], [F.x0 - .2, 0, F.z0, F.x0 + .2, h, F.z1], [F.x1 - .2, 0, F.z0, F.x1 + .2, h, F.z1]);
  const [hx, hz] = CEMETERY.chapel; c.push([hx - 8.8, 0, hz - 6.2, hx + 8.1, 10, hz + 6.2]);
  for (const [x, z] of graves()) c.push([x - .5, CURB, z - .25, x + .5, CURB + 1.1, z + .25]);
}

// headstone spots: [x, z, model], rows facing the chapel path, skipping the ring, paths, chapel and trees
let G = null;
export function graves() {
  if (G) return G;
  const r = rng(91), kinds = ['stone_round', 'stone_round', 'stone_serp', 'stone_block', 'stone_block', 'stone_ledger', 'stone_obelisk', 'stone_round']; G = [];
  for (let z = 621; z < 680; z += 4.1) for (let x = 222; x < 282; x += 3.1) {
    const d = Math.hypot(x - CEMETERY.x, z - CEMETERY.z);
    if (d < 16 || (x > 264 && Math.abs(z - 648) < 2.5) || (Math.abs(x - 250) < 6 && z < 640) || (x < 240 && Math.abs(z - 650) < 12) || r() < .24) continue;
    G.push([x + (r() - .5) * .3, z + (r() - .5) * .3, r.pick(kinds), (r() - .5) * .08]);
  }
  return G;
}

// Place the models, merged into one mesh per material so the whole cemetery costs about a dozen draw calls.
export function buildCemetery(city, CURB) {
  const src = assets.models.cemetery; if (!src) return;
  src.updateMatrixWorld(true);
  const bins = {}, y = CURB + .01, up = new THREE.Vector3(0, 1, 0);
  const put = (name, x, z, yaw = 0, sx = 1, s = 1, py = y) => {
    const mtx = new THREE.Matrix4().compose(new THREE.Vector3(x, py, z), new THREE.Quaternion().setFromAxisAngle(up, yaw), new THREE.Vector3(sx * s, s, s));
    src.getObjectByName(name).traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.clone(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      (bins[o.material.name] ||= []).push(g.applyMatrix4(mtx));
    });
  };
  put('chapel', ...CEMETERY.chapel, -Math.PI / 2);
  for (const [x, z, kind, tilt] of graves()) put(kind, x, z, -Math.PI / 2 + tilt, 1, kind === 'stone_obelisk' ? .85 : 1);
  // the Pike plot: Andrew's mother, beside the open grave
  put('stone_pike', 247.4, 655.4, -Math.PI / 2);
  const run = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 3), yaw = Math.abs(x1 - x0) > 1 ? 0 : Math.PI / 2;
    for (let i = 0; i < n; i++) { const t = (i + .5) / n; put('fence', x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, yaw, len / n / 3); if (i % 4 === 0) put('pillar', x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n, 0, 1, .86); }
  };
  run(F.x0, F.z0, GATE[0], F.z0); run(F.x1, F.z0, GATE[1], F.z0); run(F.x0, F.z1, F.x1, F.z1); run(F.x0, F.z1, F.x0, F.z0); run(F.x1, F.z0, F.x1, F.z1);
  for (const x of GATE) put('pillar', x, F.z0, 0, 1, 1.1);
  put('arch', 250, F.z0);
  put('gate', GATE[0] + .12, F.z0 + .1, -1.9); put('gate', GATE[1] - .12, F.z0 + .1, -1.24);
  for (const [name, list] of Object.entries(bins)) {
    const g = mergeGeometries(list.some((q) => q.index) ? list.map((q) => q.index ? q.toNonIndexed() : q) : list);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mats()[name] || M.stone); mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    city.group.add(mesh); city.cullable.push(mesh);
  }
  // lettering on the gate, both sides, and on the Pike stone
  const sign = canvas(1024, 150, (x, w, h) => { x.clearRect(0, 0, w, h); x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '700 78px Georgia, "Times New Roman", serif'; x.fillStyle = '#d9a94e'; x.fillStyle = '#17171b'; x.beginPath(); x.roundRect(60, 8, w - 120, h - 16, 26); x.fill(); x.strokeStyle = '#b98b3c'; x.lineWidth = 5; x.stroke(); x.fillStyle = '#e8bb63'; x.lineWidth = 1; x.strokeText('Vance Funeral Home', w / 2, h / 2); x.fillText('Vance Funeral Home', w / 2, h / 2); });
  for (const s of [-1, 1]) { const d = decal(sign, 5.0, .73); d.position.set(250, y + 3.05, F.z0 + s * .05); d.rotation.y = s < 0 ? Math.PI : 0; city.group.add(d); }
  const p = decal(engraved([['PIKE', 110, '700 150px Georgia, serif'], ['Beloved wife and mother', 250, 'italic 400 38px Georgia, serif']], 512, 320), .78, .49);
  p.position.set(247.4 + .106, y + .72, 655.4); p.rotation.y = Math.PI / 2; city.group.add(p);
}
