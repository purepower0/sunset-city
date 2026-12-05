import * as THREE from 'three';

// Accumulates triangles for one material so a whole city chunk becomes one draw call.
export class GeoBuilder {
  constructor(withColor = false) { this.p = []; this.n = []; this.uv = []; this.c = withColor ? [] : null; this.i = []; }
  get count() { return this.p.length / 3; }
  // quad a,b,c,d counter-clockwise when seen from the front; uv per corner
  quad(a, b, c, d, nrm, uvs, color) {
    const base = this.count;
    for (const v of [a, b, c, d]) { this.p.push(v[0], v[1], v[2]); this.n.push(nrm[0], nrm[1], nrm[2]); }
    for (const t of uvs) this.uv.push(t[0], t[1]);
    if (this.c) for (let k = 0; k < 4; k++) this.c.push(color[0], color[1], color[2]);
    this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  tri(a, b, c, nrm, uvs, color) {
    const base = this.count;
    for (const v of [a, b, c]) { this.p.push(v[0], v[1], v[2]); this.n.push(nrm[0], nrm[1], nrm[2]); }
    for (const t of uvs) this.uv.push(t[0], t[1]);
    if (this.c) for (let k = 0; k < 3; k++) this.c.push(color[0], color[1], color[2]);
    this.i.push(base, base + 1, base + 2);
  }
  // axis-aligned box with metre-based UVs (texture repeat handles scale). skipBottom saves triangles.
  box(x0, y0, z0, x1, y1, z1, color, skipBottom = true) {
    const top = [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]];
    this.quad(...top, [0, 1, 0], [[x0, z1], [x1, z1], [x1, z0], [x0, z0]], color);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], color);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [[x1, y0], [x0, y0], [x0, y1], [x1, y1]], color);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [[z1, y0], [z0, y0], [z0, y1], [z1, y1]], color);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [[z0, y0], [z1, y0], [z1, y1], [z0, y1]], color);
    if (!skipBottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], color);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.c) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
