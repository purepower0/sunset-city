import * as THREE from 'three';
import { prop, CEMETERY } from '../places.js';
import { Music, DROP, LOOP_END } from '../music.js';
import { Sound } from '../audio.js';
import { Chaser } from './chaser.js';

// Mission 1: Open Casket. The funeral, the fight, the hearse, the cat litter.
const L = (who, text, id, o) => ({ who, text, id: 'm01/' + id, ...o });
const E = Math.PI / 2, HEARSE = [262, 608.2], HOME = [843, 711], Y = CEMETERY.y;
const GRAVE = { x: 250.6, z: 650 }, SITE = [694, 694]; // the crash, at the 700, 700 crossing

// ------------------------------------------------------------------ setting the scene
function hearse(m) { m.clearCars(HEARSE[0], HEARSE[1], 14); const c = m.data.hearse = m.car('hearse', ...HEARSE, 0, 0x08080a); c.locked = true; return c; }

function graveside(m, casket = true) {
  const at = (o, x, z, yaw = 0, y = Y) => m.prop(o, x, y, z, yaw);
  at(prop('bier'), GRAVE.x, GRAVE.z, E);
  if (casket) { at(prop('casket_base'), GRAVE.x, GRAVE.z, E, Y + .54); at(prop('casket_lid'), GRAVE.x, GRAVE.z, E, Y + 1.01); at(prop('spray'), GRAVE.x, GRAVE.z, E, Y + 1.22); }
  at(prop('wreath'), 247.6, 654.1, -E - .35); at(prop('wreath'), 247.4, 645.9, -E + .35); at(prop('dirt'), 253.6, 654.6, .6);
  for (let i = 0; i < 14; i++) at(prop('chair'), 243.4 - Math.floor(i / 7) * 1.25, 646.4 + (i % 7) * 1.2, -E);
}
const MOURN = [[246.7, 647.0], [246.9, 648.5], [246.8, 651.6], [246.6, 653.0], [245.4, 646.3], [245.3, 647.9], [245.2, 651.9], [245.4, 653.6], [249.2, 653.2], [250.6, 653.5], [244.2, 648.8], [244.1, 651.2]];
const LOOKS = ['m_shirt', 'f_jacket+f_tee', 'm_shirt+m_hood', 'f_jacket+f_shorts', 'm_shirt+m_tee', 'f_jacket', 'm_hood', 'f_jacket+f_tee', 'm_shirt+m_tee', 'f_jacket+f_shorts', 'm_shirt', 'f_jacket'];
const DARK = [0x141417, 0x1d1c22, 0x232026, 0x17191f, 0x2a2730], HAIRS = [0x1b1410, 0x3a2515, 0x8d8a86, 0x0d0c0c, 0x6b6560, 0x5b3d22];
function mourners(m) {
  MOURN.forEach(([x, z], i) => {
    const p = m.person('mourner' + i, 'mourner', x, z, Math.atan2(GRAVE.x - x, GRAVE.z - z), { mood: 'folded', body: { look: LOOKS[i], shirt: DARK[i % 5], pants: DARK[(i + 2) % 5], hair: HAIRS[(i * 5) % 6], shoes: 0x101012, scale: .95 + (i * 7 % 5) * .02 } });
    p.h.look = { x: GRAVE.x, y: 1.1, z: GRAVE.z }; p.h.lookLock = true;
  });
}
function cast(m, ids) { const a = m.game.dialogue.actors; for (const id of ids) a[id] = id === 'andrew' ? m.game.player : m.people[id]; }
function fistsOnly(m) { const a = m.game.player.arsenal; m.data.gun ??= a.current; a.current = 'fists'; m.game.noGuns = true; }

// two of Dolly's men at the back of the hearse
function boys(m) {
  const down = (p) => { Sound.play('thud', p.position); m.data.ko = (m.data.ko || 0) + 1; if (m.data.ko === 1) m.objective('Knock out Dolly\'s other man'); };
  m.person('goon1', 'goon1', 256.9, 611.3, -.5, { hp: 85, fight: true, onDown: down }).calm = true;
  m.person('goon2', 'goon2', 258.5, 612.2, -.8, { hp: 85, fight: true, onDown: down }).calm = true;
}

