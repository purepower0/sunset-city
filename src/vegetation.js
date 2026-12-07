import * as THREE from 'three';
import { rng } from './util.js';

// Trees built from textured leaf cards. Leaf normals point outward/up (like a ball), which makes flat cards
// shade like soft foliage instead of paper.
function leafTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), rng(5));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const col = (r, a, b) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * r())).join(',')})`;

// long feather frond (date palm)
const feather = () => leafTexture(512, 192, (x, r) => {
  x.lineCap = 'round';
  for (let k = 0; k < 2; k++) for (let i = 0; i < 92; i++) {
    const u = i / 92, px = 14 + u * 486, len = 88 * Math.sin(Math.PI * Math.min(1, .16 + u * .86)) + 6;
    x.strokeStyle = col(r, [52, 92, 34], [112, 150, 60]); x.lineWidth = 4.6 - u * 2;
    for (const s of [-1, 1]) { x.beginPath(); x.moveTo(px, 96); x.quadraticCurveTo(px + 22, 96 + s * len * .55, px + 34 + r() * 10, 96 + s * len * (.85 + r() * .15)); x.stroke(); }
  }
  x.strokeStyle = '#8d9450'; x.lineWidth = 6; x.beginPath(); x.moveTo(0, 96); x.lineTo(506, 96); x.stroke();
});
// round fan leaf (tall skinny LA palm)
const fan = () => leafTexture(256, 256, (x, r) => {
  x.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const a = -1.5 + 3.0 * (i / 69), L = 190 + r() * 46;
    x.strokeStyle = col(r, [56, 96, 40], [122, 154, 70]); x.lineWidth = 6;
    x.beginPath(); x.moveTo(6, 128); x.quadraticCurveTo(80, 128 + Math.sin(a) * 60, 6 + Math.cos(a) * L, 128 + Math.sin(a) * L * .62); x.stroke();
  }
});
// clump of broad leaves
const clump = () => leafTexture(256, 256, (x, r) => {
  for (let i = 0; i < 150; i++) {
    const a = r() * 6.28, d = Math.sqrt(r()) * 108, px = 128 + Math.cos(a) * d, py = 128 + Math.sin(a) * d;
    x.fillStyle = col(r, [42, 78, 30], [118, 152, 66]);
    x.beginPath(); x.ellipse(px, py, 15 + r() * 8, 6.5 + r() * 3, r() * 6.28, 0, 6.28); x.fill();
  }
});

// a strip of quads bent along a curve; V-folded so it has volume
function strip(out, { yaw, pitch, len, wid, droop, segs, base, fold }) {
  const { pos, nrm, uv, idx } = out, cy = Math.cos(yaw), sy = Math.sin(yaw);
  for (const side of [-1, 1]) {
    const o = pos.length / 3; let x = 0, y = 0, a = pitch;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, w = wid * (1 - .15 * t) * .5, ex = side * w, ey = y + fold * w;
      for (const [px, py, v] of [[0, y, .5], [ex, ey, side > 0 ? 1 : 0]]) {
        pos.push(base[0] + x * cy - px * sy, base[1] + py, base[2] + x * sy + px * cy);
        nrm.push(cy * .45 - px * sy * .3, .9, sy * .45 + px * cy * .3); uv.push(t, v);
      }
      x += Math.cos(a) * len / segs; y += Math.sin(a) * len / segs; a -= droop / segs;
    }
    for (let s = 0; s < segs; s++) { const k = o + s * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
}
function toGeo({ pos, nrm, uv, idx }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.normalizeNormals(); return g;
}
const buf = () => ({ pos: [], nrm: [], uv: [], idx: [] });
const leafMat = (map) => new THREE.MeshLambertMaterial({ map, alphaTest: .42, side: THREE.DoubleSide });

function trunk(r0, r1, h, bend, ringed) {
  const g = new THREE.CylinderGeometry(r1, r0, h, 7, 8, true).translate(0, h / 2, 0), p = g.attributes.position, c = [];
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / h; p.setX(i, p.getX(i) + bend * t * t);
    const k = ringed ? .85 + .25 * ((Math.round(t * 8) % 2)) : .9 + .2 * t;
    c.push(...(ringed ? [.23 * k, .18 * k, .13 * k] : [.11 * k, .08 * k, .055 * k]));
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals();
  return g;
}

export function treeKinds() {
  const bark = new THREE.MeshLambertMaterial({ vertexColors: true });
  const r = rng(21), kinds = [];
  // 1. tall skinny fan palm: the LA skyline tree, with a brown skirt of dead leaves
  {
    const H = 13, B = .5, f = buf(), dead = buf();
    for (let i = 0; i < 26; i++) strip(f, { yaw: i * 2.4 + r() * .4, pitch: 1.25 - (i / 26) * 1.9, len: 1.55 + r() * .35, wid: 1.5, droop: .9, segs: 2, base: [B, H, 0], fold: .35 });
    for (let i = 0; i < 10; i++) strip(dead, { yaw: i * .63, pitch: -1.1, len: 1.5, wid: 1.0, droop: .5, segs: 1, base: [B, H - .1, 0], fold: .2 });
    const t = fan(), dm = leafMat(t); dm.color.set(0xb08a58);
    kinds.push({ parts: [[trunk(.24, .13, H, B, true), bark], [toGeo(f), leafMat(t)], [toGeo(dead), dm]], r: .25 });
  }
  // 2. stout date palm with long arching fronds
  {
    const H = 6.5, B = .25, f = buf();
    for (let i = 0; i < 24; i++) strip(f, { yaw: i * 2.4 + r() * .3, pitch: 1.2 - (i / 24) * 1.35, len: 3.4 + r() * .5, wid: 1.25, droop: 1.5 + r() * .3, segs: 5, base: [B, H, 0], fold: .5 });
    kinds.push({ parts: [[trunk(.34, .27, H, B, true), bark], [toGeo(f), leafMat(feather())]], r: .35 });
  }
  // 3. round shade tree
  {
    const f = buf(), H = 3;
    // several overlapping leaf balls make an uneven, natural crown
    const balls = [[0, H + 2.5, 0, 1.45], [1.15, H + 1.5, .4, 1.1], [-1.0, H + 1.35, .7, 1.15], [.1, H + 1.3, -1.2, 1.15], [-.5, H + 3.4, -.3, .95], [.75, H + 2.9, .9, .9]];
    for (let i = 0; i < 60; i++) {
      const [bx, by, bz, br] = balls[i % balls.length], v = 1 - 2 * ((i * .618) % 1), a = i * 2.39996, q = Math.sqrt(1 - v * v), n = [Math.cos(a) * q, v, Math.sin(a) * q], rad = br * (.75 + r() * .3);
      const c = [bx + n[0] * rad, by + n[1] * rad * .85, bz + n[2] * rad], sz = .72 + r() * .35;
      const up = Math.abs(n[1]) > .9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), N = new THREE.Vector3(...n).add(new THREE.Vector3(r() - .5, r() - .5, r() - .5).multiplyScalar(.9)).normalize();
      const U = new THREE.Vector3().crossVectors(up, N).normalize(), V = new THREE.Vector3().crossVectors(N, U), o = f.pos.length / 3;
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { f.pos.push(c[0] + (U.x * su + V.x * sv) * sz, c[1] + (U.y * su + V.y * sv) * sz, c[2] + (U.z * su + V.z * sv) * sz); f.nrm.push(n[0], n[1] + .35, n[2]); f.uv.push((su + 1) / 2, (sv + 1) / 2); }
      f.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    kinds.push({ parts: [[trunk(.2, .13, H + .6, .1, false), bark], [toGeo(f), leafMat(clump())]], r: .25 });
  }
  // 4. cypress: a tall dark flame of a tree
  {
    const f = buf(), H = 7.2;
    for (let i = 0; i < 64; i++) {
      const t = (i + .5) / 64, y = .5 + t * H, w = .78 * Math.pow(Math.sin(Math.PI * (.14 + t * .84)), .8) + .05, a = i * 2.39996, n = [Math.cos(a), .25, Math.sin(a)], c = [n[0] * w * .72, y, n[2] * w * .72], sz = .46 + w * .3;
      const U = new THREE.Vector3(-Math.sin(a), (r() - .5) * .4, Math.cos(a)).normalize(), V = new THREE.Vector3(n[0] * -.28, 1, n[2] * -.28).normalize(), o = f.pos.length / 3;
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { f.pos.push(c[0] + (U.x * su * .75 + V.x * sv * 1.35) * sz, c[1] + (U.y * su + V.y * sv * 1.35) * sz, c[2] + (U.z * su * .75 + V.z * sv * 1.35) * sz); f.nrm.push(n[0], .35, n[2]); f.uv.push((su + 1) / 2, (sv + 1) / 2); }
      f.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const m = leafMat(kinds[2].parts[1][1].map); m.color.set(0x8ba183);
    kinds.push({ parts: [[trunk(.16, .1, 2, 0, false), bark], [toGeo(f), m]], r: .3 });
  }
  return kinds;
}
