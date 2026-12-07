import * as THREE from 'three';

// GPU particle pools (one draw call each): additive for fire/sparks/flashes, normal blend for smoke/blood/dust.
const VERT = `
attribute float size; attribute vec4 col;
varying vec4 vCol;
void main() {
  vCol = col;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * (600.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
varying vec4 vCol;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.0, length(d));
  gl_FragColor = vec4(vCol.rgb, vCol.a * a);
  #include <colorspace_fragment>
}`;

class Pool {
  constructor(scene, max, additive) {
    this.max = max; this.n = 0;
    this.p = new Float32Array(max * 3); this.s = new Float32Array(max); this.c = new Float32Array(max * 4);
    this.v = new Float32Array(max * 3); this.life = new Float32Array(max); this.max_ = new Float32Array(max);
    this.grow = new Float32Array(max); this.grav = new Float32Array(max); this.fade = new Float32Array(max * 3);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.s, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('col', new THREE.BufferAttribute(this.c, 4).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.points = new THREE.Points(g, m); this.points.frustumCulled = false;
    scene.add(this.points);
  }
  add(x, y, z, vx, vy, vz, size, r, g, b, a, life, grow = 0, grav = 0, endColor) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3); this.s[i] = size;
    this.c.set([r, g, b, a], i * 4); this.life[i] = life; this.max_[i] = life; this.grow[i] = grow; this.grav[i] = grav;
    this.fade.set(endColor || [r, g, b], i * 3);
  }
  update(dt) {
    let j = 0;
    for (let i = 0; i < this.n; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) continue;
      if (j !== i) {
        this.p.copyWithin(j * 3, i * 3, i * 3 + 3); this.v.copyWithin(j * 3, i * 3, i * 3 + 3); this.c.copyWithin(j * 4, i * 4, i * 4 + 4);
        this.fade.copyWithin(j * 3, i * 3, i * 3 + 3);
        this.s[j] = this.s[i]; this.life[j] = this.life[i]; this.max_[j] = this.max_[i]; this.grow[j] = this.grow[i]; this.grav[j] = this.grav[i];
      }
      const k = this.life[j] / this.max_[j];
      this.v[j * 3 + 1] -= this.grav[j] * dt;
      const drag = Math.exp(-1.5 * dt);
      for (let a = 0; a < 3; a++) { this.v[j * 3 + a] *= drag; this.p[j * 3 + a] += this.v[j * 3 + a] * dt; }
      this.s[j] += this.grow[j] * dt;
      // colour drifts toward the end colour; alpha fades out over the last half of life
      for (let a = 0; a < 3; a++) this.c[j * 4 + a] += (this.fade[j * 3 + a] - this.c[j * 4 + a]) * Math.min(1, dt * 3);
      if (k < 0.5) this.c[j * 4 + 3] *= Math.pow(0.02, dt / Math.max(0.05, this.max_[j] * 0.5));
      j++;
    }
    this.n = j;
    const g = this.geo;
    g.setDrawRange(0, this.n);
    for (const k of ['position', 'size', 'col']) g.attributes[k].needsUpdate = true;
  }
}

