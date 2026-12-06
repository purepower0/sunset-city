import * as THREE from 'three';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { assets } from './assets.js';

// Animated people: CC0 Quaternius bodies and animations, dressed in Blender. Each person is one draw call.
// Gameplay code only fills in a pose (position, yaw, speed, aim, down, weapon...); this picks and blends animations.
const SKIN = [0xffffff, 0xf3dcc8, 0xe0bfa2, 0xc89d7c, 0xa37a5c, 0x7d5a44, 0x5f4434];
const SHIRT = [0xe9e6df, 0x23303f, 0x7d8f9c, 0x9a3434, 0x35614f, 0xc9a66b, 0x3f5288, 0x191a1c, 0x9b9b98, 0x75598f, 0xd2703f, 0x66803f, 0xd9cdb4, 0xa84658, 0x4c8aa8];
const PANTS = [0x2b3a58, 0x3a4a66, 0x22252b, 0x8a7a5e, 0x1b1c20, 0x55617a, 0x5d5347, 0x9b9484];
const SHOES = [0x161616, 0xdedad2, 0x4b3324, 0x2b2b2e, 0x8b2b2b];
const HAIR = [0x1b1410, 0x3a2515, 0x5b3d22, 0x0d0c0c, 0x8d6f45, 0x2b2421, 0xb08a52, 0x6b6560];
const LOOKS = ['m_tee', 'm_hood', 'm_shirt', 'm_shorts', 'f_tee', 'f_jacket', 'f_shorts'];
const LOCO = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop'];
const ARM = /^(clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/;

const _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _d = new THREE.Quaternion(), _x = new THREE.Vector3(1, 0, 0);
let S = null;

function setup() {
  if (S) return S;
  const male = assets.models.people_m, female = assets.models.people_f;
  const clips = { m: {}, f: {} };
  const rest = (g) => { let v; g.scene.traverse((o) => { if (o.isBone && o.name === 'pelvis') v = o.position.clone(); }); return v; };
  const rm = rest(male), rf = rest(female);
  for (const c of male.animations) {
    clips.m[c.name] = c;
    const f = c.clone(); // same motion, re-based on the woman's hip height
    for (const t of f.tracks) if (t.name === 'pelvis.position') {
      t.values = t.values.slice();
      for (let i = 0; i < t.values.length; i += 3) { t.values[i] = rf.x + (t.values[i] - rm.x) * .97; t.values[i + 1] = rf.y + (t.values[i + 1] - rm.y) * .97; t.values[i + 2] = rf.z + (t.values[i + 2] - rm.z) * .97; }
    }
    clips.f[c.name] = f;
  }
  // one template per look: skeleton + a single skinned mesh + its far-distance version
  const looks = {};
  for (const [sex, g] of [['m', male], ['f', female]]) {
    const names = []; g.scene.traverse((o) => { if (o.isSkinnedMesh && !o.name.endsWith('_lod')) names.push(o.name); });
    for (const n of names) {
      const t = skeletonClone(g.scene), kill = []; let lod = null;
      t.traverse((o) => { if (o.isSkinnedMesh) { if (o.name === n + '_lod') lod = o.geometry; if (o.name !== n) kill.push(o); } });
      for (const o of kill) o.removeFromParent();
      looks[n] = { scene: t, lod, sex };
    }
  }
  // measure each gait's real ground speed from the planted foot, so feet don't slide
  const probe = skeletonClone(looks.m_tee.scene), mx = new THREE.AnimationMixer(probe), B = {};
  probe.traverse((o) => { if (o.isBone) B[o.name] = o; });
  const at = (clip, t) => { mx.stopAllAction(); mx.clipAction(clips.m[clip]).reset().play(); mx.setTime(t); probe.updateMatrixWorld(true); };
  const speeds = LOCO.map((c, i) => {
    if (!i) return 0;
    const dur = clips.m[c].duration, N = 48, pts = [];
    for (let k = 0; k <= N; k++) { at(c, dur * k / N * .999); pts.push(B.ball_l.getWorldPosition(new THREE.Vector3())); }
    const lo = Math.min(...pts.map((p) => p.y)); let sum = 0, n = 0;
    for (let k = 0; k < N; k++) if (pts[k].y < lo + .025 && pts[k + 1].y < lo + .025) { sum += (pts[k].z - pts[k + 1].z) / (dur / N); n++; }
    return Math.max([0, 1, 2.4, 4.5][i], Math.min([0, 2.2, 5, 9][i], n ? sum / n : [0, 1.4, 3.6, 6.2][i]));
  });
  // the aiming pose, plus how a gun must sit in the hand so it points exactly where you aim
  at('Pistol_Aim_Neutral', .05);
  const aim = {}; for (const n in B) if (ARM.test(n)) aim[n] = B[n].quaternion.clone();
  const chest = B.spine_03.getWorldQuaternion(new THREE.Quaternion()), head = B.Head.getWorldQuaternion(new THREE.Quaternion());
  const gunQ = B.hand_r.getWorldQuaternion(new THREE.Quaternion()).invert();
  const gunP = new THREE.Vector3(0, .035, .085).applyQuaternion(gunQ);
  S = { clips, looks, speeds, aim, chest, head, gunQ, gunP };
  return S;
}

function outfitMaterial(c, sex, style) {
  const m = new THREE.MeshStandardMaterial({ map: assets.skin[sex], vertexColors: true, roughness: .8, metalness: 0 });
  const C = (h) => ({ value: new THREE.Color(h) });
  const u = { uSkin: C(c.skin), uShirt: C(c.shirt), uPants: C(c.pants), uShoes: C(c.shoes), uHair: C(c.hair), uStyle: { value: style } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <color_pars_vertex>', 'varying vec4 vMask; varying vec3 vB;').replace('#include <color_vertex>', 'vMask = color; vB = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <color_pars_fragment>', `varying vec4 vMask; varying vec3 vB; uniform vec3 uSkin,uShirt,uPants,uShoes,uHair; uniform float uStyle; float gR;
      float hh(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float n3(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(hh(i),hh(i+vec3(1,0,0)),f.x),mix(hh(i+vec3(0,1,0)),hh(i+vec3(1,1,0)),f.x),f.y),mix(mix(hh(i+vec3(0,0,1)),hh(i+vec3(1,0,1)),f.x),mix(hh(i+vec3(0,1,1)),hh(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <color_fragment>', `
        bool r=vMask.r>.5, g=vMask.g>.5, b=vMask.b>.5; gR=.62;
        if(r&&!g&&!b){ vec3 k=uShirt;
          if(uStyle>1.5&&uStyle<2.5) k=mix(k,vec3(.85),step(.35,sin(vB.y*95.))*.8);
          else if(uStyle>2.5&&abs(vB.x)<.095&&vB.y>1.20&&vB.y<1.36&&vB.z>0.) k=mix(k,vec3(.9,.86,.78)-k*.5,.85);
          diffuseColor.rgb=k*(.80+.30*n3(vB*vec3(16.,9.,16.))+.06*n3(vB*220.)); gR=.9; }
        else if(g&&!r&&!b){ diffuseColor.rgb=uPants*(.72+.30*n3(vB*vec3(22.,10.,22.))+.30*n3(vB*240.)); gR=.92; }
        else if(b&&!r&&!g){ diffuseColor.rgb=vB.y<.022?vec3(.62,.6,.56):uShoes*(.85+.3*n3(vB*40.)); gR=.6; }
        else if(r&&g&&!b){ diffuseColor.rgb=uHair*(.55+.9*n3(vB*vec3(130.,26.,130.))); gR=.55; }
        else if(r&&b&&!g){ diffuseColor.rgb=vec3(.75,.55,.12); gR=.3; }
        else if(!(g&&b)) diffuseColor.rgb*=uSkin; else gR=.15;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;');
  };
  m.customProgramCacheKey = () => 'outfit2';
  return m;
}

const gunMat = new THREE.MeshStandardMaterial({ color: 0x202225, roughness: .38, metalness: .75 }), gripMat = new THREE.MeshStandardMaterial({ color: 0x2c241d, roughness: .8 });
function gun(kind) {
  const g = new THREE.Group();
  const b = (w, h, d, x, y, z, m = gunMat) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); g.add(o); return o; };
  if (kind === 'pistol') { b(.028, .036, .19, 0, .03, .03); b(.026, .02, .15, 0, .004, .02); b(.028, .10, .045, 0, -.045, -.045, gripMat).rotation.x = .2; b(.008, .012, .012, 0, .054, .11); }
  else if (kind === 'smg') { b(.04, .07, .30, 0, .02, .06); b(.03, .10, .045, 0, -.06, -.05, gripMat); b(.028, .16, .04, 0, -.08, .08); b(.02, .02, .12, 0, .03, .26); b(.03, .03, .16, 0, .03, -.16); }
  else if (kind === 'shotgun') { b(.035, .05, .34, 0, .02, .02); b(.026, .026, .42, 0, .035, .36); b(.03, .035, .18, 0, 0, .32, gripMat); b(.035, .09, .26, 0, -.02, -.22, gripMat); }
  else { b(.04, .07, .40, 0, .02, .06); b(.02, .02, .30, 0, .03, .38); b(.034, .05, .20, 0, .025, .28, gripMat); b(.03, .16, .05, 0, -.07, .12).rotation.x = -.25; b(.03, .09, .04, 0, -.05, -.04, gripMat); b(.035, .09, .22, 0, 0, -.22); b(.02, .04, .10, 0, .08, .02); }
  return g;
}

export class HumanRenderer {
  constructor(scene, quality = {}) {
    this.scene = scene; this.list = []; this.shadow = !!quality.liveShadows;
    this.lodDist = quality.id === 'low' ? 9 : quality.id === 'high' ? 26 : 16;
  }

  create(o = {}) {
    const st = setup(), pick = (a) => a[Math.floor(Math.random() * a.length)];
    const look = o.look || (o.cap ? 'm_cop' : pick(LOOKS)), L = st.looks[look] || st.looks.m_tee;
    const rig = skeletonClone(L.scene), bones = {}; let mesh = null;
    const mat = outfitMaterial({ skin: o.skin ?? pick(SKIN), shirt: o.shirt ?? pick(SHIRT), pants: o.pants ?? pick(PANTS), shoes: o.shoes ?? pick(SHOES), hair: o.hair ?? pick(HAIR) }, L.sex, o.style ?? (o.cap ? 0 : Math.floor(Math.random() * 4)));
    rig.traverse((n) => { if (n.isBone) bones[n.name] = n; if (n.isSkinnedMesh) mesh = n; });
    mesh.material = mat; mesh.castShadow = this.shadow; mesh.receiveShadow = true;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .9, 0), 1.7);
    const mixer = new THREE.AnimationMixer(rig), clips = st.clips[L.sex];
    const act = (n, once) => { const a = mixer.clipAction(clips[n]); if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } return a; };
    const loco = LOCO.map((n, i) => { const a = act(n); a.play(); a.time = Math.random() * a.getClip().duration; a.setEffectiveWeight(i ? 0 : 1); return a; });
    const ex = { jump: act('Jump_Loop'), talk: act('Idle_Talking_Loop'), death: act('Death01', true), jab: act('Punch_Jab', true), cross: act('Punch_Cross', true) };
    for (const k of ['jump', 'talk']) { ex[k].play(); ex[k].setEffectiveWeight(0); }
    const scale = o.scale ?? (.95 + Math.random() * .08);
    rig.scale.setScalar(scale); this.scene.add(rig);
    const h = {
      x: 0, y: 0, z: 0, yaw: 0, phase: 0, move: 0, run: 0, speed: 0, visible: true, grounded: true, down: 0, scale, aim: 0, weapon: o.weapon || null, punch: 0, aimPitch: 0, talk: !!o.talk,
      _r: { rig, mesh, mat, mixer, loco, ex, bones, lod: L.lod, full: mesh.geometry, guns: {}, aimW: 0, dead: false, w: [1, 0, 0, 0], airW: 0, tick: 0, frame: Math.floor(Math.random() * 4), combo: 0, phase: Math.random() },
    };
    this.list.push(h);
    return h;
  }
  remove(h) {
    const i = this.list.indexOf(h); if (i >= 0) this.list.splice(i, 1);
    const r = h._r; this.scene.remove(r.rig); r.mixer.stopAllAction(); r.mixer.uncacheRoot(r.rig); r.mat.dispose();
  }

  update(dt = 1 / 60, cam) {
    const st = setup();
    for (const h of this.list) {
      const r = h._r, rig = r.rig;
      rig.visible = h.visible; if (!h.visible) continue;
      rig.position.set(h.x, h.y, h.z); rig.rotation.y = h.yaw;
      const far = cam ? Math.hypot(h.x - cam.x, h.z - cam.z) : 0;
      if (far > 130) { rig.visible = false; continue; }
      const g = far > this.lodDist && !h.isPlayer ? r.lod : r.full;
      if (r.mesh.geometry !== g) r.mesh.geometry = g;
      // distant people animate at a lower rate
      r.tick += dt;
      const every = h.isPlayer || far < 25 ? 1 : far < 55 ? 2 : 4;
      if (++r.frame % every) continue;
      const s = r.tick; r.tick = 0; if (s <= 0) continue;

      const down = h.down > .5;
      if (down && !r.dead) { r.dead = true; r.ex.death.reset().setEffectiveWeight(1).setEffectiveTimeScale(1.5).fadeIn(.12).play(); }
      if (!down && r.dead) { r.dead = false; r.ex.death.fadeOut(.35); }
      // blend idle / walk / jog / sprint by speed
      const sp = h.speed || 0, V = st.speeds;
      let w = [1, 0, 0, 0];
      if (sp > .12) {
        w = [0, 0, 0, 0];
        if (sp >= V[3]) w[3] = 1;
        else {
          let k = 1; while (sp > V[k]) k++;
          const t = (sp - V[k - 1]) / (V[k] - V[k - 1]);
          if (k === 1) { w[1] = Math.min(1, t * 2.2); w[0] = 1 - w[1]; } else { w[k - 1] = 1 - t; w[k] = t; }
        }
      }
      const air = h.grounded === false && !r.dead ? 1 : 0; r.airW += (air - r.airW) * (1 - Math.exp(-14 * s));
      const bl = 1 - Math.exp(-11 * s), live = r.dead ? 0 : 1;
      // all gaits share one stride phase so blends never scissor the legs
      let cyc = 0, ws = 0;
      for (let i = 1; i < 4; i++) { cyc += r.loco[i].getClip().duration * w[i] * (V[i] / Math.max(.4, sp)); ws += w[i]; }
      if (ws > 0) { r.phase = (r.phase + s / Math.max(.3, cyc / ws) * (h.aim && h.fwd < -.5 ? -1 : 1) + 1) % 1; }
      for (let i = 0; i < 4; i++) {
        r.w[i] += (w[i] - r.w[i]) * bl;
        const a = r.loco[i];
        a.setEffectiveWeight(r.w[i] * live * (1 - r.airW * .9) * (h.talk && !i ? .15 : 1));
        if (i) { a.setEffectiveTimeScale(0); a.time = r.phase * a.getClip().duration; }
      }
      r.ex.jump.setEffectiveWeight(r.airW);
      r.ex.talk.setEffectiveWeight(h.talk && sp < .15 && live ? .85 : 0);
      if (h.punch > .9 && !r.punching) {
        r.punching = true; h.punch = 0;
        const a = r.combo++ % 2 ? r.ex.cross : r.ex.jab;
        a.reset().setEffectiveWeight(3).setEffectiveTimeScale(1.7).fadeIn(.04).play();
        setTimeout(() => { a.fadeOut(.15); r.punching = false; }, 300);
      }
      r.mixer.update(s);

      // weapon in hand; aiming overrides the arms, chest and head
      const armed = h.weapon && h.weapon !== 'fists' && !r.dead ? h.weapon : null;
      if (armed && !r.guns[armed]) { const m = gun(armed); m.position.copy(st.gunP); m.quaternion.copy(st.gunQ); r.bones.hand_r.add(m); r.guns[armed] = m; }
      for (const k in r.guns) r.guns[k].visible = k === armed && far < 60;
      r.aimW += ((h.aim && armed ? 1 : 0) - r.aimW) * (1 - Math.exp(-18 * s));
      if (r.aimW > .01) {
        const pitch = Math.max(-.9, Math.min(.9, h.aimPitch || 0));
        rig.updateMatrixWorld(true);
        for (const [n, ref] of [['spine_03', st.chest], ['Head', st.head]]) {
          const b = r.bones[n];
          b.parent.getWorldQuaternion(_p); _d.setFromAxisAngle(_x, pitch);
          _q.copy(_p).invert().multiply(rig.quaternion).multiply(_d).multiply(ref);
          b.quaternion.slerp(_q, r.aimW); b.updateMatrixWorld(true);
        }
        for (const n in st.aim) r.bones[n].quaternion.slerp(st.aim[n], r.aimW);
      }
    }
  }
}
