import * as THREE from 'three';

// Mission markers: a glowing ring on the ground (or an arrow over a car), shown on the minimap too.
const MAT = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
  uniforms: { uCol: { value: new THREE.Color() }, uT: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: 'varying vec2 vUv; uniform vec3 uCol; uniform float uT; void main(){ float h=1.-vUv.y; float a=pow(h,2.2)*(.62+.14*sin(uT*3.))+smoothstep(.06,.0,vUv.y)*.5; gl_FragColor=vec4(uCol,a*.85); }',
});
export class Markers {
  constructor(game) { this.game = game; this.list = []; }
  // { x, z, r?, color?, follow? (a car or person: arrow above it), map: show on minimap }
  add(o) {
    const m = { r: 1.6, color: 0xffa24a, map: true, ...o }, g = new THREE.Group();
    if (m.follow) {
      const mat = new THREE.MeshBasicMaterial({ color: m.color, fog: false, toneMapped: false });
      const cone = new THREE.Mesh(new THREE.ConeGeometry(.42, .75, 4).rotateX(Math.PI), mat); g.add(cone); m.spin = cone; m.mats = [mat];
    } else {
      const wall = MAT(); wall.uniforms.uCol.value.set(m.color);
      const ringM = new THREE.MeshBasicMaterial({ color: m.color, transparent: true, opacity: .8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, fog: false });
      const c = new THREE.Mesh(new THREE.CylinderGeometry(m.r, m.r, 1.25, 40, 1, true).translate(0, .62, 0), wall), ring = new THREE.Mesh(new THREE.RingGeometry(m.r * .9, m.r, 48).rotateX(-Math.PI / 2), ringM);
      ring.position.y = .04; g.add(c, ring); m.wall = wall; m.mats = [wall, ringM];
    }
    m.g = g; this.game.scene.add(g); this.list.push(m); this.place(m, 0);
    return m;
  }
  remove(m) { const i = this.list.indexOf(m); if (i < 0) return; this.list.splice(i, 1); this.game.scene.remove(m.g); m.g.traverse((o) => o.geometry?.dispose()); for (const x of m.mats) x.dispose(); }
  pos(m) { if (!m.follow) return m; const p = m.follow.position || m.follow.h; return p; }
  place(m, t) {
    if (m.follow) { const p = this.pos(m); m.g.position.set(p.x, (p.y || 0) + (m.lift ?? 2.7) + Math.sin(t * 3.4) * .14, p.z); m.spin.rotation.y = t * 2; }
    else { m.g.position.set(m.x, this.game.city.heightAt(m.x, m.z) + .02, m.z); m.wall.uniforms.uT.value = t; }
  }
  inside(m, p) { const q = this.pos(m); return Math.hypot(p.x - q.x, p.z - q.z) < m.r + .4; }
  update(dt, t) { for (const m of this.list) { m.g.visible = !this.game.cut.active && m.shown !== false; this.place(m, t); } }
}
