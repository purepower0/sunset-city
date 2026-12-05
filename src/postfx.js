import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Film-style grade: gentle contrast S-curve, warm highlights / cool shadows, saturation, vignette.
// Runs in linear HDR before tone mapping (OutputPass does ACES + sRGB).
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1.08 }, uWarm: { value: 0.04 }, uVig: { value: 0.28 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uSat, uWarm, uVig; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, uSat);
      // split toning: warm highlights, slightly cool shadows
      float hi = smoothstep(0.15, 1.2, l);
      c.rgb *= mix(vec3(1.0 - uWarm * 0.6, 1.0, 1.0 + uWarm), vec3(1.0 + uWarm, 1.0 + uWarm * 0.3, 1.0 - uWarm), hi);
      vec2 d = vUv - 0.5; c.rgb *= 1.0 - uVig * dot(d, d) * 2.2;
      gl_FragColor = c;
    }`,
};

export class PostFX {
  constructor(renderer, scene, camera, quality) {
    this.renderer = renderer; this.enabled = quality.post;
    if (!this.enabled) return;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: quality.aa ? 4 : 0 });
    const c = this.composer = new EffectComposer(renderer, rt);
    c.addPass(new RenderPass(scene, camera));
    if (quality.ao) {
      const ao = new GTAOPass(scene, camera, size.x, size.y);
      ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.5, scale: 1.0, samples: 12 });
      ao.blendIntensity = 0.85;
      c.addPass(ao);
      this.ao = ao;
    }
    const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.22, 0.45, 0.92);
    c.addPass(bloom);
    c.addPass(new ShaderPass(GradeShader));
    c.addPass(new OutputPass());
    addEventListener('resize', () => this.resize());
  }
  resize() {
    if (!this.enabled) return;
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.composer.setSize(s.x / this.renderer.getPixelRatio(), s.y / this.renderer.getPixelRatio());
  }
  render(scene, camera) {
    if (this.enabled) this.composer.render(); else this.renderer.render(scene, camera);
  }
}
