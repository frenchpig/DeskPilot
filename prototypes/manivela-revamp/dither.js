/* Tramado Bayer en three.js: una pasada que convierte cualquier escena 3D a dos tintas, el fondo de papel tramado y el barrido tramado de transición. */
import * as THREE from 'three';
import { motion as M, calm } from './motion.config.js';

const BAYER8 = `
float bayer8(vec2 p){ ivec2 q = ivec2(mod(p, 8.)); int x = q.x, y = q.y, xy = x ^ y;
  int v = ((xy & 1) << 5) | ((x & 1) << 4) | ((xy & 2) << 2) | ((x & 2) << 1) | ((xy & 4) >> 1) | ((x & 4) >> 2);
  return (float(v) + .5) / 64.; }
`;

/** Lee las dos tintas vigentes (cambian de sitio con la pantalla invertida del error) como `THREE.Color`. */
export function readInks() {
  const s = getComputedStyle(document.body);
  const c = (v, d) => new THREE.Color(v.trim() || d).convertLinearToSRGB();
  return { ink: c(s.getPropertyValue('--ink'), '#15140e'), paper: c(s.getPropertyValue('--paper'), '#f0e4ab') };
}

const FULLSCREEN_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

/**
 * Renderiza `scene` a baja resolución y la reduce a dos tintas con tramado Bayer.
 * @param {HTMLCanvasElement} canvas Lienzo de salida (se escala con `image-rendering: pixelated`).
 * @param {{w:number,h:number,scene:THREE.Scene,camera:THREE.Camera,bias?:number}} o Tamaño lógico y escena.
 * @returns {{render:()=>void, dispose:()=>void}} Control de dibujo.
 */
export function createDither(canvas, { w, h, scene, camera, bias = 0 }) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setSize(w, h, false);
  const rt = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const mat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT, depthTest: false,
    uniforms: { uTex: { value: rt.texture }, uInk: { value: new THREE.Color() }, uPaper: { value: new THREE.Color() }, uRes: { value: new THREE.Vector2(w, h) }, uBias: { value: bias } },
    fragmentShader: `precision highp float; uniform sampler2D uTex; uniform vec3 uInk, uPaper; uniform vec2 uRes; uniform float uBias; varying vec2 vUv;
      ${BAYER8}
      void main(){ vec3 c = texture2D(uTex, vUv).rgb; float l = dot(c, vec3(.299, .587, .114)) + uBias;
        gl_FragColor = vec4(l > bayer8(floor(vUv * uRes)) ? uPaper : uInk, 1.); }`,
  });
  const quad = new THREE.Scene(); quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return {
    render() {
      const c = readInks(); mat.uniforms.uInk.value.copy(c.ink); mat.uniforms.uPaper.value.copy(c.paper);
      r.setRenderTarget(rt); r.render(scene, camera); r.setRenderTarget(null); r.render(quad, cam);
    },
    dispose() { rt.dispose(); mat.dispose(); r.dispose(); },
  };
}

/**
 * Fondo de papel tramado: nubes de puntos que derivan despacio tras los paneles.
 * @param {HTMLCanvasElement} canvas Lienzo a pantalla completa.
 * @returns {{draw:(t:number)=>void}} Dibujo de un fotograma.
 */
export function createWallpaper(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true });
  const mat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT, depthTest: false,
    uniforms: { uT: { value: 0 }, uInk: { value: new THREE.Color() }, uPaper: { value: new THREE.Color() }, uRes: { value: new THREE.Vector2(1, 1) } },
    fragmentShader: `precision highp float; uniform float uT; uniform vec3 uInk, uPaper; uniform vec2 uRes; varying vec2 vUv;
      ${BAYER8}
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        vec2 uv = vUv; float asp = uRes.x / uRes.y; vec2 p = vec2(uv.x * asp, uv.y);
        float cl = noise(p * 3. + vec2(uT * .035, 0.)) * .6 + noise(p * 7. - vec2(uT * .05, uT * .01)) * .3;
        float wave = .5 + .5 * sin(p.x * 5. + uT * .25 + cl * 3.);
        float l = .36 + uv.y * .46 + (cl - .45) * .5 + (wave - .5) * .08;
        gl_FragColor = vec4(l > bayer8(floor(vUv * uRes)) ? uPaper : uInk, 1.); }`,
  });
  const scene = new THREE.Scene(); scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const resize = () => {
    const w = Math.ceil(innerWidth / M.bg.scale), h = Math.ceil(innerHeight / M.bg.scale);
    r.setPixelRatio(1); r.setSize(w, h, false); mat.uniforms.uRes.value.set(w, h);
  };
  addEventListener('resize', () => { resize(); draw(0); });
  function draw(t) {
    const c = readInks(); mat.uniforms.uInk.value.copy(c.ink); mat.uniforms.uPaper.value.copy(c.paper); mat.uniforms.uT.value = t;
    r.render(scene, cam);
  }
  resize(); draw(3);
  let last = 0, T = 3;
  const loop = (now) => {
    requestAnimationFrame(loop);
    if (document.hidden || calm() || now - last < 1000 / M.bg.fps) return;
    T += (now - last) / 1000 * (document.body.dataset.motion === 'subtle' ? 0.4 : 1); last = now; draw(T);
  };
  requestAnimationFrame(loop);
  return { draw };
}

/**
 * Barrido tramado: un lienzo transparente sobre una región donde la tinta avanza en diagonal con umbral Bayer.
 * @param {HTMLCanvasElement} canvas Lienzo superpuesto a la región.
 * @returns {{set:(p:number)=>void, fit:(rect:DOMRect)=>void}} `set(p)` con p de 0 (nada) a 1 (todo tinta).
 */
export function createWipe(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: false });
  r.setClearColor(0x000000, 0);
  const mat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT, depthTest: false, transparent: true,
    uniforms: { uP: { value: 0 }, uInk: { value: new THREE.Color() }, uRes: { value: new THREE.Vector2(1, 1) } },
    fragmentShader: `precision highp float; uniform float uP; uniform vec3 uInk; uniform vec2 uRes; varying vec2 vUv;
      ${BAYER8}
      void main(){ float th = uP * 1.6 - vUv.x * .45 - (1. - vUv.y) * .15;
        if (th <= bayer8(floor(vUv * uRes))) discard; gl_FragColor = vec4(uInk, 1.); }`,
  });
  const scene = new THREE.Scene(); scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const CELL = 4;
  return {
    fit(rect) {
      const w = Math.max(2, Math.round(rect.width / CELL)), h = Math.max(2, Math.round(rect.height / CELL));
      r.setPixelRatio(1); r.setSize(w, h, false); mat.uniforms.uRes.value.set(w, h);
    },
    set(p) { mat.uniforms.uInk.value.copy(readInks().ink); mat.uniforms.uP.value = p; r.clear(); r.render(scene, cam); },
  };
}
