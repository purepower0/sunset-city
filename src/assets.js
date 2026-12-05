import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const BASE = import.meta.env.BASE_URL + 'assets/';
const texLoader = new THREE.TextureLoader();
const gltf = new GLTFLoader();

export const assets = { tex: {}, img: {}, models: {}, env: null, sky: null };

function loadTex(url, srgb) {
  return new Promise((res, rej) => texLoader.load(url, (t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    res(t);
  }, undefined, rej));
}
function loadImg(url) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
}

// Poly Haven CC0 texture sets: diff (color), nor (normal, GL), arm (AO / roughness / metal)
const PROPS = ['fire_hydrant', 'metal_trash_can', 'painted_wooden_bench', 'exterior_aircon_unit', 'utility_box_01', 'utility_box_02', 'concrete_road_barrier', 'planter_box_01', 'modular_street_seating', 'trashbag', 'cardboard_box_01', 'wooden_picnic_table', 'outdoor_table_chair_set_01', 'potted_plant_01'];
const PBR = ['asphalt_02', 'concrete_pavement', 'white_stucco', 'concrete_tile_facade', 'leafy_grass', 'clay_roof_tiles', 'rectangular_facade_tiles', 'coast_sand_01', 'palm_tree_bark'];

export async function loadAll(renderer, quality, onProgress) {
  const jobs = [];
  let done = 0;
  const track = (p) => { jobs.push(p); p.then(() => onProgress && onProgress(++done / jobs.length)); return p; };
  for (const id of PBR) {
    assets.tex[id] = {};
    track(loadTex(`${BASE}tex/${id}/diff.jpg`, true).then((t) => (assets.tex[id].diff = t)));
    track(loadTex(`${BASE}tex/${id}/nor.jpg`, false).then((t) => (assets.tex[id].nor = t)));
    track(loadTex(`${BASE}tex/${id}/arm.jpg`, false).then((t) => (assets.tex[id].arm = t)));
    track(loadImg(`${BASE}tex/${id}/diff.jpg`).then((i) => (assets.img[id] = i)));
  }
  for (const id of ['sedan', 'hatch', 'suv', 'pickup', 'coupe']) track(new Promise((res, rej) => gltf.load(`${BASE}models/${id}.glb`, (g) => { assets.models[id] = g.scene; res(); }, undefined, rej)));
  track(new Promise((res, rej) => gltf.load(`${BASE}models/person.glb`, (g) => { assets.models.person = g; res(); }, undefined, rej)));
  // CC0 Poly Haven street props (decimated for games in Blender)
  assets.props = {};
  for (const id of PROPS) track(new Promise((res) => gltf.load(`${BASE}models/props/${id}.glb`, (g) => { assets.props[id] = g.scene; res(); }, undefined, () => res())));
  // late-afternoon sky: HDR drives lighting + reflections, a 4K photo is the visible sky
  track(new Promise((res, rej) => new HDRLoader().setDataType(THREE.FloatType).load(`${BASE}hdri/sky_late.hdr`, (t) => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    assets.sunDir = findSun(t);
    const pm = new THREE.PMREMGenerator(renderer);
    assets.env = pm.fromEquirectangular(t).texture;
    pm.dispose();
    res();
  }, undefined, rej)));
  track(loadTex(`${BASE}hdri/sky_late_bg.jpg`, true).then((t) => { t.mapping = THREE.EquirectangularReflectionMapping; t.wrapS = THREE.ClampToEdgeWrapping; assets.sky = t; }));
  await Promise.all(jobs);
  for (const id of PBR) for (const k of ['diff', 'nor', 'arm']) assets.tex[id][k].anisotropy = Math.min(quality.aniso, renderer.capabilities.getMaxAnisotropy());
  return assets;
}

// direction of the brightest spot in an equirect HDR = the sun
function findSun(t) {
  const { data, width: W, height: H } = t.image;
  let best = -1, bx = 0, by = 0;
  for (let y = 0; y < H / 2; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, l = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
    if (l > best) { best = l; bx = x; by = y; }
  }
  // three.js equirect convention: u = atan(z, x) / 2pi + 0.5, v = asin(y) / pi + 0.5 (image row 0 = top when flipY)
  const u = (bx + 0.5) / W, v = 1 - (by + 0.5) / H;
  const phi = (u - 0.5) * 2 * Math.PI, theta = (v - 0.5) * Math.PI;
  return new THREE.Vector3(Math.cos(theta) * Math.cos(phi), Math.sin(theta), Math.cos(theta) * Math.sin(phi)).normalize();
}

// a PBR material from a texture set, tiled every `size` metres (geometry UVs are in metres)
export function pbr(id, opts = {}) {
  const t = assets.tex[id];
  const s = 1 / (opts.size || 4);
  const set = (tex) => { const c = tex.clone(); c.repeat.set(s, s); c.needsUpdate = true; return c; };
  const m = new THREE.MeshStandardMaterial({
    map: set(t.diff), normalMap: set(t.nor), roughnessMap: set(t.arm), aoMap: null,
    color: opts.color || 0xffffff, roughness: opts.roughness ?? 1, metalness: 0,
  });
  if (opts.normalScale) m.normalScale.set(opts.normalScale, opts.normalScale);
  return m;
}
