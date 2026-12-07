import * as THREE from 'three';
import { rng } from './util.js';

// Small procedural, seamlessly tiling textures. No downloads, and far cheaper to draw than photo sets.
const cache = {};

// tileable value noise on an n x n lattice, sampled into an S x S array
function tileNoise(S, n, r) {
  const g = Float32Array.from({ length: n * n }, () => r());
  const out = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const fx = (x / S) * n, fy = (y / S) * n, ix = Math.floor(fx), iy = Math.floor(fy);
    let u = fx - ix, v = fy - iy; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    const a = g[iy * n + ix], b = g[iy * n + (ix + 1) % n], c = g[((iy + 1) % n) * n + ix], d = g[((iy + 1) % n) * n + (ix + 1) % n];
    out[y * S + x] = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  return out;
}
function paint(S, seed, octaves, fn) {
  const r = rng(seed), layers = octaves.map((n) => tileNoise(S, n, r));
  const c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), im = x.createImageData(S, S), d = im.data, v = new Array(layers.length);
  for (let i = 0; i < S * S; i++) {
    for (let k = 0; k < v.length; k++) v[k] = layers[k][i];
    const p = fn(v, r(), i % S, (i / S) | 0);
    d[i * 4] = p[0]; d[i * 4 + 1] = p[1]; d[i * 4 + 2] = p[2]; d[i * 4 + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  return c;
}
const DEFS = {
  asphalt: () => paint(512, 1, [4, 16, 128], ([a, b, c], n) => { const v = 92 + (a - .5) * 16 + (b - .5) * 12 + (c - .5) * 22 + (n - .5) * 22 + (n > .985 ? 26 : 0); return [v, v, v + 2]; }),
  sidewalk: () => {
    const c = paint(512, 2, [4, 24, 128], ([a, b, d], n) => { const v = 190 + (a - .5) * 20 + (b - .5) * 12 + (d - .5) * 12 + (n - .5) * 12; return [v, v - 3, v - 11]; });
    const x = c.getContext('2d');
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      x.fillStyle = `rgba(0,0,0,${[0, .05, .07, .02][i * 2 + j]})`; x.fillRect(i * 256, j * 256, 256, 256);
      x.fillStyle = 'rgba(60,56,50,.55)'; x.fillRect(i * 256, j * 256, 256, 4); x.fillRect(i * 256, j * 256, 4, 256);
      x.fillStyle = 'rgba(255,255,255,.18)'; x.fillRect(i * 256, j * 256 + 4, 256, 2); x.fillRect(i * 256 + 4, j * 256, 2, 256);
    }
    return c;
  },
  concrete: () => paint(256, 3, [3, 12, 64], ([a, b, c], n) => { const v = 196 + (a - .5) * 26 + (b - .5) * 14 + (c - .5) * 10 + (n - .5) * 10; return [v, v - 2, v - 7]; }),
  stucco: () => paint(256, 4, [3, 32, 96], ([a, b, c], n) => { const v = 236 + (a - .5) * 12 + (b - .5) * 12 + (c - .5) * 14 + (n - .5) * 10; return [v, v - 2, v - 6]; }),
  grass: () => paint(512, 5, [5, 32, 128, 256], ([a, b, c, d], n) => { const v = .72 + (a - .5) * .28 + (b - .5) * .25 + (c - .5) * .45 + (d - .5) * .3 + (n - .5) * .14; return [108 * v + 10 * a, 132 * v, 66 * v]; }), // sun-dried Californian lawn
  hedge: () => paint(256, 6, [12, 40, 110], ([a, b, c], n) => { const v = .25 + a * .35 + b * .5 + c * .45 + (n - .5) * .1; return [62 * v, 104 * v, 44 * v]; }),
  sand: () => paint(512, 7, [4, 20, 90], ([a, b, c], n, x, y) => { const rip = Math.sin((y / 512 + a * .12 + b * .03) * Math.PI * 44) * .022; const v = 1 + (a - .5) * .08 + (b - .5) * .06 + (c - .5) * .05 + (n - .5) * .06 + rip; return [234 * v, 212 * v, 170 * v]; }),
  wood: () => {
    const c = paint(256, 8, [4, 64], ([a, b], n, x) => { const v = .8 + (b - .5) * .12 + Math.sin(x * .5 + a * 8) * .04 + (n - .5) * .06; return [168 * v, 132 * v, 96 * v]; });
    const x = c.getContext('2d'); x.fillStyle = 'rgba(30,18,8,.6)'; for (let i = 0; i < 8; i++) x.fillRect(0, i * 32, 256, 3);
    return c;
  },
  tiles: () => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d'), r = rng(9);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const g = x.createLinearGradient(i * 32, 0, i * 32 + 32, 0), k = .82 + r() * .3;
      const col = (m) => `rgb(${178 * m * k},${92 * m * k},${62 * m * k})`;
      g.addColorStop(0, col(.5)); g.addColorStop(.45, col(1.12)); g.addColorStop(1, col(.45)); x.fillStyle = g; x.fillRect(i * 32, j * 32, 32, 32);
      x.fillStyle = 'rgba(0,0,0,.32)'; x.fillRect(i * 32, j * 32, 32, 5);
    }
    return c;
  },
};
export function tex(id) {
  if (cache[id]) return cache[id];
  const t = new THREE.CanvasTexture(DEFS[id]());
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return (cache[id] = t);
}
// material whose texture repeats every `size` metres (geometry UVs are in metres)
export function ground(id, size, color = 0xffffff, rough = 0.92) {
  const map = tex(id).clone(); map.repeat.set(1 / size, 1 / size); map.needsUpdate = true;
  void rough;
  return new THREE.MeshLambertMaterial({ map, color }); // matte + cheap: these surfaces fill most of the screen
}
