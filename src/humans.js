import * as THREE from 'three';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { assets } from './assets.js';

// Animated people. Each human is a skinned clone of person.glb (CC0 Quaternius mannequin + animations)
// with per-person outfit colours. Gameplay code only sets a pose description on `h`
// (position, yaw, speed, aim, down, weapon...) and this renderer picks and blends animations.

const SKIN = [0xf1c7a5, 0xe0ac86, 0xc68863, 0x9c6644, 0x6b4430, 0x4a2f22, 0xd9a47e];
const SHIRT = [0xf2f2f2, 0x1f2833, 0x6b7f8f, 0x8c2f2f, 0x2f5d50, 0xc9a66b, 0x384a7a, 0x111111, 0xa8a8a8, 0x7a5c99, 0xd96c3f, 0x5e7a3a, 0xe0d6c2, 0x9b3d4e];
const PANTS = [0x23293a, 0x3b3f45, 0x1a1a1a, 0x6e6252, 0x2c3e5c, 0x8a8170, 0x4a4f3a, 0x5b4636, 0x1f2d4a];
const SHOES = [0x111111, 0xe8e8e8, 0x5a3b26, 0x2b2b2b, 0x7a7a7a];
const HAIR = [0x1b1410, 0x3a2515, 0x6b4a2b, 0x0d0d0d, 0x9c8a6e, 0x2b2b2b, 0xb08a52, 0x5a3a28];

// clip natural speeds (m/s) so feet don't slide
const LOCO = [
  { clip: 'Idle_Loop', speed: 0 },
  { clip: 'Walk_Loop', speed: 1.35 },
  { clip: 'Jog_Fwd_Loop', speed: 3.6 },
  { clip: 'Sprint_Loop', speed: 6.2 },
];
const UPPER = /shoulder|upper_arm|forearm|hand|f_|thumb/; // arm chain only: spine stays with the locomotion

let shared = null;
const _right = new THREE.Vector3(), _pq = new THREE.Quaternion(), _dq = new THREE.Quaternion(), _tq = new THREE.Quaternion();
function setup() {
  if (shared) return shared;
  const src = assets.models.person;
  const clips = {};
  for (const c of src.animations) clips[c.name] = c;
  // sample static aim poses (local bone rotations) from the pistol aim clips
  const pose = (name) => {
    const out = {}; const c = clips[name]; if (!c) return out;
    for (const tr of c.tracks) {
      if (!tr.name.endsWith('.quaternion')) continue;
      const bone = tr.name.split('.')[0];
      if (!UPPER.test(bone)) continue;
      const v = tr.values; const i = Math.floor((v.length / 4) / 2) * 4; // middle frame
      out[bone] = new THREE.Quaternion(v[i], v[i + 1], v[i + 2], v[i + 3]);
    }
    return out;
  };
  shared = { clips, aim: { mid: pose('Pistol_Aim_Neutral'), up: pose('Pistol_Aim_Up'), down: pose('Pistol_Aim_Down') } };
  return shared;
}

function outfitMaterial(colors) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
  const u = {
    uSkin: { value: new THREE.Color(colors.skin) }, uShirt: { value: new THREE.Color(colors.shirt) },
    uPants: { value: new THREE.Color(colors.pants) }, uShoes: { value: new THREE.Color(colors.shoes) }, uHair: { value: new THREE.Color(colors.hair) },
  };
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <color_pars_vertex>', 'varying vec4 vMask;')
      .replace('#include <color_vertex>', 'vMask = color;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <color_pars_fragment>', 'varying vec4 vMask; uniform vec3 uSkin, uShirt, uPants, uShoes, uHair;')
      .replace('#include <color_fragment>', `
        vec3 col = uSkin;
        col = mix(col, uShirt, vMask.r);
        col = mix(col, uPants, vMask.g);
        col = mix(col, uShoes, vMask.b);
        col = mix(col, uHair, vMask.a);
        diffuseColor.rgb *= col;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.55, 0.9, max(max(vMask.r, vMask.g), vMask.a));`);
  };
  m.customProgramCacheKey = () => 'outfit';
  return m;
}

