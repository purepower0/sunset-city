import * as THREE from 'three';
import { GeoBuilder } from './geo.js';
import { assets } from './assets.js';
import { buildFacadeMaterials, FACADES } from './facades.js';
import { ground } from './textures.js';
import { treeKinds } from './vegetation.js';
import { layCemetery, buildCemetery, CEMETERY } from './places.js';
import { rng } from './util.js';

// ---------------------------------------------------------------- layout constants
export const N = 12;          // blocks per side
export const P = 100;         // road-centre spacing (m)
export const RW = 9.5;        // road half width: 2 traffic lanes + a parking lane each way
export const SW = 4.5;        // sidewalk width
export const CURB = 0.15;     // sidewalk height
export const SIZE = N * P;    // 1200 m city
export const BEACH_Z = SIZE + RW;   // sand starts here
export const SHORE_Z = SIZE + 78;  // water starts here
export const LANES = [1.75, 5.25];  // lane centre offsets to the right of travel direction
export const PARK = 8.2;            // parking lane centre
const CHUNK = 3;              // blocks per chunk side

export function districtOf(bx, bz) {
  if (bz === N - 1) return 'beach';
  const d = Math.max(Math.abs(bx - 5.5), Math.abs(bz - 5));
  if (d <= 1.5) return 'downtown';
  if (d <= 3) return 'midtown';
  return 'residential';
}

