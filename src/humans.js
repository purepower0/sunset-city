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
// tint that turns the tan skin texture into a given skin colour (may brighten it)
export function skinTone(hex) { const c = new THREE.Color(hex), b = new THREE.Color(0xa77355); return new THREE.Color().setRGB(c.r / b.r, c.g / b.g, c.b / b.b, THREE.LinearSRGBColorSpace); }
const LOOKS = ['m_tee', 'm_hood', 'm_shirt', 'm_shorts', 'f_tee', 'f_jacket', 'f_shorts'];
const LOCO = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop'];
const FINGER = /^(index|middle|ring|pinky|thumb)/;
const ARM = /^(clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/;

const _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _d = new THREE.Quaternion(), _x = new THREE.Vector3(1, 0, 0), _y = new THREE.Vector3(0, 1, 0), _x2 = new THREE.Vector3();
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
  for (const k in looks) looks[k].scene.updateMatrixWorld(true);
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
  S = { clips, looks, speeds, aim, chest, head, gunQ, gunP, stand: { m: standing(looks.m_tee.scene, clips.m), f: standing(looks.f_tee.scene, clips.f) } };
  return S;
}

// The stock idle is a wide fighting stance. Work out a natural one: feet under the hips, arms hanging loose
// (or hands folded, for funerals). Returned as bone rotations to blend over the idle.
function standing(scene, clips) {
  const rig = skeletonClone(scene), mx = new THREE.AnimationMixer(rig), B = {}, V = THREE.Vector3, rest = {};
  rig.traverse((o) => { if (o.isBone) { B[o.name] = o; rest[o.name] = o.quaternion.clone(); } });
  const reset = () => { mx.stopAllAction(); mx.clipAction(clips.Idle_Loop).reset().play(); mx.setTime(.02); rig.updateMatrixWorld(true); };
  const wp = (n) => B[n].getWorldPosition(new V()), wq = (n) => B[n].getWorldQuaternion(new THREE.Quaternion());
  const spin = (n, q) => { const b = B[n], p = b.parent.getWorldQuaternion(new THREE.Quaternion()); b.quaternion.copy(p.clone().invert().multiply(q).multiply(p).multiply(b.quaternion)); b.updateMatrixWorld(true); };
  const aimAt = (n, child, dir) => spin(n, new THREE.Quaternion().setFromUnitVectors(wp(child).sub(wp(n)).normalize(), dir.clone().normalize()));
  const ik = (a, b, c, target, pole) => {
    const pa = wp(a), l1 = wp(b).distanceTo(pa), l2 = wp(c).distanceTo(wp(b)), d = target.clone().sub(pa), L = Math.min(d.length(), (l1 + l2) * .995);
    d.normalize();
    const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), perp = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    aimAt(a, b, d.clone().multiplyScalar(x).addScaledVector(perp, h)); aimAt(b, c, pa.clone().addScaledVector(d, L).sub(wp(b)));
  };
  const take = (names) => Object.fromEntries(names.map((n) => [n, B[n].quaternion.clone()]));
  reset();
  // legs: lift the hips until the legs are nearly straight, then plant the feet
  const hipL = wp('thigh_l'), hipR = wp('thigh_r'), fl = wp('foot_l'), fr = wp('foot_r'), fy = (fl.y + fr.y) / 2, cz = (hipL.z + hipR.z) / 2, cx = (hipL.x + hipR.x) / 2;
  const reach = (wp('thigh_l').distanceTo(wp('calf_l')) + wp('calf_l').distanceTo(wp('foot_l'))) * .988;
  const up = Math.max(-.03, Math.min(.09, fy + Math.sqrt(reach * reach - .0016) - (hipL.y + hipR.y) / 2));
  const lift = new V(0, up, 0).applyQuaternion(B.pelvis.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
  const foot = {}; for (const s of ['l', 'r']) foot[s] = wq('foot_' + s);
  const toes = {}; for (const s of ['l', 'r']) { const d = wp('ball_' + s).sub(wp('foot_' + s)); toes[s] = Math.atan2(d.x, d.z); }
  B.pelvis.position.add(lift); B.pelvis.updateMatrixWorld(true);
  for (const s of ['l', 'r']) {
    const k = Math.sign(wp('thigh_' + s).x - cx);
    ik('thigh_' + s, 'calf_' + s, 'foot_' + s, new V(cx + k * .105, fy, cz - .02 + (s === 'l' ? .03 : -.02)), new V(k * .12, 0, 1));
    const want = new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), k * .2 - toes[s]).multiply(foot[s]);
    spin('foot_' + s, want.multiply(wq('foot_' + s).invert()));
  }
  const legs = take(['thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r']);
  // arms
  const armNames = Object.keys(B).filter((n) => /^(upperarm|lowerarm)_[lr]$/.test(n) || /^hand_[lr]$/.test(n)), fingers = Object.keys(B).filter((n) => FINGER.test(n));
  for (const n of fingers) B[n].quaternion.slerp(rest[n], .55);
  const loose = take(fingers);
  const arms = (to) => { for (const s of ['l', 'r']) { const sh = wp('upperarm_' + s), k = Math.sign(sh.x - cx); const [t, pole] = to(sh, k, s); ik('upperarm_' + s, 'lowerarm_' + s, 'hand_' + s, t, pole); } return { ...take(armNames), ...loose }; };
  const al = wp('upperarm_l').distanceTo(wp('lowerarm_l')) + wp('lowerarm_l').distanceTo(wp('hand_l'));
  const relaxed = arms((sh, k) => [new V(sh.x + k * .085, sh.y - al * .972, sh.z + .05), new V(k * .5, 0, -1)]);
  const hip = wp('pelvis');
  const folded = arms((sh, k, s) => [new V(cx + k * .05, hip.y + .045 + (s === 'l' ? .02 : 0), hip.z + .205), new V(k, -.25, -.35)]);
  return { legs, relaxed, folded, lift };
}

