import R from '@dimforge/rapier3d-compat';

export async function createPhysics() {
  await R.init();
  const world = new R.World({ x: 0, y: -15, z: 0 }); // a bit stronger than real gravity: cars feel less floaty
  world.timestep = 1 / 60;
  return { R, world };
}

// collision groups (membership << 16 | filter)
export const G_STATIC = 0x0001, G_CAR = 0x0002, G_PLAYER = 0x0004;
export const groups = (member, filter) => (member << 16) | filter;
