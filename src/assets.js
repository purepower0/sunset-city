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
  track(new Promise((res, rej) => gltf.load(`${BASE}models/sedan.glb`, (g) => { assets.models.sedan = g.scene; res(); }, undefined, rej)));
  track(new Promise((res, rej) => new HDRLoader().load(`${BASE}hdri/sky_day.hdr`, (t) => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    assets.sky = t;
    const pm = new THREE.PMREMGenerator(renderer);
    assets.env = pm.fromEquirectangular(t).texture;
    pm.dispose();
    res();
  }, undefined, rej)));
  await Promise.all(jobs);
  for (const id of PBR) for (const k of ['diff', 'nor', 'arm']) assets.tex[id][k].anisotropy = Math.min(quality.aniso, renderer.capabilities.getMaxAnisotropy());
  return assets;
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
