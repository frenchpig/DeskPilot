/* Overlay del tubo en three.js: máscara de fósforo, scanlines, viñeta de bóveda y bordes de alerta. No toca el texto: solo oscurece y suma luz. */
import * as THREE from 'three';

const FRAG = `
  precision highp float;
  uniform vec2 res; uniform float time, scan, roll, glitch, alert, change;
  varying vec2 vUv;
  float h(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
  void main() {
    vec2 p = gl_FragCoord.xy, uv = vUv, d = uv - 0.5;
    float dark = 0.0; vec3 add = vec3(0.0);
    dark += scan * (0.13 * (0.5 + 0.5 * sin(p.y * 3.14159)) + 0.05 * step(mod(p.x, 3.0), 1.0));
    float v = dot(d, d);
    dark += smoothstep(0.1, 0.55, v) * 0.62;
    float band = fract(uv.y - time * 0.045);
    add += vec3(1.0, 0.62, 0.16) * roll * 0.018 * smoothstep(0.0, 0.5, band) * smoothstep(1.0, 0.5, band);
    float row = floor(uv.y * 34.0 + floor(time * 16.0) * 3.7);
    float bar = step(0.9 - glitch * 0.3, h(row)) * glitch;
    add += bar * vec3(1.0, 0.22, 0.1) * 0.26 * step(0.5, h(row + 7.0));
    add += bar * vec3(0.1, 0.9, 1.0) * 0.12 * step(h(row + 7.0), 0.5);
    float n = h(dot(floor(p / 2.0), vec2(12.9898, 78.233)) + floor(time * 30.0));
    add += change * n * vec3(1.0, 0.7, 0.3) * 0.34;
    add += vec3(1.0, 0.12, 0.04) * alert * smoothstep(0.08, 0.42, v) * (0.55 + 0.45 * sin(time * 1.7)) * 0.22;
    gl_FragColor = vec4(add, clamp(dark, 0.0, 0.88));
  }`;

/**
 * Monta el overlay sobre `host`. Devuelve controles tipados; si WebGL no está disponible devuelve null.
 * @param {HTMLElement} host contenedor posicionado (el tubo)
 * @returns {{uniforms: object, pulse(ms?: number): void, resize(): void} | null}
 */
export function createScreen(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'fx fx-gl';
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false }); } catch { return null; }
  renderer.setClearColor(0x000000, 0);
  host.append(canvas);

  const u = { res: { value: new THREE.Vector2(1, 1) }, time: { value: 0 }, scan: { value: 1 }, roll: { value: 0 }, glitch: { value: 0 }, alert: { value: 0 }, change: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, blending: THREE.NoBlending, depthTest: false, transparent: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: FRAG,
  });
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    renderer.setPixelRatio(1); renderer.setSize(w, h, false); u.res.value.set(w, h);
  }
  new ResizeObserver(resize).observe(host); resize();

  const t0 = performance.now();
  (function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) return;
    u.time.value = (now - t0) / 1000;
    renderer.render(scene, cam);
  })(t0);

  /** Ráfaga de estática (cambio de canal): sube `change` y lo deja caer, nunca más de ~0,3 s. */
  function pulse(ms = 260) {
    const start = performance.now();
    (function step(now) {
      const k = (now - start) / ms;
      u.change.value = k >= 1 ? 0 : (1 - k) * (1 - k);
      if (k < 1) requestAnimationFrame(step);
    })(start);
  }
  return { uniforms: u, pulse, resize };
}
