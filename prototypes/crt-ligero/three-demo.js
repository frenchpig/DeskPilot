/* Tres escenas three.js del prototipo CRT: tubo con curvatura, sala de mainframe pixelada y cohete voxel. */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPixelatedPass } from 'three/addons/postprocessing/RenderPixelatedPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ROCKET } from './main.js';

const $ = (id) => document.getElementById(id);
const AMBER = { dark: 0x3a2800, mid: 0xb36b00, fg: 0xffb000, hi: 0xffcc66, err: 0xff5a3c };
const visible = new Map();

function watch(canvas) {
  visible.set(canvas, true);
  new IntersectionObserver(([e]) => visible.set(canvas, e.isIntersecting)).observe(canvas);
}

function makeRenderer(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: false });
  r.setPixelRatio(1); r.setSize(canvas.width, canvas.height, false);
  return r;
}

/** Composer con pasada de pixelado y conversión de color final. */
function pixelComposer(renderer, scene, camera, size, w, h) {
  const comp = new EffectComposer(renderer);
  comp.setSize(w, h);
  comp.addPass(new RenderPixelatedPass(size, scene, camera, { normalEdgeStrength: 0.25, depthEdgeStrength: 0.35 }));
  comp.addPass(new OutputPass());
  return comp;
}

/* ───────── 1 · Tubo con curvatura ───────── */
function tube() {
  const canvas = $('t-tube'); watch(canvas);
  const renderer = makeRenderer(canvas);
  const src = document.createElement('canvas'); src.width = 320; src.height = 240;
  const sg = src.getContext('2d');
  const tex = new THREE.CanvasTexture(src); tex.minFilter = tex.magFilter = THREE.LinearFilter;
  const mat = new THREE.ShaderMaterial({
    uniforms: { t: { value: tex }, time: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `
      uniform sampler2D t; uniform float time; varying vec2 vUv;
      void main(){
        vec2 c = vUv * 2. - 1.;
        c *= 1.06; c += c * dot(c, c) * 0.16;
        vec2 uv = c * 0.5 + 0.5;
        if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) { gl_FragColor = vec4(0.02, 0.012, 0., 1.); return; }
        float ab = 0.0035 * length(c);
        vec3 col = vec3(texture2D(t, uv + vec2(ab, 0.)).r, texture2D(t, uv).g, texture2D(t, uv - vec2(ab, 0.)).b);
        col *= 0.8 + 0.2 * sin(uv.y * 240. * 3.14159 * 2.);
        col *= 0.9 + 0.1 * sin(uv.x * 320. * 3.14159 * 2. / 3.);
        col += vec3(1., .65, 0.) * 0.05 * smoothstep(0.08, 0., abs(fract(uv.y - time * 0.08) - 0.5) - 0.42);
        col *= 1. - dot(c, c) * 0.28;
        col *= 1. + 0.03 * sin(time * 60.);
        gl_FragColor = vec4(col, 1.);
      }`,
  });
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  const lines = ['AGENT-TEAM v1.9 · TUBO CRT', '', '> agent-team --status', 'claude   ........ en línea', 'codex    ........ en línea', 'cursor   ........ en línea', '', '> ship --confirm', 'comprobando despliegue...', 'OK. 3 agentes, 0 errores.'];
  return (t) => {
    if (!visible.get(canvas)) return;
    sg.fillStyle = '#0d0900'; sg.fillRect(0, 0, 320, 240);
    sg.font = '18px VT323, monospace'; sg.fillStyle = '#ffb000'; sg.shadowColor = '#ffb000'; sg.shadowBlur = 6;
    const shown = Math.floor(t * 14) % (lines.join('\n').length + 40);
    let left = shown;
    lines.forEach((l, i) => { const part = l.slice(0, Math.max(0, left)); left -= l.length + 1; sg.fillText(part, 16, 30 + i * 20); });
    if (Math.floor(t * 2) % 2) sg.fillRect(16 + (lines[lines.length - 1].length * 7.3), 18 + (lines.length - 1) * 20, 9, 16);
    sg.shadowBlur = 0; tex.needsUpdate = true; mat.uniforms.time.value = t;
    renderer.render(scene, cam);
  };
}

/* ───────── 2 · Sala de mainframe pixelada ───────── */
function mainframe() {
  const canvas = $('t-main'); watch(canvas);
  const renderer = makeRenderer(canvas);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0d0900);
  const cam = new THREE.PerspectiveCamera(34, 4 / 3, 0.1, 60); cam.position.set(7, 6, 9); cam.lookAt(0, 1.2, 0);
  scene.add(new THREE.AmbientLight(0x6a4210, 1.4));
  const sun = new THREE.DirectionalLight(0xffcc66, 2.2); sun.position.set(5, 9, 6); scene.add(sun);
  const box = (w, h, d, c, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: c })); m.position.set(x, y, z); scene.add(m); return m; };
  box(14, 0.2, 14, 0x1a1000, 0, -0.1, 0);
  const grid = new THREE.GridHelper(14, 14, AMBER.mid, AMBER.dark);
  grid.position.y = 0.02;
  scene.add(grid);

  box(2.4, 3, 1.2, AMBER.mid, -3, 1.5, 0);
  const reels = [-3.55, -2.45].map((x) => {
    const g = new THREE.Group(); g.position.set(x, 2.1, 0.65);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.1, 12), new THREE.MeshLambertMaterial({ color: AMBER.hi })); disc.rotation.x = Math.PI / 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.09, 0.08), new THREE.MeshLambertMaterial({ color: AMBER.dark })); spoke.position.z = 0.07;
    const spoke2 = spoke.clone(); spoke2.rotation.z = Math.PI / 2;
    g.add(disc, spoke, spoke2); scene.add(g); return g;
  });
  box(1.1, 0.5, 0.06, AMBER.dark, -3, 0.9, 0.62);

  box(2.2, 0.9, 1.4, AMBER.mid, 0, 0.45, 2);
  const cards = Array.from({ length: 6 }, () => box(1.1, 0.03, 0.55, AMBER.hi, 0, 1, 2));

  box(2.4, 1.2, 1.6, AMBER.mid, 3, 0.6, 0);
  const sheets = Array.from({ length: 4 }, () => box(1.4, 0.03, 1.2, 0xf4e3b8, 3, 1.3, -0.2));
  const led = box(0.2, 0.2, 0.2, AMBER.err, 3.9, 1.1, 0.82);

  const comp = pixelComposer(renderer, scene, cam, 4, canvas.width, canvas.height);
  return (t) => {
    if (!visible.get(canvas)) return;
    reels.forEach((g, i) => { g.rotation.z = -t * (i ? 2.6 : 3.4) + (Math.floor(t * 4) % 2) * 0.3; });
    cards.forEach((c, i) => { const p = (t * 0.45 + i / cards.length) % 1; c.position.set(-1 + p * 2, 1 + Math.sin(p * Math.PI) * 0.4, 2); c.rotation.y = p * 0.2; });
    sheets.forEach((s, i) => { const p = (t * 0.3 + i / sheets.length) % 1; s.position.y = 1.3 + p * 1.9; s.rotation.x = -0.35 + p * 0.1; });
    led.material.color.setHex(Math.floor(t * 3) % 2 ? AMBER.err : AMBER.dark);
    comp.render();
  };
}

