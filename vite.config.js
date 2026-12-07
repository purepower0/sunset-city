import { defineConfig } from 'vite';
import { existsSync, readdirSync } from 'fs';

// Recorded lines: every public/assets/voice/<mission>/<id>.mp3 is picked up automatically (see src/dialogue.js).
const root = 'public/assets/voice';
const voices = existsSync(root) ? readdirSync(root, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4)) : [];

export default defineConfig({
  base: './',
  define: { __VOICES__: JSON.stringify(voices) },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000, assetsInlineLimit: 0 }
});
