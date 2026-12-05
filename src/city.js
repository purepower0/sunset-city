import * as THREE from 'three';
import { GeoBuilder } from './geo.js';
import { pbr, assets } from './assets.js';
import { buildFacadeMaterials } from './facades.js';
import { rng } from './util.js';

// ---------------------------------------------------------------- layout constants
export const N = 12;          // blocks per side
export const P = 100;         // road-centre spacing (m)
export const RW = 7;          // road half width (4 lanes of 3.5 m)
export const SW = 4;          // sidewalk width
export const CURB = 0.15;     // sidewalk height
export const SIZE = N * P;    // 1200 m city
export const BEACH_Z = SIZE + RW;   // sand starts here
export const SHORE_Z = SIZE + 110;  // water starts here
export const LANES = [1.75, 5.25];  // lane centre offsets to the right of travel direction
const CHUNK = 3;              // blocks per chunk side

export function districtOf(bx, bz) {
  if (bz === N - 1) return 'beach';
  const d = Math.max(Math.abs(bx - 5.5), Math.abs(bz - 5));
  if (d <= 1.5) return 'downtown';
  if (d <= 3) return 'midtown';
  return 'residential';
}

const TINTS = {
  stucco: [[1, 0.97, 0.9], [0.98, 0.88, 0.76], [0.93, 0.95, 0.98], [1, 0.92, 0.84], [0.88, 0.93, 0.86], [1, 0.86, 0.8], [0.96, 0.96, 0.96]],
  office: [[1, 1, 1], [0.92, 0.9, 0.86], [0.85, 0.87, 0.9]],
  glass: [[1, 1, 1], [0.85, 0.95, 1], [0.95, 0.92, 0.85], [0.8, 0.9, 0.88]],
  brick: [[1, 1, 1], [0.95, 0.85, 0.8], [0.9, 0.9, 0.9]],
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
    this.palms = []; this.lights = []; this.dashes = []; this.yellow = []; this.cross = [];
    this.mats = {
      asphalt: pbr('asphalt_02', { size: 6, color: 0x8c8c8c, normalScale: 0.7 }),
      sidewalk: pbr('concrete_pavement', { size: 3 }),
      grass: pbr('leafy_grass', { size: 4 }),
      sand: pbr('coast_sand_01', { size: 5 }),
      roofFlat: pbr('concrete_pavement', { size: 6, color: 0x8d8d8d }),
      roofClay: pbr('clay_roof_tiles', { size: 2.5 }),
      ...buildFacadeMaterials(),
    };
    this.build();
  }

  build() {
    const chunks = new Map();
    const get = (bx, bz, key) => {
      const ck = `${Math.floor(bx / CHUNK)},${Math.floor(bz / CHUNK)}`;
      if (!chunks.has(ck)) chunks.set(ck, {});
      const c = chunks.get(ck);
      if (!c[key]) c[key] = new GeoBuilder(['stucco', 'office', 'glass', 'brick'].includes(key));
      return c[key];
    };
    for (let bx = 0; bx < N; bx++) for (let bz = 0; bz < N; bz++) this.buildBlock(bx, bz, (k) => get(bx, bz, k));
    for (const c of chunks.values()) {
      for (const [k, b] of Object.entries(c)) {
        const mesh = new THREE.Mesh(b.geometry(), this.mats[k]);
        mesh.castShadow = !['sidewalk', 'grass'].includes(k);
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
    this.buildHills();
    this.buildColliders();
  }

  buildBlock(bx, bz, B) {
    const r = this.r;
    const x0 = bx * P + RW, z0 = bz * P + RW, x1 = (bx + 1) * P - RW, z1 = (bz + 1) * P - RW;
    const district = districtOf(bx, bz);
    const park = district !== 'downtown' && district !== 'beach' && r() < 0.08;
    const blk = { bx, bz, x0, z0, x1, z1, district, park };
    this.blocks.push(blk);
    // sidewalk slab (whole block) and, for green blocks, a lawn on top of the inner area
    B('sidewalk').box(x0, 0, z0, x1, CURB, z1, null);
    this.colliders.push([x0, 0, z0, x1, CURB, z1]);
    const ix0 = x0 + SW, iz0 = z0 + SW, ix1 = x1 - SW, iz1 = z1 - SW;
    if (park || district === 'residential' || district === 'beach') {
      const g = B(district === 'beach' ? 'sand' : 'grass');
      g.quad([ix0, CURB + 0.01, iz1], [ix1, CURB + 0.01, iz1], [ix1, CURB + 0.01, iz0], [ix0, CURB + 0.01, iz0], [0, 1, 0], [[ix0, iz1], [ix1, iz1], [ix1, iz0], [ix0, iz0]]);
    }
    // street trees along the sidewalk
    const palmGap = district === 'downtown' ? 0 : district === 'beach' ? 12 : 22;
    if (palmGap) this.alongSidewalk(blk, palmGap, 1.4, (x, z) => { if (r() < 0.6) this.palms.push([x, CURB, z, r()]); });
    this.alongSidewalk(blk, 34, 0.6, (x, z, side) => this.lights.push([x, CURB, z, side]));
    if (park) { for (let i = 0; i < 14; i++) this.palms.push([r.range(ix0 + 4, ix1 - 4), CURB, r.range(iz0 + 4, iz1 - 4), r()]); return; }

    if (district === 'residential' || district === 'beach') {
      // houses on lots around the edge of the block, facing the street
      const lots = 4, lotW = (ix1 - ix0) / lots;
      for (let side = 0; side < 4; side++) {
        for (let i = 0; i < lots; i++) {
          if (r() < 0.12) continue; // empty lot
          const w = r.range(11, Math.min(16, lotW - 3)), d = r.range(10, 14);
          const h = r() < 0.4 ? 6.4 : 3.2;
          const t = (i + 0.5) * lotW + r.range(-1.5, 1.5);
          const set = r.range(4, 7);
          let cx, cz, ww = w, dd = d;
          if (side === 0) { cx = ix0 + t; cz = iz0 + set + d / 2; }
          else if (side === 1) { cx = ix0 + t; cz = iz1 - set - d / 2; }
          else if (side === 2) { cx = ix0 + set + d / 2; cz = iz0 + t; ww = d; dd = w; }
          else { cx = ix1 - set - d / 2; cz = iz0 + t; ww = d; dd = w; }
          // keep corner lots from overlapping
          if ((side >= 2) && (i === 0 || i === lots - 1)) continue;
          this.building(B, cx - ww / 2, cz - dd / 2, cx + ww / 2, cz + dd / 2, h, 'stucco', true);
        }
      }
      return;
    }
    if (district === 'midtown') {
      const split = r() < 0.5;
      const parts = split ? [[ix0, iz0, (ix0 + ix1) / 2 - 2, iz1], [(ix0 + ix1) / 2 + 2, iz0, ix1, iz1]] : [[ix0, iz0, ix1, (iz0 + iz1) / 2 - 2], [ix0, (iz0 + iz1) / 2 + 2, ix1, iz1]];
      for (const p of parts) {
        const style = r() < 0.5 ? 'office' : 'brick';
        const floors = r.int(4, 10);
        const inset = r.range(0, 3);
        this.building(B, p[0] + inset, p[1] + inset, p[2] - inset, p[3] - inset, floors * (style === 'office' ? 3.6 : 3.4), style, false);
      }
      return;
    }
    // downtown: towers on a plaza
    const n = r() < 0.5 ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const w = n === 1 ? r.range(36, 52) : r.range(26, 32), d = n === 1 ? r.range(36, 52) : r.range(44, 60);
      const cx = n === 1 ? (ix0 + ix1) / 2 : (i === 0 ? ix0 + w / 2 + 3 : ix1 - w / 2 - 3);
      const cz = (iz0 + iz1) / 2;
      const style = r() < 0.65 ? 'glass' : 'office';
      const h = Math.round(r.range(16, 46)) * 3.8;
      this.building(B, cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, h, style, false);
      // podium crown / setback tower on tall buildings
      if (h > 100 && r() < 0.6) this.building(B, cx - w / 3, cz - d / 3, cx + w / 3, cz + d / 3, h + r.range(15, 40), style, false, h);
    }
  }

  alongSidewalk(blk, gap, inset, fn) {
    const { x0, z0, x1, z1 } = blk;
    for (let x = x0 + gap / 2; x < x1 - 3; x += gap) { fn(x, z0 + inset, 0); fn(x, z1 - inset, 1); }
    for (let z = z0 + gap / 2; z < z1 - 3; z += gap) { fn(x0 + inset, z, 2); fn(x1 - inset, z, 3); }
  }

  building(B, x0, z0, x1, z1, h, style, house, base = CURB) {
    const r = this.r;
    const mat = this.mats[style];
    const bay = mat.userData.bay, fl = mat.userData.floor;
    const tint = r.pick(TINTS[style]);
    const g = B(style);
    const y0 = base, y1 = base + h;
    // walls: u in bays, v in floors -> one texture tile per window bay
    const wall = (ax, az, bx2, bz2, nrm) => {
      const len = Math.hypot(bx2 - ax, bz2 - az);
      const u1 = Math.max(1, Math.round(len / bay));
      const v0 = (y0 - CURB) / fl, v1 = (y1 - CURB) / fl;
      g.quad([ax, y0, az], [bx2, y0, bz2], [bx2, y1, bz2], [ax, y1, az], nrm, [[0, v0], [u1, v0], [u1, v1], [0, v1]], tint);
    };
    wall(x0, z1, x1, z1, [0, 0, 1]);
    wall(x1, z0, x0, z0, [0, 0, -1]);
    wall(x1, z1, x1, z0, [1, 0, 0]);
    wall(x0, z0, x0, z1, [-1, 0, 0]);
    if (house) {
      // gable roof along the longer side, clay tiles
      const roof = B('roofClay');
      const along = (x1 - x0) >= (z1 - z0);
      const o = 0.5, rh = 2.4;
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
    } else {
      const roof = B('roofFlat');
      roof.box(x0, y1, z0, x1, y1 + 0.6, z1, null); // parapet slab
      if (h > 30) { // rooftop units break up the skyline
        const r2 = this.r;
        for (let i = 0; i < 2; i++) {
          const cx = r2.range(x0 + 4, x1 - 8), cz = r2.range(z0 + 4, z1 - 8);
          roof.box(cx, y1 + 0.6, cz, cx + r2.range(3, 6), y1 + r2.range(2, 4), cz + r2.range(3, 6), null);
        }
      }
    }
    this.colliders.push([x0, base, z0, x1, y1 + (house ? 2.4 : 0.6), z1]);
  }

  buildGround() {
    // asphalt under the whole city, sand beach to the south, grass outskirts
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
    // ocean
    const waterTex = makeWaterNormals();
    this.waterNormals = waterTex;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(6000, 3000).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x1d4a5e, roughness: 0.08, metalness: 0.1, normalMap: waterTex, normalScale: new THREE.Vector2(0.6, 0.6) }));
    water.position.set(SIZE / 2, -0.35, SHORE_Z + 1500);
    water.receiveShadow = true;
    this.group.add(water);
    this.water = water;
  }

  buildMarkings() {
    // instanced quads: dashed white lane lines, double yellow centre lines, crosswalks
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xd9a92b, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
    const W = [], Y = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const put = (arr, x, z, len, wid, alongX) => {
      q.setFromAxisAngle(up, alongX ? 0 : Math.PI / 2);
      p.set(x, 0.02, z); s.set(len, 1, wid);
      arr.push(m.compose(p, q, s).clone());
    };
    for (let k = 0; k <= N; k++) {
      for (let seg = 0; seg < N; seg++) {
        const a = seg * P + RW + 4, b = (seg + 1) * P - RW - 4, mid = (a + b) / 2, L = b - a;
        // road along X at z = k*P, and along Z at x = k*P
        for (const alongX of [true, false]) {
          const c = k * P;
          const at = (along, off) => alongX ? [along, c + off] : [c + off, along];
          for (const off of [-0.15, 0.15]) { const [x, z] = at(mid, off); put(Y, x, z, L, 0.12, alongX); }
          for (const off of [-3.5, 3.5]) for (let d = a + 1.5; d < b; d += 9) { const [x, z] = at(d, off); put(W, x, z, 3, 0.13, alongX); }
          // crosswalk stripes near each end
          for (const end of [seg * P + RW + 2, (seg + 1) * P - RW - 2]) {
            for (let off = -RW + 0.8; off <= RW - 0.8; off += 1.1) { const [x, z] = at(end, off); put(W, x, z, 3, 0.5, alongX); }
          }
        }
      }
    }
    for (const [arr, mat] of [[W, white], [Y, yellow]]) chunkedInstances(this.group, quad, mat, arr, { cast: false, receive: true });
  }

  buildPalms() {
    // trunk: slightly curved, tapered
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
      // the trunk bends 0.5 m along its local X at the top
      const top = new THREE.Vector3(x + Math.cos(yaw) * 0.5, y + h, z - Math.sin(yaw) * 0.5);
      C.push(new THREE.Matrix4().compose(top, q, new THREE.Vector3(1, 1, 1).multiplyScalar(0.8 + k * 0.5)));
    }
    chunkedInstances(this.group, trunkGeo, bark, T, { size: 200 });
    chunkedInstances(this.group, crownGeo, leafMat, C, { size: 200 });
    // trunk colliders (thin) so you can't drive through them
    for (const [x, y, z] of this.palms) this.colliders.push([x - 0.25, y, z - 0.25, x + 0.25, y + 4, z + 0.25]);
  }

  buildStreetLights() {
    const n = this.lights.length;
    const metal = new THREE.MeshStandardMaterial({ color: 0x5b6066, roughness: 0.45, metalness: 0.7 });
    const pole = new THREE.CylinderGeometry(0.08, 0.12, 8, 6).translate(0, 4, 0);
    const arm = new THREE.BoxGeometry(2.2, 0.12, 0.12).translate(1.0, 7.9, 0);
    const head = new THREE.BoxGeometry(0.7, 0.18, 0.35).translate(2.0, 7.8, 0);
    const geo = mergeSimple([pole, arm, head]);
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    // arm points toward the road
    const yaw = [Math.PI / 2, -Math.PI / 2, 0, Math.PI];
    const M = this.lights.map(([x, y, z, side]) => {
      q.setFromAxisAngle(up, yaw[side]);
      this.colliders.push([x - 0.15, y, z - 0.15, x + 0.15, y + 6, z + 0.15]);
      return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
    });
    chunkedInstances(this.group, geo, metal, M, { size: 300 });
  }

  buildHills() {
    // a ring of dry hills around the north/east/west horizon (the ocean is south)
    const seg = 160, R0 = 1300, R1 = 1900;
    const g = new THREE.BufferGeometry();
    const pos = [], col = [], idx = [];
    const r = rng(99);
    const noise = []; for (let i = 0; i <= seg; i++) noise.push(r());
    const cx = SIZE / 2, cz = SIZE / 2;
    for (let i = 0; i <= seg; i++) {
      const a = Math.PI + (i / seg) * Math.PI * 1.25 - Math.PI * 0.125; // skip the south arc
      const n0 = noise[i], n1 = noise[(i * 7) % seg];
      const h = 80 + 220 * (0.5 + 0.5 * Math.sin(i * 0.37) * Math.cos(i * 0.11)) + n0 * 60;
      for (const [R, y] of [[R0, -2], [(R0 + R1) / 2 + n1 * 80, h], [R1, h * 0.6]]) {
        pos.push(cx + Math.cos(a) * R, y, cz + Math.sin(a) * R);
        // distant dry hills: unlit, colour pre-blended with blue atmospheric haze (linear space)
        const k = Math.min(1, Math.max(0, y) / 300);
        const ridge = R > R0 + 10 && R < R1 - 10 ? 1 : 0;
        const base = [0.07 + k * 0.03, 0.075 + k * 0.03, 0.045 + k * 0.03];
        const sky = [0.42, 0.5, 0.62], haze = 0.42 + (1 - ridge) * 0.12 + (R >= R1 - 10 ? 0.15 : 0);
        col.push(...base.map((c, i) => c * (1 - haze) + sky[i] * haze));
      }
    }
    for (let i = 0; i < seg; i++) for (let j = 0; j < 2; j++) {
      const a = i * 3 + j, b = (i + 1) * 3 + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
    this.group.add(mesh);
  }

  buildColliders() {
    const { R, world } = this.physics;
    const body = world.createRigidBody(R.RigidBodyDesc.fixed());
    for (const [x0, y0, z0, x1, y1, z1] of this.colliders) {
      world.createCollider(R.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).setFriction(0.7), body);
    }
    // ground (city + beach), sea floor, and invisible boundary walls
    world.createCollider(R.ColliderDesc.cuboid(900, 1, 900).setTranslation(SIZE / 2, -1, SIZE / 2 + 50).setFriction(1.0), body);
    world.createCollider(R.ColliderDesc.cuboid(900, 1, 600).setTranslation(SIZE / 2, -6, SHORE_Z + 650), body);
    const wall = (x, z, hx, hz) => world.createCollider(R.ColliderDesc.cuboid(hx, 60, hz).setTranslation(x, 50, z), body);
    wall(-250, SIZE / 2, 5, 1200); wall(SIZE + 250, SIZE / 2, 5, 1200); wall(SIZE / 2, -250, 1200, 5); wall(SIZE / 2, SHORE_Z + 400, 1200, 5);
  }

  update(dt, camPos) {
    if (this.waterNormals) { this.waterNormals.offset.x += dt * 0.01; this.waterNormals.offset.y += dt * 0.006; }
    // skip whole chunks that are lost in the haze anyway
    if (camPos) {
      const far = this.quality.far + 150;
      for (const m of this.cullable.concat(this.group.userData.cullable)) {
        const bs = m.isInstancedMesh ? m.boundingSphere : m.geometry.boundingSphere;
        m.visible = bs.center.distanceTo(camPos) - bs.radius < far;
      }
    }
  }

  // helpers for AI ---------------------------------------------------------
  randomSidewalkPoint(r = Math.random) {
    const b = this.blocks[Math.floor(r() * this.blocks.length)];
    return { b, t: r() };
  }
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
    const ng = s.index ? s : s;
    pos.push(...ng.attributes.position.array); nrm.push(...ng.attributes.normal.array);
    for (const i of ng.index.array) idx.push(i + off);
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
  // central rib with leaflets on both sides, tapering to the tip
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
  // 10 drooping fronds, each a bent strip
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
  // tileable ripple normal map from summed sine waves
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
