import * as THREE from 'three';
import { rng } from './util.js';

// Building fronts, painted once at load. Each style is a 4x4 grid of window bays with random blinds,
// curtains and interiors, so neighbouring windows differ. A second map makes glass mirror the sky.
const CELL = 256;
const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); return `rgb(${Math.min(255, (n >> 16) * k)},${Math.min(255, (n >> 8 & 255) * k)},${Math.min(255, (n & 255) * k)})`; };

function grain(c, W, H, r, amt) {
  const im = c.getImageData(0, 0, W, H), d = im.data;
  const blot = Array.from({ length: 64 }, () => r());
  for (let i = 0; i < d.length; i += 4) {
    const px = (i >> 2) % W, py = ((i >> 2) / W) | 0;
    const k = 1 + (Math.random() - .5) * amt + (blot[((px >> 7) & 7) * 8 + ((py >> 7) & 7)] - .5) * amt * .25;
    d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
  }
  c.putImageData(im, 0, 0);
}
function pane(c, o, x, y, w, h, r, tint = [1, 1, 1]) {
  const g = c.createLinearGradient(x, y, x, y + h);
  const m = (a, b, d) => `rgb(${a * tint[0]},${b * tint[1]},${d * tint[2]})`;
  g.addColorStop(0, m(150, 182, 208)); g.addColorStop(.5, m(92, 120, 144)); g.addColorStop(1, m(54, 70, 84));
  c.fillStyle = g; c.fillRect(x, y, w, h);
  const k = r();
  if (k < .22) { // blinds
    const bh = h * (.3 + r() * .6); c.fillStyle = 'rgba(226,220,206,.78)'; c.fillRect(x, y, w, bh);
    c.fillStyle = 'rgba(90,84,74,.4)'; for (let q = 3; q < bh; q += 6) c.fillRect(x, y + q, w, 1.5);
  } else if (k < .42) { // curtains
    const col = ['rgba(236,228,214,.75)', 'rgba(150,120,104,.7)', 'rgba(120,140,150,.65)'][Math.floor(r() * 3)], cw = w * (.18 + r() * .2);
    c.fillStyle = col; c.fillRect(x, y, cw, h); c.fillRect(x + w - cw, y, cw, h);
  } else if (k < .5) { c.fillStyle = 'rgba(20,20,24,.5)'; c.fillRect(x, y, w, h); }
  c.fillStyle = 'rgba(0,0,0,.38)'; c.fillRect(x, y, w, Math.min(7, h * .1)); c.fillRect(x, y, Math.min(4, w * .05), h);
  o.fillStyle = k < .42 ? 'rgb(0,60,70)' : 'rgb(0,26,150)'; // glossy + partly metallic
  o.fillRect(x / 2, y / 2, w / 2, h / 2);
}
function windowAt(c, o, x, y, w, h, r, { frame = '#e9e4da', cols = 2, rows = 1, f = 7, sill = true, tint } = {}) {
  c.fillStyle = 'rgba(0,0,0,.30)'; c.fillRect(x - f - 2, y - f - 2, w + 2 * f + 8, h + 2 * f + 8);
  c.fillStyle = frame; c.fillRect(x - f, y - f, w + 2 * f, h + 2 * f);
  const pw = (w - (cols - 1) * f * .7) / cols, ph = (h - (rows - 1) * f * .7) / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) pane(c, o, x + i * (pw + f * .7), y + j * (ph + f * .7), pw, ph, r, tint);
  if (sill) {
    c.fillStyle = '#f2ede4'; c.fillRect(x - f - 8, y + h + f, w + 2 * f + 16, 9);
    c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(x - f - 8, y + h + f + 9, w + 2 * f + 16, 7);
  }
}
function bricks(c, x, y, w, h, r, base) {
  c.fillStyle = shade(base, .72); c.fillRect(x, y, w, h);
  for (let j = 0; j * 11 < h; j++) for (let i = -1; i * 26 < w; i++) { c.fillStyle = shade(base, .84 + r() * .3); c.fillRect(x + i * 26 + (j % 2) * 13 + 1, y + j * 11 + 1, 24, 9); }
}

const SHOPS = [['LIQUOR', '#b3202a', '#fff'], ['TACOS EL REY', '#e8a317', '#2a1a08'], ['PAWN & LOAN', '#1f5fa8', '#ffe45c'], ['SUNSET DONUTS', '#e66a9c', '#fff'], ['NAILS', '#7b3fa0', '#fff'], ['24 HR LAUNDRY', '#1d7a6e', '#fff'], ['VINYL VAULT', '#222428', '#ff8a3d'], ['GYM', '#c9c9c9', '#b3202a']];

