/* Capa de celdas en three.js sobre la ventana: cursor de celda con estela, rejilla de esquinas, destello de diff, redibujado celda a celda y borde de alerta.
   Solo suma luz o tapa con el fondo: nunca altera el brillo del texto. */
import * as THREE from 'three';

const TRAIL = 12;
const FRAG = `
  precision highp float;
  uniform vec2 res, cell; uniform float time, grid, change, alert, glitch, reveal;
  uniform vec4 region; uniform vec3 trail[${TRAIL}];
  float h(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
  float h2(vec2 c) { return h(dot(c, vec2(12.9898, 78.233))); }
  void main() {
    vec2 p = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y);
    vec2 c = floor(p / cell), f = mod(p, cell);
    vec3 add = vec3(0.0); float hide = 0.0;
    const vec3 ACC = vec3(0.0, 1.0, 0.61), RED = vec3(1.0, 0.33, 0.47);

    add += ACC * grid * 0.5 * step(f.x, 1.0) * step(f.y, 1.0) * 0.16;

    for (int i = 0; i < ${TRAIL}; i++) {
      vec3 t = trail[i];
      if (t.z > 0.0 && c == t.xy) {
        float edge = step(f.x, 1.0) + step(cell.x - 1.0, f.x) + step(f.y, 1.0) + step(cell.y - 1.0, f.y);
        add += ACC * t.z * (0.10 + 0.5 * min(edge, 1.0));
      }
    }

    float n = h2(c + floor(time * 22.0));
    add += ACC * step(1.0 - change * 0.07, n) * change * 0.30;

    vec2 edgeD = min(p, res - p) / cell;
    float edge = min(edgeD.x, edgeD.y);
    float breath = 0.5 + 0.5 * sin(time * 1.6);
    add += RED * alert * step(h2(c + 7.0 + floor(time * 4.0)), 0.55 - edge * 0.16) * (0.10 + 0.10 * breath) * step(edge, 3.0);

    float row = floor(p.y / cell.y);
    float bar = step(0.92 - glitch * 0.25, h(row + floor(time * 18.0) * 3.7)) * glitch;
    add += RED * bar * step(0.55, h2(vec2(floor(c.x / 4.0), row))) * 0.32;
    add += vec3(0.0, 0.83, 1.0) * bar * step(h2(vec2(floor(c.x / 4.0), row)), 0.3) * 0.22;

    if (reveal < 1.5) {
      bool inside = p.x >= region.x && p.x <= region.z && p.y >= region.y && p.y <= region.w;
      float order = h2(c) * 0.55 + (p.y / res.y) * 0.45;
      float front = reveal * 1.15 - order;
      if (inside && front < 0.0) hide = 1.0;
      if (inside && front >= 0.0 && front < 0.07) add += ACC * 0.35;
    }
    vec3 bg = vec3(0.027, 0.043, 0.035);
    gl_FragColor = vec4(add * (1.0 - hide) + bg * hide, hide);
  }`;

/** Mide la celda del texto monoespaciado (ancho de «M» y alto de línea). */
function measureCell(host) {
  const g = document.createElement('canvas').getContext('2d');
  const cs = getComputedStyle(host);
  g.font = `${cs.fontSize} ${cs.fontFamily}`;
  return [Math.max(6, g.measureText('M').width), Math.round(parseFloat(cs.fontSize) * 1.45)];
}

/**
 * Monta la capa sobre `host`. Devuelve controles o null si no hay WebGL.
 * @param {HTMLElement} host ventana posicionada
 * @returns {{uniforms: object, pulse(ms?: number): void, wipe(rect?: DOMRect|null, ms?: number): Promise<void>, resize(): void} | null}
 */
export function createScreen(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'fx-gl';
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false }); } catch { return null; }
  renderer.setClearColor(0x000000, 0);
  host.append(canvas);

  const trail = Array.from({ length: TRAIL }, () => new THREE.Vector3(-1, -1, 0));
  const u = {
    res: { value: new THREE.Vector2(1, 1) }, cell: { value: new THREE.Vector2(...measureCell(host)) },
    time: { value: 0 }, grid: { value: 1 }, change: { value: 0 }, alert: { value: 0 }, glitch: { value: 0 }, reveal: { value: 2 },
    region: { value: new THREE.Vector4(0, 0, 1e5, 1e5) }, trail: { value: trail },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, blending: THREE.NoBlending, depthTest: false, transparent: false,
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: FRAG,
  });
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    renderer.setPixelRatio(1); renderer.setSize(w, h, false); u.res.value.set(w, h);
    u.cell.value.set(...measureCell(host));
  }
  new ResizeObserver(resize).observe(host); resize();
  document.fonts?.ready.then(resize);

  /* cursor de celda: la celda bajo el puntero se enciende y deja una estela que se apaga */
  let last = '';
  host.addEventListener('pointermove', (e) => {
    if (document.body.dataset.trail !== 'on' || document.body.dataset.motion === 'none') return;
    const r = host.getBoundingClientRect();
    const cx = Math.floor((e.clientX - r.left) / u.cell.value.x), cy = Math.floor((e.clientY - r.top) / u.cell.value.y);
    if (`${cx},${cy}` === last) return;
    last = `${cx},${cy}`;
    trail.unshift(trail.pop().set(cx, cy, 1));
  });

  const t0 = performance.now();
  let prev = t0;
  (function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) return;
    const dt = (now - prev) / 1000; prev = now;
    u.time.value = (now - t0) / 1000;
    for (const t of trail) if (t.z > 0) t.z = Math.max(0, t.z - dt * 2.4);
    u.grid.value = document.body.dataset.grid === 'on' ? 1 : 0;
    renderer.render(scene, cam);
  })(t0);

  const tween = (key, from, to, ms, ease = (k) => k) => new Promise((done) => {
    const start = performance.now();
    (function step(now) {
      const k = Math.min(1, (now - start) / ms);
      u[key].value = from + (to - from) * ease(k);
      if (k < 1) requestAnimationFrame(step); else done();
    })(start);
  });

  /** Destello de diff: unas celdas se encienden y se apagan, como cuando ratatui repinta solo lo que cambió. */
  const pulse = (ms = 320) => { tween('change', 1, 0, ms, (k) => k * k); };

  /** Redibuja una región celda a celda en orden pseudoaleatorio; sin `rect` repinta toda la ventana. */
  async function wipe(rect = null, ms = 700) {
    if (document.body.dataset.motion === 'none') return;
    const r = host.getBoundingClientRect();
    if (rect) u.region.value.set(rect.left - r.left, rect.top - r.top, rect.right - r.left, rect.bottom - r.top);
    else u.region.value.set(0, 0, 1e5, 1e5);
    await tween('reveal', 0, 1.0, ms * (document.body.dataset.motion === 'subtle' ? 0.5 : 1));
    u.reveal.value = 2;
  }
  return { uniforms: u, pulse, wipe, resize, tween };
}
