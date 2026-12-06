import { store } from './util.js';

// liveShadows: people and cars cast real shadows every frame. Otherwise the city's shadows are
// cached and re-drawn only as you move, and people/cars get soft contact shadows (much faster).
export const PRESETS = {
  low:    { name: 'Low',    maxDpr: 1,   minScale: 0.5,  shadows: true, shadowSize: 1024, liveShadows: false, aa: false, post: false, ao: false, far: 420, props: 55,  traffic: 8,  peds: 10 },
  medium: { name: 'Medium', maxDpr: 1,   minScale: 0.6,  shadows: true, shadowSize: 2048, liveShadows: false, aa: true,  post: false, ao: false, far: 750, props: 90,  traffic: 14, peds: 20 },
  high:   { name: 'High',   maxDpr: 1.5, minScale: 0.75, shadows: true, shadowSize: 3072, liveShadows: true,  aa: true,  post: true,  ao: false, far: 1100, props: 150, traffic: 22, peds: 34 },
};

// first visit: pick a preset from the graphics chip
function guess() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' });
    const n = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
    if (/SwiftShader|Basic Render|llvmpipe/i.test(n)) return 'low';
    if (/NVIDIA|GeForce|RTX|GTX|Radeon (RX|Pro)|Apple M/i.test(n)) return 'high';
  } catch {}
  return 'medium';
}
export function loadQuality() {
  const id = store.get('quality', guess());
  return { id: PRESETS[id] ? id : 'medium', ...PRESETS[PRESETS[id] ? id : 'medium'] };
}
export function saveQuality(id) { store.set('quality', id); }