const STYLES = {
  // Spanish-style stucco house
  stucco: { bay: 4, floor: 3.2, wall: '#f3ece0', draw(c, o, x, y, r) {
    if (r() > .82) return;
    const w = 78 + r() * 34;
    windowAt(c, o, x + 128 - w / 2, y + 70, w, 96, r);
    if (r() < .4) {
      const col = ['#4c6a5a', '#6a3b30', '#3f566e'][Math.floor(r() * 3)];
      for (const s of [x + 128 - w / 2 - 32, x + 128 + w / 2 + 9]) {
        c.fillStyle = col; c.fillRect(s, y + 62, 23, 112);
        c.fillStyle = 'rgba(0,0,0,.18)'; for (let q = 0; q < 112; q += 7) c.fillRect(s, y + 62 + q, 23, 2);
      }
    }
  } },
  // apartments with balconies
  apartment: { bay: 4.2, floor: 3.1, wall: '#efe7da', draw(c, o, x, y, r) {
    windowAt(c, o, x + 46, y + 44, 164, 150, r, { cols: 3, sill: false, frame: '#d9d4ca' });
    c.fillStyle = 'rgba(0,0,0,.30)'; c.fillRect(x + 18, y + 214, 220, 26);
    c.fillStyle = '#d8d1c4'; c.fillRect(x + 18, y + 204, 220, 14);
    c.fillStyle = '#34363a'; c.fillRect(x + 20, y + 142, 216, 5);
    for (let q = 0; q <= 216; q += 12) c.fillRect(x + 20 + q, y + 142, 2.5, 62);
  } },
  // pastel beach art-deco
  deco: { bay: 4, floor: 3.3, wall: '#f4f0e8', draw(c, o, x, y, r) {
    c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(x, y + 4, 256, 12); c.fillRect(x, y + 24, 256, 6);
    c.fillStyle = 'rgba(0,0,0,.12)'; c.fillRect(x, y + 16, 256, 4);
    windowAt(c, o, x + 42, y + 70, 172, 110, r, { cols: 3, rows: 2, frame: '#fbfbf8', f: 5, sill: false });
    c.fillStyle = '#ffffff'; c.fillRect(x + 24, y + 54, 208, 12);
    c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x + 24, y + 66, 208, 8);
  } },
  // ribbon-window office
  office: { bay: 3.8, floor: 3.8, wall: '#c9c2b6', draw(c, o, x, y, r) {
    c.fillStyle = 'rgba(0,0,0,.10)'; c.fillRect(x, y + 4, 256, 3); c.fillRect(x + 127, y, 2, 58);
    c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(x, y + 66, 256, 132);
    c.fillStyle = '#54585d'; c.fillRect(x, y + 70, 256, 124);
    pane(c, o, x + 4, y + 76, 121, 112, r); pane(c, o, x + 131, y + 76, 121, 112, r);
    c.fillStyle = '#e0dad0'; c.fillRect(x, y + 194, 256, 9);
    c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(x, y + 203, 256, 7);
  } },
  // curtain-wall tower
  glass: { bay: 3.2, floor: 4, wall: '#39424c', draw(c, o, x, y, r) {
    c.fillStyle = '#4e5d6b'; c.fillRect(x, y, 256, 256);
    o.fillStyle = 'rgb(0,70,120)'; o.fillRect(x / 2, y / 2, 128, 128);
    const t = [.86 + r() * .16, .95 + r() * .1, 1 + r() * .12];
    for (const s of [0, 1]) {
      pane(c, o, x + 4 + s * 128, y + 6, 120, 186, () => (r() < .9 ? .9 : r() * .4), t);
      const g = c.createLinearGradient(0, y + 198, 0, y + 250); g.addColorStop(0, '#5a6b7a'); g.addColorStop(1, '#465462');
      c.fillStyle = g; c.fillRect(x + 4 + s * 128, y + 198, 120, 52);
      o.fillStyle = 'rgb(0,60,110)'; o.fillRect((x + 4 + s * 128) / 2, (y + 198) / 2, 60, 26);
    }
    c.fillStyle = '#a8b2ba'; c.fillRect(x, y, 3, 256); c.fillRect(x + 127, y, 3, 256);
    c.fillStyle = '#8b959e'; c.fillRect(x, y + 192, 256, 5); c.fillRect(x, y + 250, 256, 6);
  } },
  // bronze tower with pale vertical fins
  fins: { bay: 3, floor: 3.9, wall: '#d8d2c6', draw(c, o, x, y) {
    for (const s of [0, 1]) pane(c, o, x + 22 + s * 128, y, 84, 214, () => .9, [.62, .58, .52]);
    c.fillStyle = '#b4ad9f'; c.fillRect(x, y + 214, 256, 42);
    c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x, y + 214, 256, 6);
    for (const s of [0, 1]) {
      c.fillStyle = '#ece6da'; c.fillRect(x + s * 128 - 2, y, 18, 256);
      c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(x + s * 128 + 16, y, 6, 256);
    }
  } },
  // old brick walk-up
  brick: { bay: 3.4, floor: 3.5, wall: '#a0654e', pre(c, W, H, r) { bricks(c, 0, 0, W, H, r, '#a5694f'); }, draw(c, o, x, y, r) {
    c.fillStyle = '#d8cdb8'; c.fillRect(x + 66, y + 36, 124, 18);
    windowAt(c, o, x + 78, y + 58, 100, 140, r, { cols: 1, rows: 2, frame: '#e6dfd0' });
  } },
};