/* ───────── 3 · Cohete voxel ───────── */
function rocket() {
  const canvas = $('t-rocket'); watch(canvas);
  const renderer = makeRenderer(canvas);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0d0900);
  const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 100); cam.position.set(0, 4, 38); cam.lookAt(0, 3, 0);
  scene.add(new THREE.AmbientLight(0x6a4210, 1.6));
  const sun = new THREE.DirectionalLight(0xffcc66, 2.4); sun.position.set(10, 14, 16); scene.add(sun);

  const COL = { 1: AMBER.dark, 2: AMBER.mid, 3: AMBER.fg, 4: AMBER.hi };
  const cells = [];
  ROCKET.forEach((row, j) => {
    const half = row.slice(0, 6), y = 15 - j;
    const i0 = [...half].findIndex((c) => c !== '.' && c !== 'a');
    if (i0 < 0) return;
    const r = 6 - i0;
    for (let x = -r + 0.5; x <= r - 0.5; x++) for (let z = -r + 0.5; z <= r - 0.5; z++) {
      const d = Math.hypot(x, z); if (d > r - 0.2) continue;
      const k = Math.min(5, Math.floor(d)), ch = half[5 - k];
      let c = COL[ch] ?? AMBER.fg;
      if (j >= 4 && j <= 7 && z > 0 && Math.abs(x) < 1.6 && d > r - 1.4) c = j === 5 || j === 6 ? AMBER.dark : AMBER.mid;
      cells.push([x, y, z, c]);
    }
    if (j >= 11 && j <= 13) [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([a, b]) => cells.push([a * (r + 0.5), y, b * (r + 0.5), AMBER.err]));
  });
  const geo = new THREE.BoxGeometry(1, 1, 1), mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial(), cells.length);
  const m = new THREE.Matrix4(), col = new THREE.Color();
  cells.forEach(([x, y, z, c], i) => { m.setPosition(x, y, z); mesh.setMatrixAt(i, m); mesh.setColorAt(i, col.setHex(c)); });
  const flame = Array.from({ length: 4 }, (_, i) => {
    const f = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: [AMBER.hi, AMBER.fg, AMBER.fg, AMBER.err][i] }));
    scene.add(f); return f;
  });
  const grp = new THREE.Group(); grp.add(mesh); scene.add(grp);
  const stars = new THREE.Group();
  for (let i = 0; i < 40; i++) { const s = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: AMBER.mid })); s.scale.setScalar(0.5); s.position.set((Math.random() - 0.5) * 50, Math.random() * 40 - 10, -14 - Math.random() * 10); stars.add(s); }
  scene.add(stars);

  const comp = pixelComposer(renderer, scene, cam, 4, canvas.width, canvas.height);
  return (t) => {
    if (!visible.get(canvas)) return;
    grp.rotation.y = t * 0.8; grp.position.y = Math.sin(t * 2) * 0.5;
    flame.forEach((f, i) => { const h = 1 + ((Math.floor(t * 10) + i * 3) % 4) * 0.8 + i * 0.2; f.scale.set(2 - i * 0.4, h, 2 - i * 0.4); f.position.set(0, grp.position.y - 0.5 - h / 2 - i * 0.2, 0); });
    stars.children.forEach((s) => { s.position.y -= 0.12; if (s.position.y < -12) s.position.y = 30; });
    comp.render();
  };
}

export function start() {
  const steps = [tube(), mainframe(), rocket()];
  const loop = (now) => {
    requestAnimationFrame(loop);
    if (document.hidden) return;
    steps.forEach((s) => s(now / 1000));
  };
  requestAnimationFrame(loop);
}
