/* Fondo tipo visualizador (estilo Milkdrop) para Ship it: un plano con shader en three.js, caleidoscopio que respira y anillos que estallan con cada «golpe». El shader es libre; se dibuja a media resolución y solo mientras el overlay está abierto. */
import * as THREE from 'three';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const FRAG = `
precision highp float;
varying vec2 vUv; uniform float uT, uB, uA; uniform vec2 uR;
void main(){
  vec2 p = (vUv - 0.5) * vec2(uR.x / uR.y, 1.0) * 2.0;
  float r = length(p), a = atan(p.y, p.x) + uT * 0.07;
  float seg = 6.2831 / 8.0;
  a = abs(mod(a, seg) - seg * 0.5);
  vec2 q = vec2(cos(a), sin(a)) * r;
  float f = 0.0;
  for (int i = 0; i < 4; i++) {
    q = abs(q) / (dot(q, q) + 0.04) - (0.82 + 0.08 * sin(uT * 0.4 + float(i)));
    f += exp(-length(q) * 1.6);
  }
  float g = clamp(f * 0.2 + 0.1 * sin(uT * 0.5 + r * 3.0), 0.0, 1.0);
  vec3 c = mix(vec3(0.0, 0.16, 0.1), vec3(0.3, 0.95, 0.5), g) + vec3(0.99, 0.72, 0.22) * smoothstep(0.55, 1.0, g) * 0.8;
  c *= 0.25 + uA * 0.75;
  float ring = smoothstep(0.07, 0.0, abs(r - uB * 2.4)) * smoothstep(1.4, 0.0, uB);
  float ring2 = smoothstep(0.05, 0.0, abs(r - uB * 1.5)) * smoothstep(1.1, 0.0, uB);
  c += ring * vec3(0.99, 0.77, 0.25) + ring2 * vec3(0.35, 0.97, 0.5);
  c *= smoothstep(2.1, 0.3, r);
  gl_FragColor = vec4(c, 1.0);
}`;

/**
 * Prepara el fondo shader sobre `canvas`.
 * @param {HTMLCanvasElement} canvas Lienzo del overlay.
 * @returns {{start: () => void, stop: () => void, burst: () => void, level: (a: number) => void} | null} Control, o null si WebGL no está disponible.
 */
export function createMilk(canvas) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'low-power' }); } catch { return null; }
  const scene = new THREE.Scene(), cam = new THREE.Camera();
  const u = { uT: { value: 0 }, uB: { value: 2 }, uA: { value: 0.25 }, uR: { value: new THREE.Vector2(1, 1) } };
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: u, depthTest: false })));
  let raf = 0, last = 0, b0 = 0;
  const size = () => {
    const w = Math.max(2, canvas.clientWidth >> 1), h = Math.max(2, canvas.clientHeight >> 1);
    renderer.setSize(w, h, false); u.uR.value.set(w, h);
  };
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    if (now - last < 40) return;
    last = now; u.uT.value = now / 1000;
    if (b0) u.uB.value = (now - b0) / 1000 * 0.9;
    renderer.render(scene, cam);
  };
  return {
    start() { size(); cancelAnimationFrame(raf); raf = 0; b0 = 0; u.uB.value = 2; u.uA.value = 0.25; if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.dataset.motion === 'none') { renderer.render(scene, cam); return; } raf = requestAnimationFrame(frame); },
    stop() { cancelAnimationFrame(raf); raf = 0; },
    burst() { b0 = performance.now(); u.uA.value = 1; if (!raf) { u.uB.value = 0.35; renderer.render(scene, cam); } },
    level(a) { u.uA.value = a; },
  };
}