function finish(a, b, bay, floor, nx, ny) {
  const T = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const orm = T(b, false);
  const m = new THREE.MeshStandardMaterial({ map: T(a, true), roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, vertexColors: true });
  m.userData = { bay, floor, nx, ny };
  return m;
}
function material(S, seed) {
  const r = rng(seed), n = 4, W = CELL * n;
  const a = document.createElement('canvas'); a.width = a.height = W;
  const b = document.createElement('canvas'); b.width = b.height = W / 2;
  const c = a.getContext('2d', { willReadFrequently: true }), o = b.getContext('2d');
  c.fillStyle = S.wall; c.fillRect(0, 0, W, W);
  o.fillStyle = 'rgb(0,232,0)'; o.fillRect(0, 0, W / 2, W / 2);
  if (S.pre) S.pre(c, W, W, r);
  grain(c, W, W, r, .07);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const g = c.createLinearGradient(0, j * CELL, 0, (j + 1) * CELL); g.addColorStop(0, 'rgba(0,0,0,.07)'); g.addColorStop(.2, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(i * CELL, j * CELL, CELL, CELL);
    S.draw(c, o, i * CELL, j * CELL, r);
  }
  return finish(a, b, S.bay, S.floor, n, n);
}
function shopMaterial() {
  const n = SHOPS.length, W = CELL * n, H = CELL, r = rng(77);
  const a = document.createElement('canvas'); a.width = W; a.height = H;
  const b = document.createElement('canvas'); b.width = W / 2; b.height = H / 2;
  const c = a.getContext('2d'), o = b.getContext('2d');
  o.fillStyle = 'rgb(0,220,0)'; o.fillRect(0, 0, W, H);
  SHOPS.forEach(([name, bg, fg], i) => {
    const x = i * CELL;
    c.fillStyle = ['#d9d2c4', '#b9b2a6', '#8d8a86', '#e6ded0'][i % 4]; c.fillRect(x, 0, CELL, H);
    c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(x + 8, 16, 242, 52);
    c.fillStyle = bg; c.fillRect(x + 6, 12, 244, 50);
    c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
    let fs = 38; do { fs -= 2; c.font = `900 ${fs}px "Arial Black", Impact, sans-serif`; } while (c.measureText(name).width > 226);
    c.fillText(name, x + 128, 39);
    // display window with goods, and a door
    c.fillStyle = '#2b2d30'; c.fillRect(x + 12, 84, 152, 146); pane(c, o, x + 17, 89, 142, 136, () => .9);
    for (let q = 0; q < 5; q++) { c.fillStyle = `hsla(${Math.floor(r() * 360)},45%,55%,.55)`; const bw = 12 + r() * 18, bh = 18 + r() * 44; c.fillRect(x + 22 + q * 27, 222 - bh, bw, bh); }
    c.fillStyle = 'rgba(240,235,220,.85)'; c.fillRect(x + 28, 100, 30, 40); c.fillStyle = bg; c.fillRect(x + 31, 104, 24, 12);
    c.fillStyle = '#2b2d30'; c.fillRect(x + 176, 84, 66, 168); pane(c, o, x + 184, 92, 50, 130, () => .9);
    c.fillStyle = '#c9c4b8'; c.fillRect(x + 226, 160, 4, 26);
    c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(x + 4, 230, 164, 26);
    c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(x, 68, CELL, 8); c.fillRect(x, 0, 3, H);
  });
  return finish(a, b, 5, 4.6, n, 1);
}
export const FACADES = [...Object.keys(STYLES), 'shop'];
export function buildFacadeMaterials() {
  const out = { shop: shopMaterial() };
  let s = 10;
  for (const [k, S] of Object.entries(STYLES)) out[k] = material(S, s++);
  return out;
}