// ------------------------------------------------------------------ the crash site, at 700, 700
function wreck(m) {
  const g = m.game, UP = new THREE.Vector3(0, 1, 0), [X, Z] = SITE;
  m.clearCars(X, Z, 70); m.clearPeds(X, Z, 26);
  // the hearse on its side, nose toward us
  const h = m.car('hearse', X - 3.6, Z - 4.4, -.95, 0x08080a, { y: .98 });
  const q = new THREE.Quaternion().setFromAxisAngle(UP, -.95).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), E));
  h.body.setRotation(q, true); h.body.setBodyType(g.physics.R.RigidBodyType.Fixed, true); h.health = 300; h.wreck = true;
  const s = m.car('sedan', X - 12.5, Z + 6, -2.3, 0x0c0c0f); s.health = 300; s.wreck = true;
  // the coffin, split open
  const at = (n, x, y, z, rx, ry, rz) => { const o = m.prop(prop(n), X + x, y, Z + z); o.rotation.set(rx, ry, rz, 'YXZ'); return o; };
  at('casket_base', 1.5, .30, .7, .62, .55, 0); at('casket_lid', -.9, .24, 3.0, 2.75, -.5, .04); at('grit', 3.0, .0, 2.1, 0, -.75, 0); at('spray', -2.2, .02, 1.6, .2, 1.1, 0);
  for (const [x, y, z, rx, ry, rz] of [[3.95, .0, .85, 0, .75, 0], [2.5, .16, 1.7, -.3, .9, .25], [4.9, .0, 3.1, 0, 1.2, 0], [1.3, .42, .5, .5, .4, .1], [.5, .0, 2.4, 0, 2.6, 0]]) at('bag', x, y, z, rx, ry, rz);
  // loose litter scattered over the asphalt
  const n = 1800, geo = new THREE.IcosahedronGeometry(.011, 0), mat = new THREE.MeshLambertMaterial({ color: 0xa9acb0 }), im = new THREE.InstancedMesh(geo, mat, n), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), e = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3();
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, r = .9 + Math.pow(Math.random(), 1.7) * 3.6, k = .5 + Math.random(); e.set(a, r, a * 2); im.setMatrixAt(i, M.compose(V.set(X + 3 + Math.cos(a) * r * 1.15, .008, Z + 2 + Math.sin(a) * r), Q.setFromEuler(e), S.set(k, k * .7, k))); }
  im.computeBoundingSphere(); im.userData.dispose = () => { geo.dispose(); mat.dispose(); im.dispose(); };
  g.scene.add(im); m.objs.push(im);
}

