# Sunset City: Tech Plan

Goal: a grounded, good-looking open-world crime game that runs in a browser on modest PCs (school/library machines, integrated GPUs).

## Stack
| Part | Choice | Why |
|---|---|---|
| Rendering | three.js `WebGLRenderer` | WebGPURenderer is not yet faster for many-mesh scenes and WebGL 2 runs everywhere. Revisit later. |
| Physics | Rapier (`@dimforge/rapier3d-compat`) | Fast WASM physics with a built-in ray-cast vehicle controller and a kinematic character controller. |
| Build | Vite | Minified, tree-shaken bundle. GitHub Actions builds and deploys to Pages on every push to `main`. |
| Models | Blender (via the Blender connector) → glTF `.glb` | Original models, exported compact. |
| Textures / sky | Poly Haven (CC0) | Photographed PBR materials and HDRI skies, free for any use, no attribution required. |

## Looking good on weak hardware
**Lighting**
- An HDRI sky lights the scene: image-based lighting through PMREM gives realistic ambient light and reflections at almost no per-frame cost. This is the biggest realism win per millisecond.
- One shadow-casting sun. Its shadow camera follows the player and only covers the area around them. No other shadow-casting lights.
- ACES tone mapping and sRGB output. Distance fog matched to the horizon hides the draw-distance edge.
- Night (later): emissive window and streetlight textures and headlight cones instead of many real-time lights.

**Draw calls (the main bottleneck in WebGL)**
- The city is generated in chunks. Each chunk's static geometry is merged per material, so the whole city is about 100 draw calls and off-screen chunks are culled.
- Repeated props (palms, streetlights, lane markings) use `InstancedMesh`.
- Traffic and pedestrians spawn only in a ring around the player and despawn far away.

**Memory and download**
- 1K textures by default. Building facades are generated at load time (real stucco or concrete photo plus painted windows), so there are no huge facade image downloads.
- Models stay small, a few hundred to a few thousand triangles. Later: Meshopt compression and KTX2 texture compression (smaller, and it stays compressed on the GPU).

**Quality presets (Low / Medium / High)**
- Resolution scale, shadow on/off and size, antialiasing, draw distance, and traffic and pedestrian density.
- Low has no real-time shadows and a 0.75 render scale, aimed at integrated graphics.

## Assets policy
- Prefer CC0 (Poly Haven, ambientCG, Quaternius, Kenney). CC-BY is allowed only with credits in `CREDITS.md`.
- Never use ripped or unclear-license assets, or anything from the GTA series.
- Original names for the city, brands and characters.

## Phases
1. **City + movement**: procedural city (downtown, midtown, residential, beach), walking, entering and driving cars, traffic, pedestrians, minimap, quality settings.
2. **Chaos**: weapons, melee, health and armor, wanted levels (1–5 stars), police AI, chases, roadblocks, helicopter.
3. **Story**: an original, grounded short campaign (6–10 missions) plus side jobs.
4. **Online free roam**: room codes, host-authoritative, 2–6 players.
5. **Polish**: day/night, radio, proper character models and animations, more car models, save and load, sound design.