// "f_jacket+f_tee": the first one's body with the second one's hair
function getLook(st, look) {
  if (st.looks[look]) return st.looks[look];
  const [a, b] = look.split('+').map((k) => st.looks[k]); if (!a || !b) return st.looks.m_tee;
  const meshOf = (L) => { let m; L.scene.traverse((o) => { if (o.isSkinnedMesh) m = o; }); return m; };
  const A = meshOf(a), Bm = meshOf(b);
  const map = Bm.skeleton.bones.map((bn) => A.skeleton.bones.findIndex((x) => x.name === bn.name)); // bone numbers may differ between meshes
  const merge = (ga, gb) => {
    const hairy = (g, i) => { const c = g.attributes.color; return c.getX(i) > .5 && c.getY(i) > .5 && c.getZ(i) < .5; };
    const idx = [], add = []; const ia = ga.index.array, ib = gb.index.array;
    for (let i = 0; i < ia.length; i += 3) if (!(hairy(ga, ia[i]) && hairy(ga, ia[i + 1]) && hairy(ga, ia[i + 2]))) idx.push(ia[i], ia[i + 1], ia[i + 2]);
    for (let i = 0; i < ib.length; i += 3) if (hairy(gb, ib[i]) && hairy(gb, ib[i + 1]) && hairy(gb, ib[i + 2])) add.push(ib[i], ib[i + 1], ib[i + 2]);
    const uniq = [...new Set(add)], at = new Map(uniq.map((v, i) => [v, i])), na = ga.attributes.position.count, g = new THREE.BufferGeometry();
    for (const [k, attr] of Object.entries(ga.attributes)) {
      const o = gb.attributes[k]; if (!o || o.isInterleavedBufferAttribute || attr.isInterleavedBufferAttribute) continue;
      const n = attr.itemSize, arr = new attr.array.constructor((na + uniq.length) * n); arr.set(attr.array.subarray(0, na * n));
      uniq.forEach((v, i) => { for (let j = 0; j < n; j++) { let q = o.array[v * n + j]; if (k === 'skinIndex') q = Math.max(0, map[q]); arr[(na + i) * n + j] = q; } });
      g.setAttribute(k, new THREE.BufferAttribute(arr, n, attr.normalized));
    }
    g.setIndex([...idx, ...add.map((v) => na + at.get(v))]);
    return g;
  };
  const scene = skeletonClone(a.scene); let full; scene.traverse((o) => { if (o.isSkinnedMesh) { full = o; o.geometry = merge(A.geometry, Bm.geometry); } }); void full;
  return (st.looks[look] = { scene, lod: merge(a.lod, b.lod), sex: a.sex });
}