// ------------------------------------------------------------------ steps
const funeral = {
  id: 'funeral',
  start(m) {
    const g = m.game;
    m.player(248.9, 649.35, E); fistsOnly(m); hearse(m); graveside(m); mourners(m);
    m.person('june', 'june', 248.9, 650.75, E, { mood: 'folded' }); m.person('dolly', 'dolly', 250.4, 642.2, 0);
    m.person('goon1', 'goon1', 248.6, 641.6, 0); m.person('goon2', 'goon2', 251.6, 641.2, 0);
    // across the street, if you look: someone in a coral shirt, watching
    const k = m.person('lucky', 'lucky', 310.9, 648.4, -E); k.h.look = { x: 250, y: 1.5, z: 650 }; k.h.lookLock = true;
    cast(m, ['andrew', 'june', 'dolly', 'goon1', 'goon2']);
    const pl = g.player, j = m.people.june, d = m.people.dolly, c = { x: GRAVE.x, y: 1.1, z: GRAVE.z };
    pl.h.mood = 'folded'; pl.h.look = c; j.h.look = c;
    g.cut.setBlack(1);
    const A = [248.9, 1.74, 649.35], J = [248.9, 1.69, 650.75];
    g.cut.play([
      { at: [273, 9.5, 628], to: [267, 6.2, 633.5], look: [244, 1.8, 650], fov: 42, dur: 6, ease: 'out', start: () => g.cut.fade(0, 1.8),
        cues: [[.1, () => Sound.play('bell')], [1.3, () => m.ms.showTitle(m.def)], [2.2, () => Music.play({ from: 0, vol: .3, muffle: 900, fade: 3 })], [2.9, () => Sound.play('bell')]] },
      { at: [256.6, 2.9, 650.4], to: [254.4, 2.5, 650.1], look: [248.9, 1.45, 650.05], fov: 32, dur: 3.8, start: () => d.walkTo(249.9, 647.35, 1.35, () => d.face(248.9, 649.4)), cues: [[.2, () => Sound.play('bell')]] },
      { at: [249.72, 1.82, 650.35], to: [249.72, 1.82, 650.15], look: [249.95, 1.6, 647.35], fov: 30, lines: [L('dolly', 'Take as long as you need. Whenever you\'re ready, we\'ll settle up out front.', '01')], start: () => { d.place(249.9, 647.35, -.45); } },
      { at: [250.85, 1.84, 648.2], look: A, fov: 25, lines: [L('andrew', 'Settle up for what?', '02')], pad: .1 },
      { at: [249.7, 1.8, 649.75], to: [249.7, 1.8, 649.6], look: [249.92, 1.7, 647.35], fov: 25, lines: [L('dolly', 'Your father\'s check came back, sweetheart.', '03')] },
      { at: [252.6, 2.12, 650.2], to: [252.35, 2.1, 650.1], look: [248.9, 1.6, 650.05], fov: 31, lines: [L('june', 'Sorry. Did you work with him?', '04', { gap: .5 }), L('andrew', 'He was my dad.', '05', { gap: .7 })], start: () => { pl.h.mood = null; j.yaw = E + .75; j.h.yaw = E + .35; pl.yaw = E - .7; } },
      { at: [250.75, 1.86, 649.3], look: J, fov: 27, lines: [L('june', '...No. Sorry, I think you\'ve got the wrong service. This is Gary Nolan.', '06')], start: () => { j.h.mood = null; } },
      { at: [246.3, 1.98, 650.05], to: [246.6, 1.94, 650.05], look: [272, 1.1, 647.9], fov: 29, lines: [L('andrew', 'Who told you his name was Gary?', '07'), L('june', 'He did. He\'s my father.', '08', { gap: .9 })], cues: [[4.2, () => { k.h.lookLock = false; k.h.look = null; k.walkTo(311.2, 688, 1.5); }]] },
      { at: [250.85, 1.88, 650.75], to: [250.75, 1.87, 650.7], look: A, fov: 26, lines: [L('andrew', '...How old are you?', '09')] },
      { at: [250.6, 1.84, 649.35], look: J, fov: 25, lines: [L('june', 'Twenty-four.', '10')] },
      { at: [252.7, 2.12, 650.1], to: [253.1, 2.12, 650.1], look: [248.9, 1.6, 650.05], fov: 30, lines: [L('andrew', 'Jesus!', '11', { gap: 1 })] },
      { at: [251.75, 2.05, 649.5], to: [251.65, 2.0, 649.3], look: [249.85, 1.52, 646.6], fov: 37, lines: [L('dolly', 'Boys. Put Mr. Pike back in the car. He can lie in the cooler till somebody pays.', '12')], pad: .5,
        start: () => { const a = m.people.goon1, b = m.people.goon2; a.place(248.4, 643.2, 0); b.place(251.6, 643.0, 0); a.walkTo(248.7, 645.9, 1.5); b.walkTo(251.0, 645.8, 1.5); }, cues: [[5.5, () => g.cut.fade(1, 1.1)]] },
    ], { onEnd: () => { g.cut.setBlack(1); m.data.go = true; } });
  },
  done: (m) => m.data.go,
  end(m) { for (const id of Object.keys(m.people)) m.drop(id); for (const o of m.objs) m.game.scene.remove(o); m.objs = []; const h = m.game.player.h; h.mood = null; h.look = null; Music.stop(2); },
};

