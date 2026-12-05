import * as THREE from 'three';
import { GeoBuilder } from './geo.js';
import { pbr, assets } from './assets.js';
import { buildFacadeMaterials } from './facades.js';
import { rng } from './util.js';

// ---------------------------------------------------------------- layout constants
export const N = 12;          // blocks per side
export const P = 100;         // road-centre spacing (m)
export const RW = 9.5;        // road half width: 2 traffic lanes + a parking lane each way
export const SW = 4.5;        // sidewalk width
export const CURB = 0.15;     // sidewalk height
export const SIZE = N * P;    // 1200 m city
export const BEACH_Z = SIZE + RW;   // sand starts here
export const SHORE_Z = SIZE + 110;  // water starts here
export const LANES = [1.75, 5.25];  // lane centre offsets to the right of travel direction
export const PARK = 8.2;            // parking lane centre
const CHUNK = 3;              // blocks per chunk side
const FACADES = ['stucco', 'office', 'glass', 'brick', 'shop', 'apartment'];

export function districtOf(bx, bz) {
  if (bz === N - 1) return 'beach';
  const d = Math.max(Math.abs(bx - 5.5), Math.abs(bz - 5));
  if (d <= 1.5) return 'downtown';
  if (d <= 3) return 'midtown';
  return 'residential';
}

const TINTS = {
  stucco: [[1, 0.97, 0.9], [0.98, 0.88, 0.76], [0.93, 0.95, 0.98], [1, 0.92, 0.84], [0.88, 0.93, 0.86], [1, 0.86, 0.8], [0.96, 0.96, 0.96], [0.98, 0.83, 0.7]],
  office: [[1, 1, 1], [0.92, 0.9, 0.86], [0.85, 0.87, 0.9], [0.8, 0.78, 0.74]],
  glass: [[1, 1, 1], [0.82, 0.94, 1], [0.95, 0.9, 0.8], [0.78, 0.9, 0.86], [0.7, 0.75, 0.82]],
  brick: [[1, 1, 1], [0.95, 0.85, 0.8], [0.9, 0.9, 0.9], [0.85, 0.75, 0.68]],
  apartment: [[1, 0.97, 0.9], [0.98, 0.9, 0.8], [0.9, 0.93, 0.97], [0.96, 0.85, 0.8], [0.85, 0.9, 0.84]],
  // sign colours for shopfronts
  shop: [[0.85, 0.2, 0.18], [0.15, 0.35, 0.7], [0.95, 0.75, 0.2], [0.2, 0.55, 0.35], [0.95, 0.95, 0.95], [0.6, 0.25, 0.55], [0.95, 0.5, 0.15], [0.12, 0.12, 0.12]],
};

export class City {
  constructor(scene, physics, quality) {
    this.scene = scene; this.physics = physics; this.quality = quality;
    this.group = new THREE.Group(); scene.add(this.group);
    this.group.userData.cullable = [];
    this.r = rng(1337);
    this.blocks = [];       // {bx,bz,x0,z0,x1,z1,district,park}
    this.colliders = [];
    this.cullable = [];
    this.palms = []; this.lights = [];
    this.props = {};        // prop id -> list of matrices
    this.awnings = [];
    this.signal = { t: 0, A: 'green', B: 'red' };
    this.mats = {
      asphalt: pbr('asphalt_02', { size: 6, color: 0x8a8a8a, normalScale: 0.7 }),
      sidewalk: pbr('concrete_pavement', { size: 2.2, color: 0xdedad2 }),
      curb: pbr('concrete_pavement', { size: 1.2, color: 0xbab6ae }),
      driveway: pbr('concrete_pavement', { size: 3, color: 0xcfc9bd }),
      grass: pbr('leafy_grass', { size: 3 }),
      hedge: pbr('leafy_grass', { size: 0.8, color: 0x7a9a5a, normalScale: 1.5 }),
      sand: pbr('coast_sand_01', { size: 5 }),
      roofFlat: pbr('concrete_pavement', { size: 6, color: 0x8d8a84 }),
      trim: pbr('concrete_pavement', { size: 2, color: 0xe6e1d8 }),
      roofClay: pbr('clay_roof_tiles', { size: 2.5 }),
      wall: pbr('white_stucco', { size: 2, color: 0xe8dfcf }),
      ...buildFacadeMaterials(),
    };
    this.build();
  }

