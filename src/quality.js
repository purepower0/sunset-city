import { store } from './util.js';

export const PRESETS = {
  low:    { name: 'Low',    scale: 0.75, maxDpr: 1,   shadows: false, shadowSize: 0,    aa: false, post: false, ao: false, far: 380, traffic: 10, peds: 12, aniso: 2 },
  medium: { name: 'Medium', scale: 1.0,  maxDpr: 1,   shadows: true,  shadowSize: 2048, aa: true,  post: true, ao: false, far: 650, traffic: 18, peds: 24, aniso: 4 },
  high:   { name: 'High',   scale: 1.0,  maxDpr: 1.5, shadows: true,  shadowSize: 4096, aa: true,  post: true, ao: true, far: 900, traffic: 24, peds: 36, aniso: 8 },
};

export function loadQuality() {
  const id = store.get('quality', 'medium');
  return { id: PRESETS[id] ? id : 'medium', ...PRESETS[PRESETS[id] ? id : 'medium'] };
}
export function saveQuality(id) { store.set('quality', id); }