const fight = {
  id: 'fight', checkpoint: true,
  start(m) {
    const g = m.game;
    if (!m.data.hearse || !g.traffic.cars.includes(m.data.hearse)) hearse(m);
    graveside(m, false); mourners(m);
    m.player(251.4, 613.4, 1.9); fistsOnly(m);
    m.person('june', 'june', 249.6, 615.4, 2.2); m.person('dolly', 'dolly', 245.4, 612.6, 1.6); m.data.ko = 0;
    boys(m);
    for (const id of ['june', 'dolly']) { const h = m.people[id].h; h.look = { get x() { return g.player.h.x; }, get y() { return 1.6; }, get z() { return g.player.h.z; } }; h.lookLock = true; }
    cast(m, ['andrew', 'june']);
    const go = () => { m.people.goon1.calm = m.people.goon2.calm = false; g.rig.yaw = g.camYaw = 1.95; g.rig.pitch = .16; m.objective('Knock out Dolly\'s men'); g.hud.tip('fists', 'Left click to punch. Keep moving so you only fight one at a time.'); };
    g.cut.setBlack(1); g.cut.fade(0, .6);
    if (m.retry) { m.after(.5, go); return; }
    // Dolly's men shut the back of the hearse and turn around
    g.cut.play([
      { at: [252.6, 1.55, 613.4], to: [253.3, 1.6, 613.0], look: [259.0, 1.2, 610.3], fov: 40, dur: 2.8, cues: [[.3, () => Sound.play('door', { x: 259, y: 1, z: 609 })]] },
      { at: [260.2, 2.0, 610.0], to: [259.9, 1.95, 610.2], look: [252.0, 1.2, 613.4], fov: 36, dur: 2.4 },
    ], { onEnd: go });
  },
  update(m) { const g = m.game, h = g.player.h; if (!g.cut.active && Math.hypot(h.x - 256, h.z - 611) > 75) m.data.away = true; },
  done: (m) => m.data.ko >= 2,
  fail: (m) => (m.data.away ? 'You left the funeral.' : null),
  end(m) { m.objective(null); },
};

const getIn = {
  id: 'getin',
  start(m) {
    const car = m.data.hearse, j = m.people.june; car.locked = false;
    j.h.lookLock = false;
    j.walkTo(255.5, 611.6, 3.6, () => j.walkTo(262.4, 610.6, 2.6, () => j.face(262.4, 608)));
    if (m.people.dolly) m.people.dolly.h.look = null;
    m.say([L('june', 'They can\'t just take him. Can they just take him?', '13', { gap: .35 }), L('andrew', 'Can you drive?', '14'), L('june', 'I drive an ambulance.', '15'), L('andrew', 'Great. I\'m driving. Get in.', '16')]);
    m.after(1.2, () => { if (m.game.player.vehicle !== car) { m.objective('Get in the hearse', car); m.data.mark = m.mark({ follow: car, lift: 2.5 }); } });
  },
  done: (m) => m.game.player.vehicle === m.data.hearse,
  fail: (m) => (m.data.hearse.dead || m.data.hearse.fireT > 0 ? 'The hearse was wrecked.' : Math.hypot(m.game.focusPosition().x - 262, m.game.focusPosition().z - 608) > 130 ? 'You left the hearse behind.' : null),
  end(m) { m.unmark(m.data.mark); m.data.mark = null; m.drop('june'); },
};