export class Fx {
  constructor(scene, light = true) {
    this.scene = scene;
    this.glow = new Pool(scene, 1500, true);
    this.smoke = new Pool(scene, 1500, false);
    // bullet tracers: short-lived line segments
    this.tracerGeo = new THREE.BufferGeometry();
    this.tracerPos = new Float32Array(64 * 6);
    this.tracerGeo.setAttribute('position', new THREE.BufferAttribute(this.tracerPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracers = [];
    const lines = new THREE.LineSegments(this.tracerGeo, new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.6 }));
    lines.frustumCulled = false; scene.add(lines);
    // one shared flash light, moved to the latest muzzle flash / explosion
    this.light = new THREE.PointLight(0xffb060, 0, 18, 2); if (light) scene.add(this.light); // a light costs every pixel: High only
    this.lightT = 0;
    this.shake = 0;
  }
  muzzle(p, dir) {
    for (let i = 0; i < 4; i++) this.glow.add(p.x + dir.x * i * 0.12, p.y + dir.y * i * 0.12, p.z + dir.z * i * 0.12, 0, 0, 0, 0.45 - i * 0.08, 1, 0.8, 0.4, 1, 0.05);
    this.flash(p, 4, 0.05);
  }
  tracer(a, b) { this.tracers.push({ a: a.clone(), b: b.clone(), t: 0.05 }); }
  impact(p, n, kind = 'spark') {
    if (kind === 'blood') {
      for (let i = 0; i < 8; i++) this.smoke.add(p.x, p.y, p.z, (Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3, 0.12, 0.45, 0.02, 0.02, 0.9, 0.4, 0.3, 9);
      return;
    }
    for (let i = 0; i < 6; i++) this.glow.add(p.x, p.y, p.z, n.x * 3 + (Math.random() - 0.5) * 5, n.y * 3 + Math.random() * 3, n.z * 3 + (Math.random() - 0.5) * 5, 0.08, 1, 0.75, 0.4, 1, 0.25, 0, 12);
    this.smoke.add(p.x, p.y, p.z, n.x, n.y + 0.5, n.z, 0.25, 0.55, 0.53, 0.5, 0.5, 0.6, 1.2);
  }
  puff(x, y, z) { for (let i = 0; i < 5; i++) this.smoke.add(x, y, z, (Math.random() - .5) * 2, Math.random() * 1.2, (Math.random() - .5) * 2, .1, .85, .8, .74, .5, .28, .7); }
  carSmoke(p, heavy) {
    const c = heavy ? 0.12 : 0.55;
    this.smoke.add(p.x + (Math.random() - 0.5) * 0.6, p.y, p.z + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5), 1.5 + Math.random(), (Math.random() - 0.5), 0.5, c, c, c, 0.45, 2.2, 1.6);
  }
  fire(p) {
    this.glow.add(p.x + (Math.random() - 0.5) * 1.2, p.y, p.z + (Math.random() - 0.5) * 1.2, 0, 2 + Math.random() * 2, 0, 0.9, 1, 0.55, 0.15, 1, 0.5, -0.6, 0, [0.6, 0.15, 0.02]);
    if (Math.random() < 0.4) this.smoke.add(p.x, p.y + 1.2, p.z, 0, 2.5, 0, 1, 0.08, 0.08, 0.08, 0.5, 3, 1.8);
  }
  explosion(p, r = 6) {
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2, e = Math.random() * Math.PI / 2, s = (4 + Math.random() * 12) * r / 6;
      this.glow.add(p.x, p.y + 0.5, p.z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s, Math.sin(a) * Math.cos(e) * s, 1.4 + Math.random(), 1, 0.6, 0.2, 1, 0.6 + Math.random() * 0.5, -1, 2, [0.5, 0.1, 0.02]);
    }
    for (let i = 0; i < 40; i++) this.smoke.add(p.x + (Math.random() - 0.5) * r, p.y + Math.random() * 2, p.z + (Math.random() - 0.5) * r, (Math.random() - 0.5) * 6, 3 + Math.random() * 5, (Math.random() - 0.5) * 6, 2, 0.025, 0.022, 0.02, 0.75, 3 + Math.random() * 2, 2.5);
    for (let i = 0; i < 25; i++) this.glow.add(p.x, p.y + 0.5, p.z, (Math.random() - 0.5) * 30, Math.random() * 20, (Math.random() - 0.5) * 30, 0.12, 1, 0.8, 0.4, 1, 1.2, 0, 15);
    this.flash(p, 60, 0.35);
    this.shake = Math.max(this.shake, 1);
  }
  flash(p, intensity, t) { this.light.position.copy(p); this.light.intensity = intensity; this.lightT = t; this.lightI = intensity; this.lightMax = t; }
  update(dt) {
    this.glow.update(dt); this.smoke.update(dt);
    if (this.lightT > 0) { this.lightT -= dt; this.light.intensity = Math.max(0, this.lightI * this.lightT / this.lightMax); } else this.light.intensity = 0;
    this.tracers = this.tracers.filter((t) => (t.t -= dt) > 0);
    let k = 0;
    for (const t of this.tracers.slice(0, 64)) { this.tracerPos.set([t.a.x, t.a.y, t.a.z, t.b.x, t.b.y, t.b.z], k * 6); k++; }
    this.tracerGeo.setDrawRange(0, k * 2); this.tracerGeo.attributes.position.needsUpdate = true;
    this.shake = Math.max(0, this.shake - dt * 2);
  }
}
