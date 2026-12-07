import { PERSON_GROUPS } from './physics.js';

// Walking for the player and cops. The collision capsule floats 0.25 m above the floor, so it only ever
// touches walls (never scrapes the ground), and a ray finds the floor. Curbs and steps up to 0.35 m just glide.
export const EYE = 0.95; // body centre above the floor
const STEP = 0.35;

export function makeWalker({ R, world }, x, z) {
  const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, 1.2, z));
  const collider = world.createCollider(R.ColliderDesc.capsule(0.4, 0.3).setCollisionGroups(PERSON_GROUPS), body);
  return { body, collider };
}
export function makeController({ world }) { const cc = world.createCharacterController(0.02); cc.setSlideEnabled(true); return cc; }

// s = { vy, grounded }. Moves by (vx, vz) m/s; returns the new body position.
export function walk({ R, world }, cc, body, collider, s, vx, vz, dt, gravity, minFloor) {
  const t = body.translation();
  let dx = vx * dt, dz = vz * dt;
  if (dx || dz) { cc.computeColliderMovement(collider, { x: dx, y: 0, z: dz }, undefined, PERSON_GROUPS); const m = cc.computedMovement(); dx = m.x; dz = m.z; }
  const x = t.x + dx, z = t.z + dz;
  s.vy += gravity * dt;
  let y = t.y + s.vy * dt;
  const hit = world.castRay(new R.Ray({ x, y: t.y + 0.1, z }, { x: 0, y: -1, z: 0 }), 3, true, undefined, PERSON_GROUPS);
  const floor = Math.max(minFloor, hit ? t.y + 0.1 - hit.timeOfImpact : -1e9) + EYE;
  if (s.vy <= 0 && y <= floor + (s.grounded ? STEP : 0.02)) {
    const d = floor - t.y; // ease up and down steps
    y = Math.abs(d) < 0.02 ? floor : t.y + d * Math.min(1, dt * (d > 0 ? 22 : 18));
    if (y < floor - 0.22) y = floor - 0.22;
    s.vy = 0; s.grounded = true;
  } else s.grounded = false;
  // move now, not at the next physics tick: otherwise people who think once per frame crawl on fast screens
  body.setTranslation({ x, y, z }, true); body.setNextKinematicTranslation({ x, y, z });
  return { x, y, z, dx, dz };
}