const chase = {
  id: 'chase', checkpoint: true,
  start(m) {
    const g = m.game, D = m.data;
    if (m.retry) { const c = hearse(m); c.locked = false; m.player(258, 611.5, 0); g.putInCar(c); g.rig.yaw = g.camYaw = E; fistsOnly(m); }
    const car = D.hearse;
    g.dialogue.clear();
    Object.assign(D, { coffin: 100, gang: 0, slide: { x: 0, v: 0, y: 0, w: 0 }, chasers: [], outT: 0, talked: false, crashed: false, was: true });
    g.hud.bar({ label: 'Coffin', value: 100, bed: true }); g.hud.tip('coffin', 'Every crash knocks the coffin around. Don\'t let the bar run out.');
    m.objective('Drive to June\'s place', { x: HOME[0], z: HOME[1] }); D.home = m.mark({ x: 843, z: 705, r: 4 });
    Music.play({ from: DROP - .25, vol: .5, loop: [DROP, LOOP_END], fade: .3 });
    m.say([L('june', 'So what was his name?', '17', { gap: .5 }), L('andrew', 'Ray. Everyone called him Lucky.', '18', { gap: .5 }), L('june', 'He told me he was a pilot.', '19', { gap: .4 }), L('andrew', 'He didn\'t like to fly.', '20', { gap: .6 }),
      L('june', 'He missed my graduation because of fog.', '21', { gap: .5 }), L('andrew', 'He missed mine because of fog too.', '22', { gap: .8 }), L('june', '...There\'s a lot of him sliding around back there.', '23', { gap: .4 }), L('andrew', 'I know. I can hear it.', '24')],
    { when: () => g.player.vehicle === car, onDone: () => { D.talked = true; } });
    // every ram shoves the hearse sideways and rattles the coffin
    const ram = (c) => {
      if (D.crashed || g.player.vehicle !== car) return;
      const f = car.forward(new THREE.Vector3()), b = car.body, k = b.mass() * 1.5 * c.side;
      b.applyImpulse({ x: -f.z * k, y: 0, z: f.x * k }, true); b.applyTorqueImpulse({ x: 0, y: b.mass() * .75 * c.side, z: 0 }, true);
      Sound.play('crash', car.position); g.fx.shake = Math.max(g.fx.shake, .4); D.jolt(5);
    };
    D.jolt = (loss) => { if (D.crashed || loss < .4) return; D.coffin = Math.max(0, D.coffin - loss); g.hud.bar({ value: D.coffin, hit: true }); Sound.play('thud'); D.slide.v += (Math.random() < .5 ? -1 : 1) * (120 + loss * 14); };
    const add = (...a) => { const c = new Chaser(g, ...a); c.onRam = ram; D.chasers.push(c); m.own(c.car); };
    D.add = add;
    m.after(.8, () => { add(168, 601.75, 0, { speed: 19, side: 1 }); add(150, 605.2, 0, { speed: 19, side: -1 }); });
    g.missionCrash = (c) => { if (c.chaser && c.position.distanceTo(car.position) < 7.5) c.chaser.hit(); };
    car.onBump = (dv) => { if (dv > 3.5) D.jolt(Math.min(34, (dv - 3.5) * 2.4)); };
  },
  update(m, dt) {
    const g = m.game, D = m.data, car = D.hearse, p = car.position;
    for (const c of D.chasers) c.update(dt, car);
    // two more come out of the side streets
    if (!D.gang && p.x > 500 && p.x < 690) {
      D.gang = 1; const z = Math.round(p.z / 100) * 100, x = Math.min(600, Math.ceil((p.x + 25) / 100) * 100);
      for (const s of [-1, 1]) { const zz = z - s * 70; if (zz > 10 && zz < 1190) D.add(x - s * 1.75, zz, s > 0 ? -E : E, { speed: 15, side: s }); }
    }
    // the coffin slides with every turn and bump
    const S = D.slide, lat = car.body.angvel().y * car.speed, lon = (car.speed - (D.lastSp ?? car.speed)) / Math.max(dt, .001); D.lastSp = car.speed;
    S.v += (lat * 26 - S.x * 9 - S.v * 2.2) * dt; S.x += S.v * dt; S.w += (-Math.max(-15, Math.min(15, lon)) * 9 - S.y * 14 - S.w * 3) * dt; S.y += S.w * dt;
    if (Math.abs(S.x) > 11) { if (Math.abs(S.v) > 30) Sound.play('slide'); S.x = Math.sign(S.x) * 11; S.v *= -.35; }
    S.y = Math.max(-15, Math.min(15, S.y)); g.hud.barSlide(S.y, -S.x);
    // got out?
    const inside = g.player.vehicle === car; D.outT = inside ? 0 : D.outT + dt;
    if (inside !== D.was) {
      D.was = inside;
      if (inside) { m.unmark(D.back); D.back = null; m.objective('Drive to June\'s place', { x: HOME[0], z: HOME[1] }); }
      else if (!g.player.dead) { m.objective('Get back in the hearse', car); D.back = m.mark({ follow: car, lift: 2.5 }); }
    }
    // the crash waits for the conversation, but not forever
    if (inside && ((p.x > 690 && D.talked) || Math.hypot(p.x - HOME[0], p.z - 705) < 48)) D.crashed = true;
  },
  done: (m) => m.data.crashed,
  fail(m) {
    const c = m.data.hearse;
    if (m.data.coffin <= 0) return 'You lost the coffin.';
    if (c.dead || c.fireT > 0) return 'The hearse was wrecked.';
    if (m.data.outT > 25) return 'You left the hearse behind.';
    return null;
  },
  end(m) { m.game.missionCrash = null; m.game.hud.bar(null); m.objective(null); m.unmark(m.data.home); },
};