  P(id, x, y, z, yaw = 0, s = 1) {
    (this.props[id] ||= []).push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(s, s, s)));
  }

  build() {
    const chunks = new Map();
    const get = (bx, bz, key) => {
      const ck = `${Math.floor(bx / CHUNK)},${Math.floor(bz / CHUNK)}`;
      if (!chunks.has(ck)) chunks.set(ck, {});
      const c = chunks.get(ck);
      if (!c[key]) c[key] = new GeoBuilder(FACADES.includes(key) || key === 'awning');
      return c[key];
    };
    for (let bx = 0; bx < N; bx++) for (let bz = 0; bz < N; bz++) this.buildBlock(bx, bz, (k) => get(bx, bz, k));
    this.mats.awning = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
    for (const c of chunks.values()) {
      for (const [k, b] of Object.entries(c)) {
        const mesh = new THREE.Mesh(b.geometry(), this.mats[k]);
        mesh.castShadow = !['sidewalk', 'grass', 'driveway', 'sand'].includes(k);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
        this.cullable.push(mesh);
      }
    }
    this.buildGround();
    this.buildMarkings();
    this.buildPalms();
    this.buildStreetLights();
    this.buildTrafficLights();
    this.buildProps();
    this.buildHills();
    this.buildColliders();
  }

  // ---------------------------------------------------------------- blocks
  buildBlock(bx, bz, B) {
    const r = this.r;
    const x0 = bx * P + RW, z0 = bz * P + RW, x1 = (bx + 1) * P - RW, z1 = (bz + 1) * P - RW;
    const district = districtOf(bx, bz);
    const park = district === 'residential' && r() < 0.08;
    const blk = { bx, bz, x0, z0, x1, z1, district, park };
    this.blocks.push(blk);
    // sidewalk slab with a raised concrete curb around the edge
    B('sidewalk').box(x0 + 0.3, 0, z0 + 0.3, x1 - 0.3, CURB, z1 - 0.3, null);
    const curb = B('curb');
    curb.box(x0, 0, z0, x1, CURB + 0.01, z0 + 0.3, null); curb.box(x0, 0, z1 - 0.3, x1, CURB + 0.01, z1, null);
    curb.box(x0, 0, z0 + 0.3, x0 + 0.3, CURB + 0.01, z1 - 0.3, null); curb.box(x1 - 0.3, 0, z0 + 0.3, x1, CURB + 0.01, z1 - 0.3, null);
    this.colliders.push([x0, 0, z0, x1, CURB, z1]);
    const ix0 = x0 + SW, iz0 = z0 + SW, ix1 = x1 - SW, iz1 = z1 - SW;
    const lawn = park || district === 'residential';
    if (lawn || district === 'beach') {
      const g = B(district === 'beach' ? 'sand' : 'grass');
      g.quad([ix0, CURB + 0.01, iz1], [ix1, CURB + 0.01, iz1], [ix1, CURB + 0.01, iz0], [ix0, CURB + 0.01, iz0], [0, 1, 0], [[ix0, iz1], [ix1, iz1], [ix1, iz0], [ix0, iz0]]);
    }
    // street trees, lights and furniture along the sidewalk
    const palmGap = district === 'downtown' ? 18 : district === 'beach' ? 11 : 20;
    this.alongSidewalk(blk, palmGap, 1.3, (x, z) => { if (r() < (district === 'downtown' ? 0.5 : 0.6)) this.palms.push([x, CURB, z, r()]); }, 6);
    this.alongSidewalk(blk, 30, 0.6, (x, z, side) => this.lights.push([x, CURB, z, side]), 0);
    this.streetFurniture(blk);
    if (park) { this.buildPark(B, blk); return; }
    if (district === 'residential') { this.buildHouses(B, blk); return; }
    if (district === 'beach') { this.buildBeachBlock(B, blk); return; }
    if (district === 'midtown') { this.buildMidtown(B, blk); return; }
    this.buildDowntown(B, blk);
  }

  alongSidewalk(blk, gap, inset, fn, margin = 3) {
    const { x0, z0, x1, z1 } = blk;
    for (let x = x0 + gap / 2 + margin; x < x1 - 3 - margin; x += gap) { fn(x, z0 + inset, 0); fn(x, z1 - inset, 1); }
    for (let z = z0 + gap / 2 + margin; z < z1 - 3 - margin; z += gap) { fn(x0 + inset, z, 2); fn(x1 - inset, z, 3); }
  }

  streetFurniture(blk) {
    const r = this.r, { x0, z0, x1, z1, district } = blk;
    const busy = district === 'downtown' || district === 'midtown';
    // fire hydrant near two of the corners, trash cans at corners in busy areas
    this.P('fire_hydrant', x0 + 2.2, CURB, z0 + 0.9, Math.PI / 2);
    this.P('fire_hydrant', x1 - 2.2, CURB, z1 - 0.9, -Math.PI / 2);
    if (busy || district === 'beach') {
      this.P('metal_trash_can', x0 + 4.5, CURB, z1 - 0.9, 0, 0.9);
      this.P('metal_trash_can', x1 - 0.9, CURB, z0 + 4.5, Math.PI / 2, 0.9);
    }
    if (r() < 0.6) this.P(r() < 0.5 ? 'utility_box_01' : 'utility_box_02', x0 + 0.8, CURB, (z0 + z1) / 2 + r.range(-15, 15), Math.PI / 2);
    // a bench (bus stop) halfway along one side
    if (busy || r() < 0.3) {
      const side = r.int(0, 3), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      const spots = [[mx, z0 + 2.6, Math.PI], [mx, z1 - 2.6, 0], [x0 + 2.6, mz, -Math.PI / 2], [x1 - 2.6, mz, Math.PI / 2]];
      const [bxp, bzp, yaw] = spots[side];
      this.P('modular_street_seating', bxp, CURB, bzp, yaw, 0.85);
    }
  }

  // ---------------------------------------------------------------- districts
  buildPark(B, blk) {
    const r = this.r, ix0 = blk.x0 + SW, iz0 = blk.z0 + SW, ix1 = blk.x1 - SW, iz1 = blk.z1 - SW;
    // footpaths in a cross, palms and benches
    const path = B('driveway'), cx = (ix0 + ix1) / 2, cz = (iz0 + iz1) / 2;
    path.box(cx - 1.5, CURB, iz0, cx + 1.5, CURB + 0.03, iz1, null);
    path.box(ix0, CURB, cz - 1.5, ix1, CURB + 0.03, cz + 1.5, null);
    for (let i = 0; i < 16; i++) {
      const x = r.range(ix0 + 4, ix1 - 4), z = r.range(iz0 + 4, iz1 - 4);
      if (Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue;
      this.palms.push([x, CURB, z, r()]);
    }
    for (const [dx, dz, yaw] of [[-8, 2.6, Math.PI], [8, -2.6, 0], [2.6, 10, -Math.PI / 2], [-2.6, -10, Math.PI / 2]]) this.P('painted_wooden_bench', cx + dx, CURB, cz + dz, yaw);
  }

  buildHouses(B, blk) {
    const r = this.r, ix0 = blk.x0 + SW, iz0 = blk.z0 + SW, ix1 = blk.x1 - SW, iz1 = blk.z1 - SW;
    const lots = 4, lotW = (ix1 - ix0) / lots;
    const hedge = B('hedge'), drive = B('driveway'), wall = B('wall');
    for (let side = 0; side < 4; side++) {
      for (let i = 0; i < lots; i++) {
        if ((side >= 2) && (i === 0 || i === lots - 1)) continue; // corner lots belong to sides 0/1
        if (r() < 0.08) continue;
        const w = r.range(10, Math.min(14, lotW - 4)), d = r.range(9, 12);
        const twoStory = r() < 0.35;
        const h = twoStory ? 6.2 : 3.3;
        const t0 = i * lotW, tc = t0 + lotW / 2 + r.range(-1, 1);
        const set = r.range(6, 9);
        // local frame: u along the street, v away from it
        const frame = [
          (u, v) => [ix0 + u, iz0 + v], (u, v) => [ix0 + u, iz1 - v],
          (u, v) => [ix0 + v, iz0 + u], (u, v) => [ix1 - v, iz0 + u],
        ][side];
        const rect = (u0, v0, u1, v1) => { const a = frame(u0, v0), b = frame(u1, v1); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]; };
        const [hx0, hz0, hx1, hz1] = rect(tc - w / 2, set, tc + w / 2, set + d);
        this.building(B, hx0, hz0, hx1, hz1, h, 'stucco', { house: true });
        // driveway from the street to the house side
        const du = tc + w / 2 - 1.8 > t0 + lotW - 3.2 ? tc - w / 2 - 1.6 : tc + w / 2 + 1.6;
        const [dx0, dz0, dx1, dz1] = rect(du - 1.5, 0, du + 1.5, set + d * 0.6);
        drive.box(dx0, CURB, dz0, dx1, CURB + 0.03, dz1, null);
        // hedge or low garden wall on the lot boundary
        const [ex0, ez0, ex1, ez1] = rect(t0 + 0.3, 1.2, t0 + 0.9, set + d);
        if (r() < 0.6) { hedge.box(ex0, CURB, ez0, ex1, CURB + r.range(0.9, 1.6), ez1, null); }
        else { wall.box(ex0, CURB, ez0, ex1, CURB + 0.9, ez1, null); }
        // front garden wall along the sidewalk, with a gap for the driveway
        if (r() < 0.35) {
          const [fx0, fz0, fx1, fz1] = rect(t0 + 0.5, 0.2, du - 2, 0.6);
          if (fx1 - fx0 > 1 || fz1 - fz0 > 1) wall.box(fx0, CURB, fz0, fx1, CURB + 0.8, fz1, null);
        }
        if (r() < 0.5) { const p = frame(tc + r.range(-3, 3), set * 0.45); this.palms.push([p[0], CURB, p[1], r()]); }
        if (r() < 0.3) { const p = frame(tc - w / 2 + 0.6, set - 0.6); this.P('metal_trash_can', p[0], CURB, p[1], 0, 0.85); }
      }
    }
  }

  buildBeachBlock(B, blk) {
    const r = this.r, ix0 = blk.x0 + SW, iz0 = blk.z0 + SW, ix1 = blk.x1 - SW, iz1 = blk.z1 - SW;
    // a row of beachfront shops on the inland half, sand and picnic tables on the ocean half
    let x = ix0;
    while (x < ix1 - 10) {
      const w = r.range(10, 18), d = r.range(14, 20);
      const floors = r.int(1, 3);
      this.building(B, x, iz0, Math.min(x + w, ix1), iz0 + d, 4.6 + (floors - 1) * 3.1, floors > 1 ? 'apartment' : 'shop', { shop: true, cornice: true });
      x += w + r.range(1, 4);
    }
    for (let i = 0; i < 6; i++) {
      const px = r.range(ix0 + 4, ix1 - 4), pz = r.range(iz0 + 26, iz1 - 4);
      this.P('wooden_picnic_table', px, CURB, pz, r.range(0, 3));
      this.umbrella(B, px + 0.2, pz + 0.3);
    }
  }
  umbrella(B, x, z) {
    const a = B('awning'), r = this.r;
    const col = r.pick([[0.85, 0.25, 0.2], [0.2, 0.45, 0.75], [0.95, 0.8, 0.3], [0.95, 0.95, 0.92]]);
    const top = CURB + 2.5, rad = 1.6, n = 8;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      a.tri([x, top + 0.4, z], [x + Math.cos(a1) * rad, top, z + Math.sin(a1) * rad], [x + Math.cos(a0) * rad, top, z + Math.sin(a0) * rad], [0, 1, 0], [[0.5, 1], [1, 0], [0, 0]], i % 2 ? col : [0.97, 0.97, 0.95]);
    }
    B('trim').box(x - 0.03, CURB, z - 0.03, x + 0.03, top + 0.4, z + 0.03, null);
  }

  buildMidtown(B, blk) {
    const r = this.r, ix0 = blk.x0 + SW, iz0 = blk.z0 + SW, ix1 = blk.x1 - SW, iz1 = blk.z1 - SW;
    // perimeter block: several buildings of different heights fronting the street, shops on the ground floor
    const along = r() < 0.5;
    const split = along ? (iz0 + iz1) / 2 : (ix0 + ix1) / 2;
    for (const half of [0, 1]) {
      let u = along ? ix0 : iz0;
      const end = along ? ix1 : iz1;
      while (u < end - 8) {
        const w = Math.min(end - u, r.range(14, 30));
        const style = r.pick(['office', 'brick', 'apartment', 'apartment', 'brick']);
        const fl = this.mats[style].userData.floor;
        const h = 4.6 + r.int(2, 8) * fl;
        const d = r.range(16, 26);
        let rect;
        if (along) rect = half ? [u, iz1 - d, u + w, iz1] : [u, iz0, u + w, iz0 + d];
        else rect = half ? [ix1 - d, u, ix1, u + w] : [ix0, u, ix0 + d, u + w];
        this.building(B, ...rect, h, style, { shop: true, cornice: true });
        u += w + (r() < 0.3 ? r.range(4, 7) : 0);
      }
    }
    // service clutter in the alley between the two halves
    for (let i = 0; i < 4; i++) {
      const p = along ? [r.range(ix0 + 5, ix1 - 5), split + r.range(-3, 3)] : [split + r.range(-3, 3), r.range(iz0 + 5, iz1 - 5)];
      this.P(r() < 0.5 ? 'trashbag' : 'cardboard_box_01', p[0], CURB, p[1], r.range(0, 6));
    }
  }

  buildDowntown(B, blk) {
    const r = this.r, ix0 = blk.x0 + SW, iz0 = blk.z0 + SW, ix1 = blk.x1 - SW, iz1 = blk.z1 - SW;
    const n = r() < 0.5 ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const w = n === 1 ? r.range(32, 46) : r.range(24, 30), d = n === 1 ? r.range(32, 46) : r.range(40, 54);
      const cx = n === 1 ? (ix0 + ix1) / 2 + r.range(-6, 6) : (i === 0 ? ix0 + w / 2 + 2 : ix1 - w / 2 - 2);
      const cz = (iz0 + iz1) / 2 + (n === 1 ? r.range(-6, 6) : 0);
      const style = r() < 0.65 ? 'glass' : 'office';
      const h = Math.round(r.range(18, 48)) * 3.8;
      // podium with shops, then the tower, then optional setback crown
      this.building(B, cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, h, style, { shop: true, cornice: style === 'office' });
      if (h > 90 && r() < 0.7) {
        const top = r.range(18, 45);
        this.building(B, cx - w * 0.32, cz - d * 0.32, cx + w * 0.32, cz + d * 0.32, top, style, { base: CURB + h + 0.6, cornice: true });
      }
    }
    // plaza furniture around the towers
    for (let i = 0; i < 6; i++) {
      const edge = r.int(0, 3), t = r.range(0.15, 0.85);
      const p = [[ix0 + (ix1 - ix0) * t, iz0 + 1.5], [ix0 + (ix1 - ix0) * t, iz1 - 1.5], [ix0 + 1.5, iz0 + (iz1 - iz0) * t], [ix1 - 1.5, iz0 + (iz1 - iz0) * t]][edge];
      if (r() < 0.5) { this.P('planter_box_01', p[0], CURB, p[1], edge < 2 ? 0 : Math.PI / 2, 1.6); }
      else this.P('potted_plant_01', p[0], CURB, p[1], r.range(0, 6), 1.3);
    }
    if (r() < 0.5) this.P('outdoor_table_chair_set_01', ix0 + 3, CURB, iz0 + 3, 0.4);
  }

  // ---------------------------------------------------------------- buildings
  building(B, x0, z0, x1, z1, h, style, o = {}) {
    const r = this.r;
    const base = o.base ?? CURB;
    const tint = r.pick(TINTS[style]);
    const shopH = o.shop ? 4.6 : 0;
    // walls: u in bays, v in floors -> one texture tile per window bay
    const wallSet = (st, y0, y1, tnt, vOff) => {
      const mat = this.mats[st], bay = mat.userData.bay, fl = mat.userData.floor, g = B(st);
      const wall = (ax, az, bx2, bz2, nrm) => {
        const len = Math.hypot(bx2 - ax, bz2 - az);
        const u1 = Math.max(1, Math.round(len / bay));
        const v0 = vOff, v1 = vOff + (y1 - y0) / fl;
        g.quad([ax, y0, az], [bx2, y0, bz2], [bx2, y1, bz2], [ax, y1, az], nrm, [[0, v0], [u1, v0], [u1, v1], [0, v1]], tnt);
      };
      wall(x0, z1, x1, z1, [0, 0, 1]); wall(x1, z0, x0, z0, [0, 0, -1]);
      wall(x1, z1, x1, z0, [1, 0, 0]); wall(x0, z0, x0, z1, [-1, 0, 0]);
    };
    const y1 = base + h;
    if (shopH && !o.house) {
      wallSet('shop', base, base + shopH, r.pick([[1, 1, 1], [0.95, 0.93, 0.9], [0.88, 0.88, 0.9], [0.92, 0.9, 0.86]]), 0);
      wallSet(style, base + shopH, y1, tint, 0);
      this.signs(B, x0, z0, x1, z1, base + shopH - 1.0, base + shopH - 0.15);
      // awnings over a few shopfronts
      if (r() < 0.6) this.awning(B, x0, z0, x1, z1, base + shopH - 1.05);
    } else wallSet(style, base, y1, tint, 0);
    if (o.house) {
      this.gableRoof(B, x0, z0, x1, z1, y1, tint);
    } else {
      const roof = B('roofFlat');
      roof.box(x0, y1, z0, x1, y1 + 0.15, z1, null);
      // parapet / cornice
      const t = B('trim'), c = o.cornice ? 0.35 : 0.12, ch = o.cornice ? 0.7 : 1.0;
      t.box(x0 - c, y1, z0 - c, x1 + c, y1 + ch, z0 + 0.3, null); t.box(x0 - c, y1, z1 - 0.3, x1 + c, y1 + ch, z1 + c, null);
      t.box(x0 - c, y1, z0 + 0.3, x0 + 0.3, y1 + ch, z1 - 0.3, null); t.box(x1 - 0.3, y1, z0 + 0.3, x1 + c, y1 + ch, z1 - 0.3, null);
      if (shopH) t.box(x0 - 0.08, base + shopH - 0.15, z0 - 0.08, x1 + 0.08, base + shopH + 0.1, z1 + 0.08, null); // belt course over the shops
      // rooftop units
      const n = Math.min(6, Math.floor(((x1 - x0) * (z1 - z0)) / 200));
      for (let i = 0; i < n; i++) this.P('exterior_aircon_unit', r.range(x0 + 2, x1 - 2), y1 + 0.15, r.range(z0 + 2, z1 - 2), r.pick([0, Math.PI / 2]), 1.4);
      if (h > 20 && h < 60 && r() < 0.35) this.waterTank(B, r.range(x0 + 3, x1 - 3), y1 + 0.15, r.range(z0 + 3, z1 - 3));
    }
    this.colliders.push([x0, base, z0, x1, y1 + (o.house ? 2.4 : 0.6), z1]);
  }

  // coloured sign panels over each shopfront bay along the street-facing walls
  signs(B, x0, z0, x1, z1, ya, yb) {
    const a = B('awning'), r = this.r, bay = 5, o = 0.06;
    const run = (ax, az, bx2, bz2, nx, nz) => {
      const len = Math.hypot(bx2 - ax, bz2 - az), n = Math.max(1, Math.round(len / bay)), dx = (bx2 - ax) / n, dz = (bz2 - az) / n;
      for (let i = 0; i < n; i++) {
        if (r() < 0.25) continue;
        const col = r.pick(TINTS.shop);
        const sx = ax + dx * i + dx * 0.08, sz = az + dz * i + dz * 0.08, ex = ax + dx * (i + 1) - dx * 0.08, ez = az + dz * (i + 1) - dz * 0.08;
        a.quad([sx + nx * o, ya, sz + nz * o], [ex + nx * o, ya, ez + nz * o], [ex + nx * o, yb, ez + nz * o], [sx + nx * o, yb, sz + nz * o], [nx, 0, nz], [[0, 0], [1, 0], [1, 1], [0, 1]], col);
      }
    };
    run(x0, z1, x1, z1, 0, 1); run(x1, z0, x0, z0, 0, -1); run(x1, z1, x1, z0, 1, 0); run(x0, z0, x0, z1, -1, 0);
  }

  awning(B, x0, z0, x1, z1, y) {
    const a = B('awning'), r = this.r;
    const col = r.pick([[0.55, 0.12, 0.12], [0.12, 0.25, 0.4], [0.15, 0.35, 0.2], [0.75, 0.6, 0.35], [0.2, 0.2, 0.22]]);
    const out = 1.4, drop = 0.5;
    // one sloped awning on each street-facing wall
    a.quad([x0, y - drop, z1 + out], [x1, y - drop, z1 + out], [x1, y, z1], [x0, y, z1], [0, 0.94, 0.34], [[0, 0], [1, 0], [1, 1], [0, 1]], col);
    a.quad([x1, y - drop, z0 - out], [x0, y - drop, z0 - out], [x0, y, z0], [x1, y, z0], [0, 0.94, -0.34], [[0, 0], [1, 0], [1, 1], [0, 1]], col);
  }
  waterTank(B, x, y, z) {
    const t = B('trim');
    t.box(x - 1.6, y, z - 1.6, x + 1.6, y + 0.4, z + 1.6, null);
    t.box(x - 1.3, y + 0.4, z - 1.3, x + 1.3, y + 3.2, z + 1.3, null);
    t.box(x - 1.45, y + 3.2, z - 1.45, x + 1.45, y + 3.5, z + 1.45, null);
  }
  gableRoof(B, x0, z0, x1, z1, y1, tint) {
    const roof = B('roofClay'), g = B('stucco');
    const along = (x1 - x0) >= (z1 - z0);
    const o = 0.5, rh = 2.2;
    if (along) {
      const zm = (z0 + z1) / 2, X0 = x0 - o, X1 = x1 + o, Z0 = z0 - o, Z1 = z1 + o;
      const s = Math.hypot(zm - Z0, rh);
      roof.quad([X0, y1, Z1], [X1, y1, Z1], [X1, y1 + rh, zm], [X0, y1 + rh, zm], [0, (zm - Z0) / s, rh / s], [[X0, 0], [X1, 0], [X1, s], [X0, s]]);
      roof.quad([X1, y1, Z0], [X0, y1, Z0], [X0, y1 + rh, zm], [X1, y1 + rh, zm], [0, (zm - Z0) / s, -rh / s], [[X1, 0], [X0, 0], [X0, s], [X1, s]]);
      g.tri([x0, y1, z1], [x0, y1 + rh, zm], [x0, y1, z0], [-1, 0, 0], [[0, 0], [0.5, 0.2], [1, 0]], tint);
      g.tri([x1, y1, z0], [x1, y1 + rh, zm], [x1, y1, z1], [1, 0, 0], [[0, 0], [0.5, 0.2], [1, 0]], tint);
    } else {
      const xm = (x0 + x1) / 2, X0 = x0 - o, X1 = x1 + o, Z0 = z0 - o, Z1 = z1 + o;
      const s = Math.hypot(xm - X0, rh);
      roof.quad([X1, y1, Z1], [X1, y1, Z0], [xm, y1 + rh, Z0], [xm, y1 + rh, Z1], [rh / s, (xm - X0) / s, 0], [[Z1, 0], [Z0, 0], [Z0, s], [Z1, s]]);
      roof.quad([X0, y1, Z0], [X0, y1, Z1], [xm, y1 + rh, Z1], [xm, y1 + rh, Z0], [-rh / s, (xm - X0) / s, 0], [[Z0, 0], [Z1, 0], [Z1, s], [Z0, s]]);
      g.tri([x0, y1, z0], [xm, y1 + rh, z0], [x1, y1, z0], [0, 0, -1], [[0, 0], [0.5, 0.2], [1, 0]], tint);
      g.tri([x1, y1, z1], [xm, y1 + rh, z1], [x0, y1, z1], [0, 0, 1], [[0, 0], [0.5, 0.2], [1, 0]], tint);
    }
  }

  // ---------------------------------------------------------------- ground, roads
  buildGround() {
    const plane = (x0, z0, x1, z1, y, mat) => {
      const b = new GeoBuilder();
      b.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]);
      const m = new THREE.Mesh(b.geometry(), mat); m.receiveShadow = true; m.matrixAutoUpdate = false; this.group.add(m);
    };
    plane(-RW, -RW, SIZE + RW, SIZE + RW, 0, this.mats.asphalt);
    plane(-260, BEACH_Z, SIZE + 260, SHORE_Z + 40, 0, this.mats.sand);
    plane(-260, -260, -RW, BEACH_Z, 0, this.mats.grass);
    plane(SIZE + RW, -260, SIZE + 260, BEACH_Z, 0, this.mats.grass);
    plane(-RW, -260, SIZE + RW, -RW, 0, this.mats.grass);
    const waterTex = makeWaterNormals();
    this.waterNormals = waterTex;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(6000, 3000).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x1b4a5c, roughness: 0.06, metalness: 0.1, normalMap: waterTex, normalScale: new THREE.Vector2(0.5, 0.5) }));
    water.position.set(SIZE / 2, -0.35, SHORE_Z + 1500);
    water.receiveShadow = true;
    this.group.add(water);
  }

  buildMarkings() {
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const white = new THREE.MeshStandardMaterial({ color: 0xe2e2dc, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xd4a52c, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2 });
    const W = [], Y = [];
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const put = (arr, x, z, len, wid, alongX) => {
      q.setFromAxisAngle(up, alongX ? 0 : Math.PI / 2);
      arr.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0.02, z), q, new THREE.Vector3(len, 1, wid)));
    };
    for (let k = 0; k <= N; k++) {
      for (let seg = 0; seg < N; seg++) {
        const a = seg * P + RW + 5, b = (seg + 1) * P - RW - 5, mid = (a + b) / 2, L = b - a;
        for (const alongX of [true, false]) {
          const c = k * P;
          const at = (along, off) => alongX ? [along, c + off] : [c + off, along];
          for (const off of [-0.15, 0.15]) { const [x, z] = at(mid, off); put(Y, x, z, L, 0.12, alongX); }
          for (const off of [-3.5, 3.5]) for (let d = a + 1.5; d < b; d += 9) { const [x, z] = at(d, off); put(W, x, z, 3, 0.13, alongX); }
          for (const off of [-7, 7]) { const [x, z] = at(mid, off); put(W, x, z, L, 0.12, alongX); } // parking lane edge
          for (const end of [seg * P + RW + 2.2, (seg + 1) * P - RW - 2.2]) {
            for (let off = -7 + 0.6; off <= 7 - 0.6; off += 1.1) { const [x, z] = at(end, off); put(W, x, z, 2.8, 0.5, alongX); }
          }
          // stop lines across the inbound lanes
          { const [x, z] = at(seg * P + RW + 4.2, -3.5); put(W, x, z, 0.4, 7, alongX); }
          { const [x, z] = at((seg + 1) * P - RW - 4.2, 3.5); put(W, x, z, 0.4, 7, alongX); }
        }
      }
    }
    for (const [arr, mat] of [[W, white], [Y, yellow]]) chunkedInstances(this.group, quad, mat, arr, { cast: false, receive: true });
  }

  buildPalms() {
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 1, 6, 4, true).translate(0, 0.5, 0);
    const pos = trunkGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setX(i, pos.getX(i) + y * y * 0.5); }
    trunkGeo.computeVertexNormals();
    const bark = pbr('palm_tree_bark', { size: 1.2, color: 0x9c8b78 });
    const crownGeo = makeCrownGeometry();
    const leafMat = new THREE.MeshStandardMaterial({ map: makeFrondTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, color: 0xffffff });
    const q = new THREE.Quaternion(), e = new THREE.Euler();
    const T = [], C = [];
    for (const [x, y, z, k] of this.palms) {
      const h = 7 + k * 7, yaw = k * 40;
      q.setFromEuler(e.set(0, yaw, 0));
      T.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, h, 1)));
      const top = new THREE.Vector3(x + Math.cos(yaw) * 0.5, y + h, z - Math.sin(yaw) * 0.5);
      C.push(new THREE.Matrix4().compose(top, q, new THREE.Vector3(1, 1, 1).multiplyScalar(0.8 + k * 0.5)));
    }
    chunkedInstances(this.group, trunkGeo, bark, T, { size: 200 });
    chunkedInstances(this.group, crownGeo, leafMat, C, { size: 200 });
    for (const [x, y, z] of this.palms) this.colliders.push([x - 0.25, y, z - 0.25, x + 0.25, y + 4, z + 0.25]);
  }

  buildStreetLights() {
    const metal = new THREE.MeshStandardMaterial({ color: 0x5b6066, roughness: 0.45, metalness: 0.7 });
    const pole = new THREE.CylinderGeometry(0.08, 0.13, 8, 8).translate(0, 4, 0);
    const arm = new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6).rotateZ(Math.PI / 2).translate(1.1, 7.9, 0);
    const head = new THREE.BoxGeometry(0.75, 0.16, 0.36).translate(2.2, 7.82, 0);
    const geo = mergeSimple([pole, arm, head]);
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const yaw = [Math.PI / 2, -Math.PI / 2, 0, Math.PI];
    const M = this.lights.map(([x, y, z, side]) => {
      q.setFromAxisAngle(up, yaw[side]);
      this.colliders.push([x - 0.15, y, z - 0.15, x + 0.15, y + 6, z + 0.15]);
      return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
    });
    chunkedInstances(this.group, geo, metal, M, { size: 300 });
  }

  buildTrafficLights() {
    // a pole on the far-right corner of each approach with a mast arm over the lanes and a 3-lamp head
    const metal = new THREE.MeshStandardMaterial({ color: 0x2e3236, roughness: 0.5, metalness: 0.6 });
    const pole = new THREE.CylinderGeometry(0.12, 0.15, 6.2, 8).translate(0, 3.1, 0);
    const arm = new THREE.CylinderGeometry(0.07, 0.09, 6.5, 6).rotateZ(Math.PI / 2).translate(3.25, 5.9, 0);
    const head = new THREE.BoxGeometry(0.34, 1.0, 0.3).translate(5.6, 5.3, 0);
    const visor = new THREE.BoxGeometry(0.46, 1.14, 0.04).translate(5.6, 5.3, 0.17); // backplate
    const geo = mergeSimple([pole, arm, head, visor]);
    const lamp = new THREE.CircleGeometry(0.1, 10);
    // 6 lamp materials: (red, yellow, green) x (axis A = travel along X, axis B = along Z)
    const col = [0xff2a1a, 0xffb21a, 0x2aff6a];
    this.lampMats = { A: col.map((c) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: 0 })), B: col.map((c) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: 0 })) };
    const M = [], L = { A: [[], [], []], B: [[], [], []] };
    const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      for (let k = 0; k < 4; k++) {
        const d = [[1, 0], [0, 1], [-1, 0], [0, -1]][k];
        const right = [-d[1], d[0]];
        const nx = i + d[0], nz = j + d[1];
        // only approaches that exist (traffic arriving from inside the grid)
        if (i - d[0] < 0 || j - d[1] < 0 || i - d[0] > N || j - d[1] > N) continue;
        const c = RW + 1.2;
        const px = i * P + d[0] * c + right[0] * c, pz = j * P + d[1] * c + right[1] * c;
        // local +X of the pole geometry should point across the road (toward -right)
        const yaw = Math.atan2(right[1], -right[0]) * -1;
        q.setFromAxisAngle(up, Math.atan2(right[1], -right[0]));
        const m = new THREE.Matrix4().compose(new THREE.Vector3(px, CURB, pz), q, new THREE.Vector3(1, 1, 1));
        M.push(m);
        this.colliders.push([px - 0.2, CURB, pz - 0.2, px + 0.2, CURB + 5, pz + 0.2]);
        // lamps face oncoming traffic (toward -d)
        const axis = d[0] !== 0 ? 'A' : 'B';
        const lq = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(-d[0], -d[1]));
        for (let li = 0; li < 3; li++) {
          const lp = new THREE.Vector3(5.6, 5.3 + 0.3 - li * 0.3, -0.16).applyMatrix4(m);
          L[axis][li].push(new THREE.Matrix4().compose(lp, lq, new THREE.Vector3(1, 1, 1)));
        }
        void yaw; void nx; void nz;
      }
    }
    chunkedInstances(this.group, geo, metal, M, { size: 300 });
    for (const axis of ['A', 'B']) for (let li = 0; li < 3; li++) chunkedInstances(this.group, lamp, this.lampMats[axis][li], L[axis][li], { cast: false, size: 300 });
  }

  buildProps() {
    for (const [id, mats] of Object.entries(this.props)) {
      const src = assets.props && assets.props[id];
      if (!src) continue;
      src.updateMatrixWorld(true);
      src.traverse((o) => {
        if (!o.isMesh) return;
        const local = o.matrixWorld.clone();
        const list = mats.map((m) => m.clone().multiply(local));
        chunkedInstances(this.group, o.geometry, o.material, list, { cast: true, receive: true, size: 200 });
      });
      // solid props
      if (['fire_hydrant', 'metal_trash_can', 'utility_box_01', 'utility_box_02', 'planter_box_01', 'concrete_road_barrier'].includes(id)) {
        for (const m of mats) { const p = new THREE.Vector3().setFromMatrixPosition(m); this.colliders.push([p.x - 0.3, p.y, p.z - 0.3, p.x + 0.3, p.y + 1, p.z + 0.3]); }
      }
    }
  }

  buildHills() {
    const seg = 160, R0 = 1300, R1 = 1900;
    const g = new THREE.BufferGeometry();
    const pos = [], col = [], idx = [];
    const r = rng(99);
    const noise = []; for (let i = 0; i <= seg; i++) noise.push(r());
    const cx = SIZE / 2, cz = SIZE / 2;
    for (let i = 0; i <= seg; i++) {
      const a = Math.PI + (i / seg) * Math.PI * 1.25 - Math.PI * 0.125;
      const n0 = noise[i], n1 = noise[(i * 7) % seg];
      const h = 80 + 220 * (0.5 + 0.5 * Math.sin(i * 0.37) * Math.cos(i * 0.11)) + n0 * 60;
      for (const [R, y] of [[R0, -2], [(R0 + R1) / 2 + n1 * 80, h], [R1, h * 0.6]]) {
        pos.push(cx + Math.cos(a) * R, y, cz + Math.sin(a) * R);
        const k = Math.min(1, Math.max(0, y) / 300);
        const ridge = R > R0 + 10 && R < R1 - 10 ? 1 : 0;
        const base = [0.075 + k * 0.03, 0.07 + k * 0.025, 0.045 + k * 0.02];
        const sky = [0.55, 0.52, 0.5], haze = 0.42 + (1 - ridge) * 0.12 + (R >= R1 - 10 ? 0.15 : 0);
        col.push(...base.map((c, i2) => c * (1 - haze) + sky[i2] * haze));
      }
    }
    for (let i = 0; i < seg; i++) for (let j = 0; j < 2; j++) {
      const a = i * 3 + j, b = (i + 1) * 3 + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    this.group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false })));
  }

  buildColliders() {
    const { R, world } = this.physics;
    const body = world.createRigidBody(R.RigidBodyDesc.fixed());
    for (const [x0, y0, z0, x1, y1, z1] of this.colliders) {
      world.createCollider(R.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).setFriction(0.7), body);
    }
    world.createCollider(R.ColliderDesc.cuboid(900, 1, 900).setTranslation(SIZE / 2, -1, SIZE / 2 + 50).setFriction(1.0), body);
    world.createCollider(R.ColliderDesc.cuboid(900, 1, 600).setTranslation(SIZE / 2, -6, SHORE_Z + 650), body);
    const wall = (x, z, hx, hz) => world.createCollider(R.ColliderDesc.cuboid(hx, 60, hz).setTranslation(x, 50, z), body);
    wall(-250, SIZE / 2, 5, 1200); wall(SIZE + 250, SIZE / 2, 5, 1200); wall(SIZE / 2, -250, 1200, 5); wall(SIZE / 2, SHORE_Z + 400, 1200, 5);
  }

  // ---------------------------------------------------------------- per frame
  update(dt, camPos) {
    if (this.waterNormals) { this.waterNormals.offset.x += dt * 0.01; this.waterNormals.offset.y += dt * 0.006; }
    // traffic signal cycle: A (east-west) green 14s, yellow 3s, all-red 1.5s, then B
    const s = this.signal; s.t = (s.t + dt) % 37;
    const ph = s.t;
    s.A = ph < 14 ? 'green' : ph < 17 ? 'yellow' : 'red';
    s.B = ph >= 18.5 && ph < 32.5 ? 'green' : ph >= 32.5 && ph < 35.5 ? 'yellow' : 'red';
    if (this.lampMats) for (const axis of ['A', 'B']) {
      const st = s[axis];
      this.lampMats[axis][0].emissiveIntensity = st === 'red' ? 4 : 0.03;
      this.lampMats[axis][1].emissiveIntensity = st === 'yellow' ? 4 : 0.03;
      this.lampMats[axis][2].emissiveIntensity = st === 'green' ? 4 : 0.03;
    }
    if (camPos) {
      const far = this.quality.far + 150;
      for (const m of this.cullable.concat(this.group.userData.cullable)) {
        const bs = m.isInstancedMesh ? m.boundingSphere : m.geometry.boundingSphere;
        m.visible = bs.center.distanceTo(camPos) - bs.radius < far;
      }
    }
  }
  // which signal applies to a car travelling along X (A) or Z (B)
  signalFor(alongX) { return alongX ? this.signal.A : this.signal.B; }
}

