import { defineConfig } from 'vite';
import { existsSync, readdirSync, readFileSync } from 'fs';

// Recorded lines: every public/assets/voice/<mission>/<id>.mp3 is picked up automatically (see src/dialogue.js).
// voices.json, written by tools/voice/takes.mjs, adds each one's length and volume.
const root = 'public/assets/voice', info = existsSync(root + '/voices.json') ? JSON.parse(readFileSync(root + '/voices.json', 'utf8')) : {}, voices = {};
if (existsSync(root)) for (const f of readdirSync(root, { recursive: true })) { const id = String(f).replaceAll('\\', '/').replace(/\.mp3$/, ''); if (String(f).endsWith('.mp3')) voices[id] = info[id] || [0, 2]; }

export default defineConfig({
  base: './',
  define: { __VOICES__: JSON.stringify(voices) },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000, assetsInlineLimit: 0 }
});