const crash = {
  id: 'crash',
  start(m) {
    const g = m.game, D = m.data;
    Music.stop(.15); g.dialogue.clear(); g.cut.setBlack(1); g.locked = true; Sound.play('screech'); m.after(.55, () => Sound.play('bang'));
    m.cost += Math.max(0, D.hearse.health) * 60 + 25000; // the hearse is a total loss
    m.after(2.5, () => {
      g.leaveCar(); for (const c of m.cars) if (g.traffic.cars.includes(c)) g.traffic.remove(c); m.cars = []; D.chasers = [];
      for (const id of Object.keys(m.people)) m.drop(id);
      const [X, Z] = SITE, at = (x, y, z) => [X + x, y, Z + z];
      wreck(m); m.player(X + 3.3, Z - .5, .75); fistsOnly(m); g.locked = true;
      const j = m.person('june', 'june', X + .5, Z - 1.1, .85), pl = g.player; cast(m, ['andrew', 'june']);
      pl.h.look = { x: X + 3, y: .3, z: Z + 1.8 }; j.h.look = { x: X + 3.4, y: .7, z: Z + 2.6 };
      g.cut.play([
        { at: at(14.5, 10, 16), to: at(9.5, 4.2, 10.8), look: at(-2, .3, -2), lookTo: at(.4, .7, -.8), fov: 40, dur: 5.2, ease: 'out', start: () => g.cut.fade(0, 1.6) },
        { at: at(6.3, .5, 5), to: at(5.9, .44, 4.6), look: at(2.2, .6, .6), fov: 36, dur: 3.2 },
        { at: at(3.9, 1.62, 2.2), to: at(3.7, 1.62, 1.95), look: at(.5, 1.5, -1.1), fov: 27, lines: [L('june', 'Is that... is that him? Is that what they do?', '25')], pad: .4 },
        { at: at(7.0, 1.4, 3.3), to: at(6.3, 1.05, 2.7), look: at(3.5, .62, 0), lookTo: at(3.7, .5, .35), fov: 34, lines: [L('andrew', 'That\'s cat litter.', '26', { gap: .9 })], pad: .9, start: () => { pl.h.anim = 'Crouch_Idle_Loop'; pl.h.look = { x: X + 3.95, y: 0, z: Z + .85 }; } },
        { at: at(6.3, 1.5, 2.2), to: at(6.0, 1.5, 1.9), look: at(1.9, 1.15, -.9), fov: 34, lines: [L('june', 'Where\'s my dad?', '27', { gap: 1 })], start: () => { j.yaw = 1.35; } },
        { at: at(5.4, 1.62, 1.7), to: at(7.4, 2.9, 4.4), look: at(3.3, 1.55, -.5), lookTo: at(1.2, 1.0, -1), fov: 27, fovTo: 40, glide: 10, lines: [L('andrew', 'That son of a bitch.', '28', { gap: 1.2 })], start: () => { pl.h.anim = null; pl.h.look = { x: X + 12, y: 2.2, z: Z + 4 }; pl.yaw = 1.0; } },
      ], { keep: true, onEnd: () => { D.over = true; g.cut.fade(0, .3); } });
    });
  },
  done: (m) => m.data.over,
};

export default {
  n: 1, name: 'Open Casket', auto: true, police: false,
  at: [250, 612], quitAt: [250, 606, Math.PI], after: [838, 711.6, -E],
  quote: 'Hearse is totaled. The coffin, I don\'t know. I\'ve never had to price a coffin.',
  quoteId: 'm01/29',
  steps: [funeral, fight, getIn, chase, crash],
  left(g) { g.hud.toast('That was Mission 1. The city is yours until the next one.', 6000); },
  cleanup(m) { const g = m.game, pl = g.player; g.missionCrash = null; g.noGuns = false; pl.h.anim = null; pl.h.mood = null; pl.h.look = null; pl.h.talk = false; if (m.data.gun) pl.arsenal.current = m.data.gun; Music.stop(.8); },
};
