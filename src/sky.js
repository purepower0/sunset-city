import * as THREE from 'three';

// Procedural California sky, baked once into a texture (so it costs nothing per frame).
// The same colours drive the fog and the ambient/reflection light, so everything matches.
export const HORIZON = new THREE.Color(0.66, 0.79, 0.93);
export const SUN_DIR = new THREE.Vector3(0.48, 0.86, 0.36).normalize();

const FRAG = `
varying vec2 vUv; uniform vec3 uSun, uHor; uniform float uEnv;
float h21(vec2 p){ p=fract(p*vec2(123.34,345.45)); p+=dot(p,p+34.345); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
void main(){
  float ph=(vUv.x-.5)*6.2831853, th=(vUv.y-.5)*3.1415927;
  vec3 d=vec3(cos(th)*cos(ph), sin(th), cos(th)*sin(ph));
  float y=max(d.y,0.);
  vec3 c=mix(uHor, vec3(.27,.50,.86), pow(smoothstep(0.,.42,y),.75));
  c=mix(c, vec3(.11,.28,.64), smoothstep(.25,1.,y));
  float s=max(dot(d,uSun),0.);
  c+=vec3(1.,.82,.55)*(.16*pow(s,6.)+.25*pow(s,40.));
  // wispy fair-weather clouds
  vec2 p=d.xz/(d.y+.16)*1.15;
  float q=fbm(p+vec2(3.1,7.7)+.6*vec2(fbm(p*1.7),fbm(p*1.7+9.)));
  float cl=smoothstep(.54,.80,q)*smoothstep(.015,.20,d.y);
  float lit=smoothstep(.85,.50,q+.12*fbm(p*3.+uSun.xz));
  c=mix(c, mix(vec3(.74,.79,.87),vec3(1.02,1.01,.98),lit), cl*.88);
  if(uEnv<.5) c+=vec3(1.4,1.3,1.1)*smoothstep(.9990,.9996,s);
  if(d.y<0.) c=mix(uHor*(uEnv>.5?.5:1.), uEnv>.5?vec3(.27,.25,.22):uHor, smoothstep(0.,-.12,d.y));
  if(uEnv>.5) c=mix(c, vec3(dot(c,vec3(.3,.5,.2))), .45); // softer, less blue ambient
  gl_FragColor=vec4(c,1.);
}`;

function bake(renderer, w, h, env) {
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, generateMipmaps: false });
  const m = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: FRAG,
    uniforms: { uSun: { value: SUN_DIR }, uHor: { value: HORIZON }, uEnv: { value: env ? 1 : 0 } }, depthTest: false, toneMapped: false,
  });
  const s = new THREE.Scene(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
  quad.frustumCulled = false; s.add(quad);
  renderer.setRenderTarget(rt); renderer.render(s, new THREE.Camera()); renderer.setRenderTarget(null);
  rt.texture.mapping = THREE.EquirectangularReflectionMapping; rt.texture.wrapS = THREE.RepeatWrapping;
  return rt.texture;
}

export function makeSky(renderer, low) {
  const sky = bake(renderer, low ? 1536 : 3072, low ? 768 : 1536, false);
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromEquirectangular(bake(renderer, 512, 256, true)).texture;
  pm.dispose();
  return { sky, env };
}