function outfitMaterial(c, sex, style) {
  const m = new THREE.MeshStandardMaterial({ map: assets.skin[sex], vertexColors: true, roughness: .8, metalness: 0 });
  const C = (h) => ({ value: new THREE.Color(h) });
  const u = { uSkin: C(c.skin), uShirt: C(c.shirt), uPants: C(c.pants), uShoes: C(c.shoes), uHair: C(c.hair), uStyle: { value: style }, uMale: { value: sex === 'm' ? 1 : 0 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <color_pars_vertex>', 'varying vec4 vMask; varying vec3 vB;').replace('#include <color_vertex>', 'vMask = color; vB = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <color_pars_fragment>', `varying vec4 vMask; varying vec3 vB; uniform vec3 uSkin,uShirt,uPants,uShoes,uHair; uniform float uStyle,uMale; float gR;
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
        else if(!(g&&b)&&(abs(vB.x)<.2&&vB.y>1.0&&vB.y<1.36||uMale>.5&&abs(vB.x)<.085&&vB.y<1.5&&vB.z>.03&&vB.y>1.0)){ diffuseColor.rgb=uShirt*.93; gR=.9; } // skin poking through the shirt
        else if(!(g&&b)) diffuseColor.rgb*=uSkin; else gR=.15;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;');
  };
  m.customProgramCacheKey = () => 'outfit4';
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
    this.lodDist = quality.id === 'low' ? 9 : quality.id === 'high' ? 26 : 16; this.cineDist = quality.id === 'low' ? 7 : quality.id === 'high' ? 45 : 20;
  }

  create(o = {}) {
    const st = setup(), pick = (a) => a[Math.floor(Math.random() * a.length)];
    const look = o.look || (o.cap ? 'm_cop' : pick(LOOKS)), L = getLook(st, look);
    const rig = skeletonClone(L.scene), bones = {}; let mesh = null;
    const mat = outfitMaterial({ skin: o.skin ?? pick(SKIN), shirt: o.shirt ?? pick(SHIRT), pants: o.pants ?? pick(PANTS), shoes: o.shoes ?? pick(SHOES), hair: o.hair ?? pick(HAIR) }, L.sex, o.style ?? (o.cap ? 0 : Math.floor(Math.random() * 4)));
    rig.traverse((n) => { if (n.isBone) bones[n.name] = n; if (n.isSkinnedMesh) mesh = n; });
    mesh.material = mat; mesh.castShadow = this.shadow; mesh.receiveShadow = true;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .9, 0), 1.7);
    const mixer = new THREE.AnimationMixer(rig), clips = st.clips[L.sex];
    const act = (n, once) => { const a = mixer.clipAction(clips[n]); if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } return a; };
    const loco = LOCO.map((n, i) => { const a = act(n); a.play(); a.time = Math.random() * a.getClip().duration; a.setEffectiveWeight(i ? 0 : 1); return a; });
    const ex = { jump: act('Jump_Loop'), talk: act('Idle_Talking_Loop'), death: act('Death01', true), jab: act('Punch_Jab', true), cross: act('Punch_Cross', true), hit: act('Hit_Chest', true) };
    for (const k of ['jump', 'talk']) { ex[k].play(); ex[k].setEffectiveWeight(0); }
    const scale = o.scale ?? (.95 + Math.random() * .08);
    rig.scale.setScalar(scale); this.scene.add(rig);
    const h = {
      x: 0, y: 0, z: 0, yaw: 0, phase: 0, move: 0, run: 0, speed: 0, visible: true, grounded: true, down: 0, scale, aim: 0, weapon: o.weapon || null, punch: 0, aimPitch: 0, talk: !!o.talk, look: null, mood: o.mood || null, anim: null, hit: 0,
      _r: { rig, mesh, mat, mixer, loco, ex, bones, lod: L.lod, full: mesh.geometry, guns: {}, aimW: 0, dead: false, w: [1, 0, 0, 0], airW: 0, tick: 0, frame: Math.floor(Math.random() * 4), combo: 0, phase: Math.random(), act, sex: L.sex, armW: 1, animW: 0, lookY: 0, lookP: 0, sway: Math.random() * 9 },
    };
    this.list.push(h);
    return h;
  }
  remove(h) {
    const i = this.list.indexOf(h); if (i >= 0) this.list.splice(i, 1);
    const r = h._r; this.scene.remove(r.rig); clearTimeout(r.hitT); r.mixer.stopAllAction(); r.mixer.uncacheRoot(r.rig); r.mat.dispose(); r.mesh.skeleton.dispose();
  }

  update(dt = 1 / 60, cam) {
    const st = setup();
    for (const h of this.list) {
      const r = h._r, rig = r.rig;
      rig.visible = h.visible; if (!h.visible) continue;
      rig.position.set(h.x, h.y, h.z); rig.rotation.y = h.yaw;
      const far = cam ? Math.hypot(h.x - cam.x, h.z - cam.z) : 0;
      if (far > 130) { rig.visible = false; continue; }
      const g = far > (this.cine ? this.cineDist : this.lodDist) && !h.isPlayer ? r.lod : r.full;
      if (r.mesh.geometry !== g) r.mesh.geometry = g;
      // distant people animate at a lower rate
      r.tick += dt;
      const every = h.isPlayer || far < 25 || this.cine && far < this.cineDist ? 1 : far < 55 ? 2 : 4;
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
        a.setEffectiveWeight(r.w[i] * live * (1 - r.airW * .9) * (h.talk && !i ? .15 : 1) * (1 - r.animW));
        if (i) { a.setEffectiveTimeScale(0); a.time = r.phase * a.getClip().duration; }
      }
      r.ex.jump.setEffectiveWeight(r.airW);
      r.talkW = (r.talkW || 0) + ((h.talk && sp < .15 && live ? .85 : 0) - (r.talkW || 0)) * (1 - Math.exp(-6 * s));
      r.ex.talk.setEffectiveWeight(r.talkW * (1 - r.animW));
      // a held pose such as crouching, by animation name
      if (h.anim && r.animName !== h.anim) { if (r.animAct) r.animAct.stop(); r.animName = h.anim; r.animAct = r.act(h.anim); r.animAct.reset().play(); }
      r.animW += ((h.anim && live ? 1 : 0) - r.animW) * (1 - Math.exp(-7 * s));
      if (r.animAct) r.animAct.setEffectiveWeight(r.animW);
      if (h.hit > 0) { h.hit = 0; if (live) { r.ex.hit.reset().setEffectiveWeight(2.5).setEffectiveTimeScale(1.5).fadeIn(.05).play(); clearTimeout(r.hitT); r.hitT = setTimeout(() => r.ex.hit.fadeOut(.2), 280); } }
      if (h.punch > .9 && !r.punching) {
        r.punching = true; h.punch = 0;
        const a = r.combo++ % 2 ? r.ex.cross : r.ex.jab;
        a.reset().setEffectiveWeight(3).setEffectiveTimeScale(1.7).fadeIn(.04).play();
        setTimeout(() => { a.fadeOut(.15); r.punching = false; }, 300);
      }
      r.mixer.update(s);

      // stand naturally: legs, then arms unless they're busy
      const still = h.guard ? 0 : r.w[0] * live * (1 - r.airW) * (1 - r.animW);
      if (still > .02) {
        const P = st.stand[r.sex], B = r.bones, busy = r.punching || r.ex.hit.isRunning();
        for (const n in P.legs) B[n].quaternion.slerp(P.legs[n], still * .94);
        B.pelvis.position.addScaledVector(P.lift, still);
        r.armW += ((busy ? 0 : 1) - r.armW) * (1 - Math.exp(-10 * s));
        const aw = still * r.armW * (1 - r.talkW / .85) * (1 - r.aimW), set = h.mood === 'folded' ? P.folded : P.relaxed;
        if (aw > .02) for (const n in set) B[n].quaternion.slerp(set[n], aw * .95);
      }
      if (r.animW > .05 && live) { const set = st.stand[r.sex].folded; for (const n in set) r.bones[n].quaternion.slerp(set[n], r.animW * .7); }
      // turn the head toward whatever they're looking at
      if (h.look || Math.abs(r.lookY) > .01) {
        let ly = 0, lp = 0;
        if (h.look && live) {
          const dx = h.look.x - h.x, dz = h.look.z - h.z, d = Math.hypot(dx, dz); ly = Math.atan2(dx, dz) - h.yaw; ly = Math.atan2(Math.sin(ly), Math.cos(ly));
          lp = -Math.atan2((h.look.y ?? h.y + 1.6) - (h.y + 1.62 * h.scale), d || 1); if (Math.abs(ly) > 2.1) ly = 0;
          ly = Math.max(-1.15, Math.min(1.15, ly)); lp = Math.max(-.4, Math.min(.5, lp));
        }
        const k = 1 - Math.exp(-4.5 * s); r.lookY += (ly - r.lookY) * k; r.lookP += (lp - r.lookP) * k;
      }
      r.sway += s;
      const nod = r.talkW > .05 ? (Math.sin(r.sway * 5.3) * .035 + Math.sin(r.sway * 2.1) * .04) * r.talkW : h.mood === 'folded' ? .16 : 0;
      if (live && (Math.abs(r.lookY) > .01 || Math.abs(r.lookP) > .01 || nod)) {
        rig.updateMatrixWorld(true);
        _x2.set(Math.cos(h.yaw + r.lookY), 0, -Math.sin(h.yaw + r.lookY));
        for (const [n, f] of [['neck_01', .4], ['Head', .6]]) {
          const b = r.bones[n]; if (!b) continue;
          b.parent.getWorldQuaternion(_p); _d.setFromAxisAngle(_x2, (r.lookP + nod) * f); _q.setFromAxisAngle(_y, r.lookY * f); _d.multiply(_q);
          _q.copy(_p).invert().multiply(_d).multiply(_p).multiply(b.quaternion); b.quaternion.copy(_q); b.updateMatrixWorld(true);
        }
      }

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
