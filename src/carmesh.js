import * as THREE from 'three';
import { assets } from './assets.js';

// Cars are drawn cheaply: the whole body is one draw call (paint, glass, chrome and lights are baked into
// vertex attributes) and every wheel in the city shares a single instanced batch.
const LOOK = { // rgb, roughness, metalness, paint?, light (1 head, 2 tail)
  car_paint: [1, 1, 1, .28, .25, 1, 0], car_glass: [.02, .026, .032, .06, .55, 0, 0], car_trim: [.02, .02, .021, .7, 0, 0, 0], car_chrome: [.8, .8, .82, .18, 1, 0, 0],
  car_headlight: [.8, .83, .86, .1, .4, 0, 1], car_taillight: [.4, .012, .012, .15, .1, 0, 2], car_plate: [.8, .8, .77, .5, 0, 0, 0], car_tire: [.016, .016, .017, .92, 0, 0, 0], car_rim: [.56, .57, .6, .3, .9, 0, 0],
};
const baked = {};

function bakeNode(node) {
  const pos = [], nrm = [], col = [], pbr = [], idx = [];
  node.updateMatrixWorld(true);
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  node.traverse((o) => {
    if (!o.isMesh) return;
    const L = LOOK[o.material.name] || LOOK.car_trim, g = o.geometry, off = pos.length / 3, P = g.attributes.position, N = g.attributes.normal;
    nm.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nrm.push(v.x, v.y, v.z);
      col.push(L[0], L[1], L[2]); pbr.push(L[3], L[4], L[5], L[6]);
    }
    if (g.index) for (const i of g.index.array) idx.push(i + off); else for (let i = 0; i < P.count; i++) idx.push(i + off);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aPbr', new THREE.Float32BufferAttribute(pbr, 4));
  g.setIndex(idx); g.computeBoundingSphere();
  return g;
}
export function carGeo(type) {
  if (!baked[type]) { const s = assets.models[type]; baked[type] = { body: bakeNode(s.getObjectByName('car_body')), lod: bakeNode(s.getObjectByName('car_lod')) }; }
  return baked[type];
}
export function carMaterial(paint, police) {
  const m = new THREE.MeshStandardMaterial({ envMapIntensity: 1.25 });
  const u = m.userData.u = { uPaint: { value: new THREE.Color(paint) }, uBrake: { value: 0 }, uChar: { value: 0 }, uPolice: { value: police ? 1 : 0 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aCol; attribute vec4 aPbr; varying vec3 vCol; varying vec4 vPbr; varying vec3 vLoc;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCol=aCol; vPbr=aPbr; vLoc=position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uPaint; uniform float uBrake,uChar,uPolice; varying vec3 vCol; varying vec4 vPbr; varying vec3 vLoc;')
      .replace('#include <map_fragment>', `
        vec3 pc = uPaint;
        if (uPolice > .5) pc = (abs(vLoc.x + .1) < 1.05 && vLoc.y < .86) || vLoc.y > 1.33 ? vec3(.86) : vec3(.012,.013,.016);
        diffuseColor.rgb = mix(vCol, pc, vPbr.z) * mix(1., .08, uChar);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(vPbr.x, .95, uChar);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPbr.y * (1. - uChar);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += (1. - uChar) * (vPbr.w > 1.5 ? vec3(.25 + uBrake * 1.6, .01, .01) : vPbr.w > .5 ? vec3(.28,.29,.3) : vec3(0.));');
  };
  m.customProgramCacheKey = () => 'car';
  return m;
}

const MAXW = 260;
const _m = new THREE.Matrix4(), _l = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

export class WheelBatch {
  constructor(scene, shadows) {
    this.mesh = new THREE.InstancedMesh(bakeNode(assets.models.sedan.getObjectByName('wheel')), carMaterial(0x888888), MAXW);
    this.mesh.frustumCulled = false; this.mesh.castShadow = shadows; this.n = 0;
    scene.add(this.mesh);
  }
  begin() { this.n = 0; }
  // a wheel's pose inside its car: position, steering angle, spin
  add(carMatrix, x, y, z, steer, spin, R, tw) {
    if (this.n >= MAXW) return;
    _q.setFromEuler(_e.set(0, steer + (z > 0 ? Math.PI : 0), z > 0 ? spin : -spin, 'YXZ'));
    _l.compose(_p.set(x, y, z), _q, _s.set(R / .34, R / .34, tw / .24));
    this.mesh.setMatrixAt(this.n++, _m.multiplyMatrices(carMatrix, _l));
  }
  end() { this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true; }
}

// soft contact shadows under people and cars
export class Blobs {
  constructor(scene) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 4, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,.75)'); g.addColorStop(.55, 'rgba(0,0,0,.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    const m = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, fog: false, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m, 160);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.n = 0;
    scene.add(this.mesh);
  }
  begin() { this.n = 0; }
  add(x, y, z, yaw, sx, sz) { if (this.n < 160) this.mesh.setMatrixAt(this.n++, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, yaw, 0, 'XYZ')), _s.set(sx, 1, sz))); }
  end() { this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true; }
}