// Split instances into spatial chunks so each batch can be frustum/shadow culled on its own.
function chunkedInstances(group, geo, mat, matrices, { cast = true, receive = false, size = 300 } = {}) {
  const buckets = new Map(), v = new THREE.Vector3();
  for (const m of matrices) {
    v.setFromMatrixPosition(m);
    const k = `${Math.floor(v.x / size)},${Math.floor(v.z / size)}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(m);
  }
  for (const list of buckets.values()) {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = cast; im.receiveShadow = receive;
    im.computeBoundingSphere();
    group.add(im);
    if (group.userData.cullable) group.userData.cullable.push(im);
  }
}

function mergeSimple(geos) {
  const g = new THREE.BufferGeometry();
  const pos = [], nrm = [], idx = [];
  let off = 0;
  for (const s of geos) {
    const ng = s.index ? s : s.toNonIndexed();
    pos.push(...ng.attributes.position.array); nrm.push(...ng.attributes.normal.array);
    if (ng.index) for (const i of ng.index.array) idx.push(i + off);
    off += ng.attributes.position.count;
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

function makeFrondTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  for (let i = 0; i < 46; i++) {
    const u = i / 46, px = 6 + u * 244, len = 28 * Math.sin(Math.PI * Math.min(1, u * 1.15)) + 3;
    const g = 70 + Math.random() * 50;
    x.strokeStyle = `rgb(${40 + Math.random() * 30},${g + 40},${30 + Math.random() * 20})`;
    x.lineWidth = 3;
    x.beginPath(); x.moveTo(px, 32); x.lineTo(px + 10, 32 - len); x.stroke();
    x.beginPath(); x.moveTo(px, 32); x.lineTo(px + 10, 32 + len); x.stroke();
  }
  x.strokeStyle = '#4d5a2a'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, 32); x.lineTo(256, 32); x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function makeCrownGeometry() {
  const pos = [], uv = [], idx = [];
  const fronds = 9, segs = 4, len = 4.2, wid = 1.1;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + (f % 2) * 0.2;
    const dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx;
    const base = pos.length / 3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, r = t * len, y = 0.4 + Math.sin(t * 1.4) * 0.9 - t * t * 2.2 + (f % 3) * 0.15;
      for (const side of [-1, 1]) {
        pos.push(dx * r + px * side * wid * 0.5, y, dz * r + pz * side * wid * 0.5);
        uv.push(t, side < 0 ? 0 : 1);
      }
    }
    for (let s = 0; s < segs; s++) { const k = base + s * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function makeWaterNormals() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), img = x.createImageData(S, S);
  const waves = []; for (let i = 0; i < 9; i++) waves.push([1 + Math.floor(Math.random() * 6), Math.floor(Math.random() * 7) - 3, Math.random() * 6.28, 0.5 + Math.random()]);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    let gx = 0, gy = 0;
    for (const [kx, ky, ph, a] of waves) {
      const t = ((i * kx + j * ky) / S) * Math.PI * 2 + ph, d = Math.cos(t) * a;
      gx += d * kx; gy += d * ky;
    }
    const k = 0.05, o = (j * S + i) * 4;
    img.data[o] = 128 + gx * k * 40; img.data[o + 1] = 128 + gy * k * 40; img.data[o + 2] = 255; img.data[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(300, 150);
  return t;
}