function gunMesh(long) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.4, metalness: 0.7 });
  if (long) {
    g.add(box(0.06, 0.07, 0.55, 0, 0.02, 0.18, mat), box(0.04, 0.12, 0.05, 0, -0.06, 0.02, mat), box(0.05, 0.08, 0.22, 0, 0.0, -0.18, mat), box(0.03, 0.11, 0.06, 0, -0.08, 0.14, mat));
  } else {
    g.add(box(0.035, 0.05, 0.19, 0, 0.02, 0.06, mat), box(0.03, 0.1, 0.045, 0, -0.04, 0.0, mat));
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}
function box(w, h, d, x, y, z, mat) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; }

export class HumanRenderer {
  constructor(scene) { this.scene = scene; this.list = []; this.capMat = new THREE.MeshStandardMaterial({ color: 0x121826, roughness: 0.7 }); }

  create(opts = {}) {
    const S = setup();
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const colors = { skin: opts.skin ?? pick(SKIN), shirt: opts.shirt ?? pick(SHIRT), pants: opts.pants ?? pick(PANTS), shoes: opts.shoes ?? pick(SHOES), hair: opts.hair ?? pick(HAIR) };
    const rig = skeletonClone(assets.models.person.scene);
    const mat = outfitMaterial(colors);
    let mesh = null;
    rig.traverse((o) => {
      if (o.isSkinnedMesh) {
        o.material = mat; o.castShadow = true; o.receiveShadow = true; mesh = o;
        o.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);
      }
    });
    const bones = {}; rig.traverse((o) => { if (o.isBone) bones[o.name] = o; });
    const mixer = new THREE.AnimationMixer(rig);
    const act = (name, once) => { const a = mixer.clipAction(S.clips[name]); if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } return a; };
    const loco = LOCO.map((l) => { const a = act(l.clip); a.play(); a.setEffectiveWeight(l.speed === 0 ? 1 : 0); return a; });
    const extra = {
      jump: act('Jump_Loop'), death: act('Death01', true), punch: act('Punch_Jab', true), talk: act('Idle_Talking_Loop'), hit: act('Hit_Chest', true),
    };
    for (const k of ['jump', 'talk']) { extra[k].play(); extra[k].setEffectiveWeight(0); }
    const scale = opts.scale ?? (0.95 + Math.random() * 0.1);
    rig.scale.setScalar(scale);
    this.scene.add(rig);
    // attachments
    const hand = bones['DEF-handR'] || bones['DEF-hand.R'] || Object.values(bones).find((b) => /hand.?R$/i.test(b.name));
    const head = bones['DEF-head'] || Object.values(bones).find((b) => /head$/i.test(b.name));
    const guns = { short: gunMesh(false), long: gunMesh(true) };
    for (const gm of Object.values(guns)) { gm.visible = false; hand && hand.add(gm); gm.scale.setScalar(1 / scale); }
    // hand bone local axes: barrel along the fingers, grip down
    guns.short.position.set(0, 0.09, 0.02); guns.short.rotation.set(Math.PI / 2, 0, 0);
    guns.long.position.set(0, 0.1, 0.03); guns.long.rotation.set(Math.PI / 2, 0, 0);
    let cap = null;
    if (opts.cap && head) {
      cap = new THREE.Group();
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.112, 0.08, 14), this.capMat); crown.position.y = 0.17;
      const brim = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.012, 0.1), this.capMat); brim.position.set(0, 0.14, 0.1);
      cap.add(crown, brim); cap.scale.setScalar(1 / scale); head.add(cap);
    }
    const h = {
      x: 0, y: 0, z: 0, yaw: 0, phase: 0, move: 0, run: 0, speed: 0, visible: true, grounded: true,
      down: 0, scale, aim: 0, weapon: opts.weapon || null, cap: !!opts.cap, punch: 0, aimPitch: 0, talk: !!opts.talk,
      _r: { rig, mesh, mixer, loco, extra, bones, guns, cap, mat, aimW: 0, dead: false, lastPunch: 0, locoW: [1, 0, 0, 0], tick: 0, frame: Math.floor(Math.random() * 3) },
    };
    this.list.push(h);
    return h;
  }

  remove(h) {
    const i = this.list.indexOf(h); if (i >= 0) this.list.splice(i, 1);
    const r = h._r; this.scene.remove(r.rig); r.mixer.stopAllAction(); r.mixer.uncacheRoot(r.rig); r.mat.dispose();
  }

  update(dt = 0.016, camPos) {
    const S = setup();
    for (const h of this.list) {
      const r = h._r, rig = r.rig;
      rig.visible = h.visible;
      if (!h.visible) continue;
      rig.position.set(h.x, h.y, h.z);
      rig.rotation.set(0, h.yaw, 0);
      // distant people animate at a lower rate
      const far = camPos ? (h.x - camPos.x) ** 2 + (h.z - camPos.z) ** 2 : 0;
      if (far > 160 * 160) { rig.visible = false; continue; }
      r.tick += dt;
      const every = far > 70 * 70 ? 3 : 1;
      if (++r.frame % every && !h.isPlayer) continue;
      const step = r.tick; r.tick = 0;

      // ---- death / knock-down
      const down = h.down > 0.5;
      if (down && !r.dead) { r.dead = true; r.extra.death.reset().setEffectiveWeight(1).fadeIn(0.15).play(); }
      if (!down && r.dead) { r.dead = false; r.extra.death.fadeOut(0.4); }
      const dw = r.dead ? 1 : 0;

      // ---- locomotion blend by speed
      const sp = h.speed ?? h.move * (2 + h.run * 4);
      const air = h.grounded === false && !r.dead;
      let wts = [0, 0, 0, 0];
      if (sp < 0.15) wts[0] = 1;
      else {
        let k = 1; while (k < 3 && sp > LOCO[k].speed) k++;
        const a = LOCO[k - 1].speed, b = LOCO[k].speed, t = Math.min(1, Math.max(0, (sp - a) / (b - a)));
        if (sp > LOCO[3].speed) { wts[3] = 1; } else { wts[k - 1] = 1 - t; wts[k] = t; }
      }
      const blend = 1 - Math.exp(-12 * step);
      for (let i = 0; i < 4; i++) {
        r.locoW[i] += (wts[i] - r.locoW[i]) * blend;
        const a = r.loco[i];
        a.setEffectiveWeight(r.locoW[i] * (1 - dw) * (air ? 0.15 : 1) * (h.talk && i === 0 ? 0.2 : 1));
        if (LOCO[i].speed) a.setEffectiveTimeScale(Math.min(1.6, Math.max(0.6, sp / LOCO[i].speed)));
      }
      r.extra.jump.setEffectiveWeight(air ? 0.85 : 0);
      r.extra.talk.setEffectiveWeight(h.talk && sp < 0.15 && !r.dead ? 0.8 : 0);
      if (h.punch > 0.9 && performance.now() - r.lastPunch > 300) { r.lastPunch = performance.now(); r.extra.punch.reset().setEffectiveWeight(1).fadeIn(0.05).play(); setTimeout(() => r.extra.punch.fadeOut(0.2), 380); }
      r.mixer.update(step);

      // ---- weapon in hand + aim pose override for the upper body
      const gun = h.weapon && h.weapon !== 'fists' && !r.dead;
      r.guns.short.visible = gun && h.weapon === 'pistol';
      r.guns.long.visible = gun && h.weapon !== 'pistol';
      const wantAim = h.aim && gun ? 1 : 0;
      r.aimW += (wantAim - r.aimW) * (1 - Math.exp(-16 * step));
      if (r.aimW > 0.01) {
        const from = S.aim.mid;
        for (const name in from) {
          const b = r.bones[name]; if (!b) continue;
          b.quaternion.slerp(from[name], r.aimW);
        }
        // bend the chest and neck to follow the aim up/down (world-space tilt about the body's right axis)
        const pitch = Math.max(-0.9, Math.min(0.9, h.aimPitch || 0));
        const right = _right.set(-Math.cos(h.yaw), 0, Math.sin(h.yaw));
        for (const [name, k] of [['DEF-spine003', 0.55], ['DEF-neck', 0.35]]) {
          const b = r.bones[name]; if (!b || !b.parent) continue;
          b.parent.updateWorldMatrix(true, false);
          b.parent.getWorldQuaternion(_pq);
          _dq.setFromAxisAngle(right, -pitch * k * r.aimW);
          _tq.copy(_pq).invert().multiply(_dq).multiply(_pq);
          b.quaternion.premultiply(_tq);
        }
      }
    }
  }
}