const TINTS = {
  stucco: [[1, 0.97, 0.9], [0.98, 0.88, 0.76], [0.93, 0.95, 0.98], [1, 0.92, 0.84], [0.88, 0.93, 0.86], [1, 0.86, 0.8], [0.96, 0.96, 0.96], [0.98, 0.83, 0.7]],
  deco: [[1, .86, .8], [.8, .95, .92], [1, .95, .78], [.86, .9, 1], [1, 1, 1], [.98, .8, .86]],
  fins: [[1, 1, 1], [.95, .9, .82], [.85, .86, .88]],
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
      asphalt: ground('asphalt', 7),
      sidewalk: ground('sidewalk', 2.6),
      curb: ground('concrete', 2, 0xb9b6b0),
      driveway: ground('sidewalk', 5, 0xe4dfd6),
      grass: ground('grass', 5),
      hedge: ground('hedge', 1.6),
      sand: ground('sand', 9),
      wood: ground('wood', 2.4),
      roofFlat: ground('concrete', 6, 0xa8a49c),
      trim: ground('concrete', 3, 0xf0ece4),
      roofClay: ground('tiles', 2.6),
      wall: ground('stucco', 3, 0xf2e9da),
      ...buildFacadeMaterials(),
    };
  }

  P(id, x, y, z, yaw = 0, s = 1) {
    (this.props[id] ||= []).push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(s, s, s)));
  }

  // built in slices: `step(fraction)` is awaited between them so the loading screen stays smooth
  async build(step = async () => {}) {
    const chunks = new Map();
    const get = (bx, bz, key) => {
      const ck = `${Math.floor(bx / CHUNK)},${Math.floor(bz / CHUNK)}`;
      if (!chunks.has(ck)) chunks.set(ck, {});
      const c = chunks.get(ck);
      if (!c[key]) c[key] = new GeoBuilder(FACADES.includes(key) || key === 'awning');
      return c[key];
    };
    for (let bx = 0; bx < N; bx++) { for (let bz = 0; bz < N; bz++) this.buildBlock(bx, bz, (k) => get(bx, bz, k)); await step(bx / N * .4); }
    this.mats.awning = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    for (const c of chunks.values()) {
      for (const [k, b] of Object.entries(c)) {
        const mesh = new THREE.Mesh(b.geometry(), this.mats[k]);
        mesh.castShadow = !['sidewalk', 'grass', 'driveway', 'sand'].includes(k);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
        this.cullable.push(mesh);
      }
      await step(.5);
    }
    const parts = ['Ground', 'Markings', 'Palms', 'StreetLights', 'TrafficLights', 'Props', 'Cemetery', 'Hills', 'Beach', 'Colliders'];
    for (const [i, k] of parts.entries()) { this['build' + k](); await step(.5 + (i + 1) / parts.length * .5); }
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
    this.colliders.push([x0, -2, z0, x1, CURB, z1]);
    const ix0 = x0 + SW, iz0 = z0 + SW, ix1 = x1 - SW, iz1 = z1 - SW;
    const lawn = park || district === 'residential';
    if (lawn || district === 'beach') {
      const g = B(district === 'beach' ? 'driveway' : 'grass');
      g.quad([ix0, CURB + 0.01, iz1], [ix1, CURB + 0.01, iz1], [ix1, CURB + 0.01, iz0], [ix0, CURB + 0.01, iz0], [0, 1, 0], [[ix0, iz1], [ix1, iz1], [ix1, iz0], [ix0, iz0]]);
    }
    // street trees, lights and furniture along the sidewalk
    const streetKind = [0, 0, 2, 1][(bx * 7 + bz * 3) % 4];
    const palmGap = district === 'downtown' ? 18 : district === 'beach' ? 11 : 20;
    this.alongSidewalk(blk, palmGap, 1.3, (x, z) => { if (r() < (district === 'downtown' ? 0.55 : 0.75)) this.palms.push([x, CURB, z, r(), district === 'midtown' || district === 'downtown' ? (r() < .6 ? 2 : 0) : district === 'beach' ? (r() < .5 ? 0 : 1) : streetKind]); }, 6);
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
    // footpaths in a cross, palms and benches (the cemetery block uses the same dice rolls, but its own layout)
    const cem = blk.bx === CEMETERY.bx && blk.bz === CEMETERY.bz;
    if (cem) layCemetery(this, B, CURB);
    const path = cem ? new GeoBuilder() : B('driveway'), cx = (ix0 + ix1) / 2, cz = (iz0 + iz1) / 2;
    path.box(cx - 1.5, CURB, iz0, cx + 1.5, CURB + 0.03, iz1, null);
    path.box(ix0, CURB, cz - 1.5, ix1, CURB + 0.03, cz + 1.5, null);
    for (let i = 0; i < 16; i++) {
      const x = r.range(ix0 + 4, ix1 - 4), z = r.range(iz0 + 4, iz1 - 4);
      if (Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue;
      const palm = [x, CURB, z, r(), r() < .7 ? 2 : 0];
      if (!cem) this.palms.push(palm);
    }
    if (!cem) for (const [dx, dz, yaw] of [[-8, 2.6, Math.PI], [8, -2.6, 0], [2.6, 10, -Math.PI / 2], [-2.6, -10, Math.PI / 2]]) this.P('painted_wooden_bench', cx + dx, CURB, cz + dz, yaw);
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
        if (r() < 0.5) { const p = frame(tc + r.range(-3, 3), set * 0.45); this.palms.push([p[0], CURB, p[1], r(), r() < .5 ? 2 : r() < .5 ? 0 : 1]); }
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
      const floors = r.int(2, 4);
      this.building(B, x, iz0, Math.min(x + w, ix1), iz0 + d, 4.6 + (floors - 1) * 3.1, floors > 1 ? 'deco' : 'shop', { shop: true, cornice: true });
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
      const style = r.pick(['glass', 'glass', 'fins', 'fins', 'office']);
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
      const { bay, floor: fl, nx, ny } = this.mats[st].userData, g = B(st), ov = r.int(0, ny - 1); void vOff;
      const wall = (ax, az, bx2, bz2, nrm) => {
        const len = Math.hypot(bx2 - ax, bz2 - az);
        const nb = Math.max(1, Math.round(len / bay)), ou = r.int(0, nx - 1);
        const u0 = ou / nx, u1 = (ou + nb) / nx, v0 = ov / ny, v1 = (ov + (y1 - y0) / fl) / ny;
        g.quad([ax, y0, az], [bx2, y0, bz2], [bx2, y1, bz2], [ax, y1, az], nrm, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], tnt);
      };
      wall(x0, z1, x1, z1, [0, 0, 1]); wall(x1, z0, x0, z0, [0, 0, -1]);
      wall(x1, z1, x1, z0, [1, 0, 0]); wall(x0, z0, x0, z1, [-1, 0, 0]);
    };
    const y1 = base + h;
    if (shopH && !o.house) {
      wallSet('shop', base, base + shopH, [1, 1, 1], 0);
      wallSet(style, base + shopH, y1, tint, 0);
      // awnings over a few shopfronts
      if (r() < 0.35) this.awning(B, x0, z0, x1, z1, base + shopH - 1.35);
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
    plane(-400, BEACH_Z, SIZE + 400, SHORE_Z - 18, 0, this.mats.sand);
    { // wet sand sloping into the sea
      const b = new GeoBuilder(), x0 = -400, x1 = SIZE + 400, z0 = SHORE_Z - 18, z1 = SHORE_Z + 52;
      b.quad([x0, -6, z1], [x1, -6, z1], [x1, 0, z0], [x0, 0, z0], [0, 1, 0.08], [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]);
      const m = new THREE.Mesh(b.geometry(), ground('sand', 9, 0xd6c9b0, .6)); m.receiveShadow = true; this.group.add(m);
    }
    plane(-400, -400, -RW, BEACH_Z, -0.02, this.mats.grass);
    plane(SIZE + RW, -400, SIZE + 400, BEACH_Z, -0.02, this.mats.grass);
    plane(-RW, -400, SIZE + RW, -RW, -0.02, this.mats.grass);
    const waterTex = makeWaterNormals();
    this.waterNormals = waterTex;
    waterTex.repeat.set(260, 130);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(6000, 3000).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x1f7f96, roughness: 0.12, metalness: 0.0, normalMap: waterTex, normalScale: new THREE.Vector2(0.35, 0.35), transparent: true, opacity: 0.93 }));
    water.position.set(SIZE / 2, -0.45, SHORE_Z - 13 + 1500);
    this.group.add(water);
    // rolling foam lines at the waterline
    const c = document.createElement('canvas'); c.width = 512; c.height = 64; const x = c.getContext('2d'), fr = rng(3);
    for (let i = 0; i < 900; i++) { const px = fr() * 512, py = 32 + (fr() - .5) * (fr() * 52); x.fillStyle = `rgba(255,255,255,${.08 + fr() * .25})`; for (const o of [-512, 0, 512]) { x.beginPath(); x.ellipse(px + o, py, 4 + fr() * 16, 1.5 + fr() * 3, 0, 0, 7); x.fill(); } }
    this.foam = [0, 1, 2].map((i) => {
      const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.repeat.x = 90; t.offset.x = i * .37; t.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2000, 5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
      m.position.set(SIZE / 2, -.40, SHORE_Z); this.group.add(m); return m;
    });
  }

  // boardwalk, pier with a Ferris wheel, lifeguard towers, umbrellas and towels
  buildBeach() {
    const r = this.r, W = new GeoBuilder(), T = new GeoBuilder(), A = new GeoBuilder(true);
    W.box(0, 0, BEACH_Z + 2, SIZE, .06, BEACH_Z + 8, null);
    const px = 600, z0 = BEACH_Z, z1 = SHORE_Z + 120;
    W.box(px - 8, -.3, z0, px + 8, .07, z1, null); W.box(px - 22, -.3, z1 - 44, px + 22, .07, z1, null);
    this.colliders.push([px - 8, -.9, SHORE_Z - 30, px + 8, .06, z1], [px - 22, -.9, z1 - 44, px + 22, .06, z1]);
    for (let z = SHORE_Z - 14; z < z1; z += 9) for (const s of [-7, 7]) W.box(px + s - .3, -7, z - .3, px + s + .3, 0, z + .3, null);
    for (const s of [-1, 1]) for (let z = z0 + 8; z < z1 - 44; z += 4) { T.box(px + s * 7.8 - .06, .07, z - .06, px + s * 7.8 + .06, 1.1, z + .06, null); T.box(px + s * 7.8 - .05, 1.0, z, px + s * 7.8 + .05, 1.1, z + 4, null); }
    for (let i = 0; i < 70; i++) {
      const x = r.range(40, SIZE - 40), z = r.range(BEACH_Z + 14, SHORE_Z - 20); if (Math.abs(x - px) < 14) continue;
      this.sandUmbrella(A, T, x, z, r);
    }
    for (const x of [180, 420, 800, 1050]) { // lifeguard towers
      const z = SHORE_Z - 30, c = [.55, .78, .86];
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) T.box(x + a * 1.3 - .08, 0, z + b * 1.3 - .08, x + a * 1.3 + .08, 2, z + b * 1.3 + .08, null);
      T.box(x - 2.2, 2, z - 2.2, x + 2.2, 2.15, z + 2.4, null); A.box(x - 1.5, 2.15, z - 1.5, x + 1.5, 4.2, z + 1.2, c); A.box(x - 1.9, 4.2, z - 1.9, x + 1.9, 4.4, z + 1.9, [.92, .92, .9]);
      A.box(x - 1.1, 3.0, z + 1.18, x + 1.1, 3.8, z + 1.24, [.08, .1, .13]); this.colliders.push([x - 1.5, 0, z - 1.5, x + 1.5, 4.4, z + 1.5]);
    }
    for (const [g, m, sh] of [[W, this.mats.wood, 1], [T, this.mats.trim, 1], [A, this.mats.awning, 1]]) { const k = new THREE.Mesh(g.geometry(), m); k.castShadow = !!sh; k.receiveShadow = true; this.group.add(k); }
    // Ferris wheel
    const F = this.ferris = new THREE.Group(); F.position.set(px, 19, z1 - 20); this.group.add(F);
    const steel = new THREE.MeshStandardMaterial({ color: 0xf2f2f0, roughness: .5, metalness: .3 });
    for (const s of [-1.6, 1.6]) { const t = new THREE.Mesh(new THREE.TorusGeometry(16, .18, 6, 48), steel); t.position.z = s; F.add(t); for (let i = 0; i < 8; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(32, .14, .14), steel); b.rotation.z = i * Math.PI / 8; b.position.z = s; F.add(b); } }
    this.gondolas = [];
    const cols = [0xd8433b, 0xf2b632, 0x3b8bd8, 0x3fae6a];
    const cg = new THREE.CylinderGeometry(1.1, .9, 1.4, 8), cm = cols.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: .5 }));
    for (let i = 0; i < 16; i++) { const g = new THREE.Mesh(cg, cm[i % 4]); const a = i * Math.PI / 8; g.position.set(Math.cos(a) * 16, Math.sin(a) * 16, 0); F.add(g); this.gondolas.push(g); }
    for (const s of [-1, 1]) for (const z of [-2.6, 2.6]) { const l = new THREE.Mesh(new THREE.BoxGeometry(.5, 21, .5), steel); l.position.set(px + s * 4, 9.5, z1 - 20 + z); l.rotation.z = s * .4; this.group.add(l); }
  }
  sandUmbrella(A, T, x, z, r) {
    const col = r.pick([[.85, .2, .18], [.15, .42, .78], [.96, .78, .22], [.2, .62, .5], [.95, .5, .3]]), top = 2.15, R = 1.35;
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.2832, b = (i + 1) / 8 * 6.2832; A.tri([x, top + .5, z], [x + Math.cos(b) * R, top, z + Math.sin(b) * R], [x + Math.cos(a) * R, top, z + Math.sin(a) * R], [0, 1, 0], [[0, 0], [1, 0], [0, 1]], i % 2 ? col : [.96, .95, .92]); }
    T.box(x - .03, 0, z - .03, x + .03, top + .5, z + .03, null);
    const c2 = r.pick([[.8, .3, .3], [.3, .5, .8], [.9, .85, .6], [.4, .7, .6]]); A.quad([x + .4, .03, z + 1.4], [x + 1.2, .03, z + 1.4], [x + 1.2, .03, z - .4], [x + .4, .03, z - .4], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], c2);
  }

  buildMarkings() {
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const white = new THREE.MeshLambertMaterial({ color: 0xe2e2dc, polygonOffset: true, polygonOffsetFactor: -2 });
    const yellow = new THREE.MeshLambertMaterial({ color: 0xd4a52c, polygonOffset: true, polygonOffsetFactor: -2 });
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
    const kinds = treeKinds(), M = kinds.map(() => []), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (let x = 30; x < SIZE; x += 17) if (Math.abs(x - 600) > 12) this.palms.push([x, 0, BEACH_Z + 11, this.r(), 0]);
    for (const [x, y, z, k, kind = 0] of this.palms) {
      const s = kind === 0 ? .72 + k * .62 : .85 + k * .4;
      q.setFromAxisAngle(up, k * 40);
      M[kind].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s)));
      const t = kinds[kind].r; this.colliders.push([x - t, y, z - t, x + t, y + 4, z + t]);
    }
    kinds.forEach((K, i) => K.parts.forEach(([g, m]) => chunkedInstances(this.group, g, m, M[i], { size: 150, receive: false })));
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
    chunkedInstances(this.group, geo, metal, M, { size: 300, cast: false });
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
    chunkedInstances(this.group, geo, metal, M, { size: 300, cast: false });
    for (const axis of ['A', 'B']) for (let li = 0; li < 3; li++) chunkedInstances(this.group, lamp, this.lampMats[axis][li], L[axis][li], { cast: false, size: 5000 });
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
        chunkedInstances(this.group, o.geometry, o.material, list, { cast: false, receive: true, size: 60, far: id === 'exterior_aircon_unit' ? 60 : 0 });
      });
      // solid props
      if (['fire_hydrant', 'metal_trash_can', 'utility_box_01', 'utility_box_02', 'planter_box_01', 'concrete_road_barrier'].includes(id)) {
        for (const m of mats) { const p = new THREE.Vector3().setFromMatrixPosition(m); this.colliders.push([p.x - 0.3, p.y, p.z - 0.3, p.x + 0.3, p.y + 1, p.z + 0.3]); }
      }
    }
  }

  buildCemetery() { buildCemetery(this, CURB); }

  buildHills() {
    // dry green-brown hills wrapping the north, east and west of the city
    const A = 150, K = 16, pos = [], col = [], idx = [], cx = SIZE / 2, cz = SIZE / 2;
    const h2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
    const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const a = h2(i, j), b = h2(i + 1, j), c = h2(i, j + 1), d = h2(i + 1, j + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
    const fbm = (x, y) => vn(x, y) * .5 + vn(x * 2.1, y * 2.1) * .28 + vn(x * 4.3, y * 4.3) * .14 + vn(x * 9, y * 9) * .08;
    for (let i = 0; i <= A; i++) {
      const a = Math.PI - .25 + (i / A) * (Math.PI + .5);
      for (let k = 0; k <= K; k++) {
        const t = k / K, R = 960 + t * 900, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
        const n = fbm(x * .0045, z * .0045), ridge = 1 - Math.abs(n * 2 - 1), edge = Math.min(1, Math.min(i, A - i) / 14);
        const y = -3 + Math.pow(Math.min(1, t * 1.25), 1.3) * (60 + 250 * n * n + 130 * ridge) * edge;
        pos.push(x, y, z);
        const g = fbm(x * .02, z * .02), dry = Math.min(1, y / 260) * .6 + g * .5;
        col.push(.065 + dry * .12, .095 + dry * .06, .032 + dry * .035);
      }
    }
    for (let i = 0; i < A; i++) for (let k = 0; k < K; k++) { const a = i * (K + 1) + k, b = a + K + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    // lighter haze than the city's fog, so the hills stay on the horizon
    m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>', 'gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1. - exp(-vFogDepth * .00045));'); };
    this.group.add(new THREE.Mesh(g, m));
  }

  buildColliders() {
    const { R, world } = this.physics;
    const body = world.createRigidBody(R.RigidBodyDesc.fixed());
    // poles, trees and street furniture are streamed in around the player (thousands of them would slow physics)
    this.smallCells = new Map(); this.liveCells = new Map();
    for (const c of this.colliders) {
      const [x0, y0, z0, x1, y1, z1] = c;
      if (x1 - x0 < 1.3 && z1 - z0 < 1.3) { const k = `${Math.floor(x0 / 50)},${Math.floor(z0 / 50)}`; if (!this.smallCells.has(k)) this.smallCells.set(k, []); this.smallCells.get(k).push(c); continue; }
      world.createCollider(R.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).setFriction(0.7), body);
    }
    // ground in 75 m tiles: one giant slab loses precision and people sink into it
    const zEnd = SHORE_Z - 18, a = Math.atan2(6, 70), TS = 37.5;
    for (let x = -262.5; x < SIZE + 262; x += 75) {
      for (let z = zEnd - 75; z > -330; z -= 75) world.createCollider(R.ColliderDesc.cuboid(TS, 4, TS).setTranslation(x + TS, -4, z + TS).setFriction(1.0), body);
      world.createCollider(R.ColliderDesc.cuboid(TS, 3, 40).setTranslation(x + TS, -3 * Math.cos(a) - Math.sin(a) * 40, zEnd + Math.cos(a) * 40 - 3 * Math.sin(a)).setRotation({ x: Math.sin(a / 2), y: 0, z: 0, w: Math.cos(a / 2) }).setFriction(1.0), body);
    }
    world.createCollider(R.ColliderDesc.cuboid(900, 1, 600).setTranslation(SIZE / 2, -6, SHORE_Z + 650), body);
    const wall = (x, z, hx, hz) => world.createCollider(R.ColliderDesc.cuboid(hx, 60, hz).setTranslation(x, 50, z), body);
    wall(-250, SIZE / 2, 5, 1200); wall(SIZE + 250, SIZE / 2, 5, 1200); wall(SIZE / 2, -250, 1200, 5); wall(SIZE / 2, SHORE_Z + 400, 1200, 5);
  }

  streamColliders(p) {
    const cx = Math.floor(p.x / 50), cz = Math.floor(p.z / 50), key = cx + ',' + cz;
    if (key === this.streamKey) return;
    this.streamKey = key;
    const { R, world } = this.physics, want = new Set();
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) want.add(`${cx + i},${cz + j}`);
    for (const [k, b] of this.liveCells) if (!want.has(k)) { world.removeRigidBody(b); this.liveCells.delete(k); }
    for (const k of want) {
      const list = this.smallCells.get(k); if (!list || this.liveCells.has(k)) continue;
      const b = world.createRigidBody(R.RigidBodyDesc.fixed());
      for (const [x0, y0, z0, x1, y1, z1] of list) world.createCollider(R.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).setFriction(0.5), b);
      this.liveCells.set(k, b);
    }
  }

  // ---------------------------------------------------------------- per frame
  update(dt, camPos) {
    if (camPos) this.streamColliders(camPos);
    if (this.ferris) { this.ferris.rotation.z += dt * .12; for (const g of this.gondolas) g.rotation.z = -this.ferris.rotation.z; }
    if (this.foam) { this.foamT = (this.foamT || 0) + dt; this.foam.forEach((m, i) => { const k = (this.foamT * .11 + i / 3) % 1; m.position.z = SHORE_Z + 12 - k * 26; m.position.y = Math.max(-.40, -.02 - Math.max(0, (m.position.z - (SHORE_Z - 18)) * .0857)) + .02; m.material.opacity = Math.sin(k * Math.PI) * .9; }); }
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
      const far = this.quality.far + 60;
      this.allCull ||= this.cullable.concat(this.group.userData.cullable);
      for (const m of this.allCull) {
        const bs = m.isInstancedMesh ? m.boundingSphere : m.geometry.boundingSphere;
        const dx = bs.center.x - camPos.x, dz = bs.center.z - camPos.z;
        m.visible = Math.hypot(dx, dz) - bs.radius < (m.userData.prop ? this.quality.props : far);
      }
    }
  }
  // walkable height at a point (road 0, sidewalks, sloping beach, pier)
  heightAt(x, z) {
    if (z > SHORE_Z - 18) { const t = SHORE_Z + 120; if ((Math.abs(x - 600) < 8 || (Math.abs(x - 600) < 22 && z > t - 44)) && z < t) return .06; return -(z - (SHORE_Z - 18)) * .0857; }
    if (x < 0 || z < 0 || x > SIZE || z > SIZE) return 0;
    const u = x % P, v = z % P;
    return u > RW && u < P - RW && v > RW && v < P - RW ? CURB : 0;
  }
  // which signal applies to a car travelling along X (A) or Z (B)
  signalFor(alongX) { return alongX ? this.signal.A : this.signal.B; }
}

// Split instances into spatial chunks so each batch can be frustum/shadow culled on its own.
function chunkedInstances(group, geo, mat, matrices, { cast = true, receive = false, size = 300, far } = {}) {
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
    if (far !== undefined) im.userData.prop = 1;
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
