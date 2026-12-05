import R from '@dimforge/rapier3d-compat';

export async function createPhysics() {
  await R.init();
  const world = new R.World({ x: 0, y: -15, z: 0 }); // a bit stronger than real gravity: cars feel less floaty
  world.timestep = 1 / 60;
  return { R, world };
}

// Collision groups: (membership << 16) | filter. Static colliders keep the default (everything).
// People are kinematic capsules that only collide with the static world, so cars never "hit an
// invisible wall"; car-vs-person hits are handled in code (knock-downs, ragdolls).
export const G_STATIC = 0x1, G_CAR = 0x2, G_PERSON = 0x4;
export const groups = (member, filter) => (member << 16) | filter;
export const CAR_GROUPS = groups(G_CAR, 0xffff);
export const PERSON_GROUPS = groups(G_PERSON, G_STATIC);
export const WHEEL_FILTER = groups(0xffff, G_STATIC | G_CAR);   // wheels ride on ground and other cars
export const SHOT_FILTER = groups(0xffff, G_STATIC | G_CAR);    // people are hit-tested separately
