import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { makeSky } from './sky.js';

const BASE = import.meta.env.BASE_URL + 'assets/';
export const assets = { models: {}, props: {}, skin: {}, env: null, sky: null };

// CC0 Poly Haven street props (reduced for games in Blender)
const PROPS = ['fire_hydrant', 'metal_trash_can', 'painted_wooden_bench', 'exterior_aircon_unit', 'utility_box_01', 'utility_box_02', 'planter_box_01', 'modular_street_seating', 'trashbag', 'cardboard_box_01', 'wooden_picnic_table', 'outdoor_table_chair_set_01', 'potted_plant_01'];

export async function loadAll(renderer, quality, onProgress) {
  const gltf = new GLTFLoader(), tl = new THREE.TextureLoader(), jobs = [];
  let done = 0;
  const track = (p) => { jobs.push(p); p.then(() => onProgress && onProgress(++done / jobs.length)); };
  for (const id of ['sedan', 'hatch', 'suv', 'pickup', 'coupe', 'hearse', 'cemetery']) track(gltf.loadAsync(`${BASE}models/${id}.glb`).then((g) => { assets.models[id] = g.scene; }));
  for (const s of ['m', 'f']) {
    track(gltf.loadAsync(`${BASE}models/people_${s}.glb`).then((g) => { assets.models['people_' + s] = g; }));
    track(tl.loadAsync(`${BASE}models/skin_${s}.jpg`).then((t) => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; assets.skin[s] = t; }));
  }
  for (const id of PROPS) track(gltf.loadAsync(`${BASE}models/props/${id}.glb`).then((g) => { assets.props[id] = g.scene; }, () => {}));
  await Promise.all(jobs);
  Object.assign(assets, makeSky(renderer, quality.id === 'low'));
  return assets;
}
