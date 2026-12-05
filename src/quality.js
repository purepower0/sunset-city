import { store } from './util.js';

export const PRESETS = {
  low:    { name: 'Low',    scale: 0.75, maxDpr: 1,   shadows: false, shadowSize: 0,    aa: false, far: 380, traffic: 10, peds: 18, aniso: 2 },
  medium: { name: 'Medium', scale: 1.0,  maxDpr: 1,   shadows: true,  shadowSize: 1024, aa: true,  far: 600, traffic: 18, peds: 30, aniso: 4 },
  high:   { name: 'High',   scale: 1.0,  maxDpr: 1.5, shadows: true,  shadowSize: 2048, aa: true,  far: 900, traffic: 26, peds: 45, aniso: 8 },
};

export function loadQuality() {
  const id = store.get('quality', 'medium');
  return { id: PRESETS[id] ? id : 'medium', ...PRESETS[PRESETS[id] ? id : 'medium'] };
}
export function saveQuality(id) { store.set('quality', id); }
