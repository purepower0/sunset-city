import * as THREE from 'three';
import { assets } from './assets.js';

// Facade textures are generated once at load: a real photo-scanned wall (Poly Haven)
// with painted windows on top. One texture tile = one window bay x one floor.
// A matching roughness map makes glass glossy (reflects the HDRI sky) and walls matte.
const PX = 256; // pixels per metre / 64  -> tile is BAY*64 wide

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function wallBase(ctx, w, h, imgId, metres, tint) {
  const img = assets.img[imgId];
  // the photo covers ~2m; draw it repeated so it matches real-world scale
  const step = Math.round((w / metres.w) * 2.2);
  for (let x = 0; x < w; x += step) for (let y = 0; y < h; y += step) ctx.drawImage(img, x, y, step, step);
  if (tint) { ctx.fillStyle = tint; ctx.globalCompositeOperation = 'multiply'; ctx.fillRect(0, 0, w, h); ctx.globalCompositeOperation = 'source-over'; }
}

function glassGradient(ctx, x, y, w, h, top, bottom) {
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, top); g.addColorStop(1, bottom);
  ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
}

function make(style) {
  const S = style;
  const W = Math.round(S.bay * 64), H = Math.round(S.floor * 64);
  const col = canvas(W, H), rough = canvas(W, H);
  const c = col.getContext('2d'), r = rough.getContext('2d');
  r.fillStyle = '#e6e6e6'; r.fillRect(0, 0, W, H); // walls rough
  if (S.wall) wallBase(c, W, H, S.wall, { w: S.bay }, S.tint);
  else { c.fillStyle = S.wallColor; c.fillRect(0, 0, W, H); }
  const m = 64; // px per metre
  for (const win of S.windows) {
    const x = win.x * m, y = win.y * m, w = win.w * m, h = win.h * m;
    // frame
    c.fillStyle = S.frame; c.fillRect(x - 4, y - 4, w + 8, h + 8);
    glassGradient(c, x, y, w, h, S.glassTop, S.glassBottom);
    // mullions
    c.fillStyle = S.frame;
    if (win.split) for (let i = 1; i < win.split; i++) c.fillRect(x + (w * i) / win.split - 2, y, 4, h);
    if (win.hsplit) c.fillRect(x, y + h * win.hsplit - 2, w, 4);
    // a few windows have blinds pulled down (breaks repetition up close)
    if (S.blinds) { c.fillStyle = 'rgba(230,225,210,0.55)'; c.fillRect(x, y, w, h * 0.35); }
    // sill
    if (S.sill) { c.fillStyle = 'rgba(255,255,255,0.8)'; c.fillRect(x - 8, y + h + 4, w + 16, 6); }
    r.fillStyle = '#141414'; r.fillRect(x, y, w, h); // glass: glossy
  }
  if (S.band) { c.fillStyle = S.band; c.fillRect(0, H - 10, W, 10); }
  if (S.sign) {
    // sign band across the top of the shopfront: white so the per-building tint colours it
    c.fillStyle = '#f4f4f4'; c.fillRect(0, 0, W, 64 * 0.95);
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(0, 64 * 0.95, W, 5);
    // abstract lettering blocks
    c.fillStyle = 'rgba(20,20,20,0.75)';
    for (let x = 30; x < W - 40; x += 26 + (x % 3) * 6) c.fillRect(x, 18, 16 + (x % 5) * 3, 24);
    r.fillStyle = '#9a9a9a'; r.fillRect(0, 0, W, 64);
  }
  if (S.balcony) {
    const by = (S.windows[0].y + S.windows[0].h) * 64 - 6;
    c.fillStyle = 'rgba(30,30,32,0.9)';
    c.fillRect(0.4 * 64, by - 52, (S.bay - 0.8) * 64, 5); // rail
    for (let x = 0.4 * 64; x <= (S.bay - 0.4) * 64; x += 12) c.fillRect(x, by - 52, 3, 52);
    c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(0.3 * 64, by, (S.bay - 0.6) * 64, 10); // slab shadow
  }
  const map = new THREE.CanvasTexture(col);
  map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const rmap = new THREE.CanvasTexture(rough);
  rmap.wrapS = rmap.wrapT = THREE.RepeatWrapping;
  map.anisotropy = rmap.anisotropy = 4;
  return { map, rmap, bay: S.bay, floor: S.floor };
}

export const FACADE_STYLES = {
  // residential stucco house, one window per 4m bay
  stucco: { bay: 4, floor: 3.2, wall: 'white_stucco', tint: null, frame: '#f4f1ea', glassTop: '#43505e', glassBottom: '#1b222b', sill: true,
    windows: [{ x: 1.3, y: 0.9, w: 1.4, h: 1.4, split: 2 }] },
  // mid-rise office: concrete panels with ribbon windows
  office: { bay: 3.6, floor: 3.6, wall: 'concrete_tile_facade', frame: '#3a3d42', glassTop: '#5c7088', glassBottom: '#26313d', band: 'rgba(0,0,0,0.15)',
    windows: [{ x: 0.25, y: 1.0, w: 3.1, h: 1.7, split: 2 }] },
  // downtown curtain-wall tower
  glass: { bay: 3, floor: 3.8, wall: null, wallColor: '#4a5561', frame: '#2b3138', glassTop: '#7f9bb3', glassBottom: '#33475a',
    windows: [{ x: 0.08, y: 0.25, w: 2.84, h: 3.3, split: 1, hsplit: 0.8 }] },
  // older brick-tile commercial building
  brick: { bay: 3.5, floor: 3.4, wall: 'rectangular_facade_tiles', frame: '#e8e2d6', glassTop: '#4b5866', glassBottom: '#1d252e', sill: true, blinds: true,
    windows: [{ x: 0.9, y: 0.8, w: 1.7, h: 1.8, split: 2, hsplit: 0.3 }] },
};

// ground-floor shops: big display windows, a door, and a sign band (tinted per building by vertex colour)
FACADE_STYLES.shop = { bay: 5, floor: 4.6, wall: 'concrete_tile_facade', frame: '#e9e9e9', glassTop: '#3e4a56', glassBottom: '#151b22',
  windows: [{ x: 0.3, y: 1.25, w: 3.0, h: 3.0, split: 2, hsplit: 0.12 }, { x: 3.65, y: 1.55, w: 1.1, h: 2.7, split: 1 }], band: null, sign: true };
// apartments: window + small balcony railing on every bay
FACADE_STYLES.apartment = { bay: 4.2, floor: 3.1, wall: 'white_stucco', frame: '#ddd8cf', glassTop: '#4a5664', glassBottom: '#1c232c', sill: false, balcony: true, blinds: true,
  windows: [{ x: 0.7, y: 0.45, w: 2.8, h: 2.0, split: 3 }] };

export function buildFacadeMaterials() {
  const out = {};
  for (const [k, s] of Object.entries(FACADE_STYLES)) {
    const t = make(s);
    const m = new THREE.MeshStandardMaterial({ map: t.map, roughnessMap: t.rmap, roughness: 1, metalness: k === 'glass' ? 0.25 : 0, vertexColors: true });
    m.userData = { bay: t.bay, floor: t.floor };
    out[k] = m;
  }
  return out;
}
