/* Escenas three.js de la piel CRT: monitor de vóxeles que se rompe (error) y lanzamiento del cohete (Ship it). */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { RenderPixelatedPass } from 'three/addons/postprocessing/RenderPixelatedPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { TERMINAL, ROCKET } from './sprites.js';

const AMBER = { 1: 0x3a2800, 2: 0xb36b00, 3: 0xffb000, 4: 0xffcc66, err: 0xff5a3c };
const dummy = new THREE.Object3D();
const rnd = (a, b) => a + Math.random() * (b - a);

function makeRenderer(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: false });
  r.setPixelRatio(1); r.setSize(canvas.width, canvas.height, false);
  return r;
}

/** Pasada de glitch: cortes horizontales, separación RGB y scanlines. `amount` 0..1. */
const GlitchShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, amount: { value: 0 }, lines: { value: 300 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time, amount, lines; varying vec2 vUv;
    float h(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
    void main() {
      vec2 uv = vUv;
      float row = floor(uv.y * 38.0), tick = floor(time * 10.0);
      float on = step(0.86 - amount * 0.34, h(row * 1.7 + tick)) * amount;
      uv.x += on * (h(row + tick) - 0.5) * 0.16;
      float s = 0.0022 + amount * 0.012;
      vec3 c = vec3(texture2D(tDiffuse, uv + vec2(s, 0.0)).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - vec2(s, 0.0)).b);
      c *= 0.86 + 0.14 * sin(vUv.y * lines * 3.14159);
      c += amount * 0.02 * h(dot(floor(vUv * vec2(160.0, 120.0)), vec2(12.9898, 78.233)) + time);
      gl_FragColor = vec4(c, 1.0);
    }`,
};

function visibleWatch(canvas) {
  const st = { on: true };
  new IntersectionObserver(([e]) => { st.on = e.isIntersecting; }).observe(canvas);
  return st;
}

/* ───────── ERROR: monitor VT100 de vóxeles ───────── */
/**
 * Extruye el sprite del terminal a 5 capas de vóxeles. `crash()` lo hace estallar con física simple,
 * `repair()` lo recompone en cascada. Mientras está entero, la pantalla muestra estática roja.
 * @param {HTMLCanvasElement} canvas
 * @returns {{crash(): void, repair(): void, setActive(on: boolean): void}}
 */
export function createErrorScene(canvas) {
  const renderer = makeRenderer(canvas), vis = visibleWatch(canvas);
  const W = canvas.width, H = canvas.height;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0d0900); scene.fog = new THREE.Fog(0x0d0900, 40, 90);
  const cam = new THREE.PerspectiveCamera(32, W / H, 0.1, 120); cam.position.set(0, 9, 36); cam.lookAt(0, 6.5, 0);
  scene.add(new THREE.AmbientLight(0x6a4210, 1.5));
  const key = new THREE.DirectionalLight(0xffcc66, 2.2); key.position.set(8, 16, 14); scene.add(key);
  const alarm = new THREE.PointLight(0xff3a1c, 0, 40); alarm.position.set(0, 7, 8); scene.add(alarm);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshLambertMaterial({ color: 0x140e02 })); floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const grid = new THREE.GridHelper(80, 40, 0x6b4c08, 0x2a1e07); grid.position.y = 0.02; scene.add(grid);

  const cells = [], screen = [];
  TERMINAL.forEach((row, j) => [...row].forEach((ch, i) => {
    if (ch === '.') return;
    const isScreen = ch === '1' && j >= 2 && j <= 9 && i >= 3 && i <= 12;
    for (let k = 0; k < 5; k++) {
      const home = new THREE.Vector3(i - 7.5, 15.5 - j, k - 2);
      const front = k === 4;
      if (isScreen && !front && k > 0) continue;
      const idx = cells.length;
      cells.push({ home, color: AMBER[ch] ?? AMBER[3], idx });
      if (isScreen && front) screen.push(idx);
    }
  }));
  const n = cells.length;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.96, 0.96, 0.96), new THREE.MeshLambertMaterial(), n);
  const col = new THREE.Color();
  cells.forEach((c, i) => mesh.setColorAt(i, col.setHex(c.color)));
  scene.add(mesh);

  const pos = cells.map((c) => c.home.clone()), vel = cells.map(() => new THREE.Vector3()), rot = cells.map(() => new THREE.Euler()), rv = cells.map(() => new THREE.Vector3());
  const delay = cells.map((c) => c.home.length() * 0.012 + Math.random() * 0.25), prog = cells.map(() => 0), from = cells.map(() => new THREE.Vector3());
  let mode = 'whole', t = 0, modeT = 0, amount = 0;

  const comp = new EffectComposer(renderer); comp.setSize(W, H);
  comp.addPass(new RenderPass(scene, cam));
  const glitch = new ShaderPass(GlitchShader); comp.addPass(glitch); comp.addPass(new OutputPass());

  function crash() {
    mode = 'fly'; modeT = 0;
    cells.forEach((c, i) => {
      const dir = c.home.clone().sub(new THREE.Vector3(0, 8, 0)).normalize();
      vel[i].copy(dir).multiplyScalar(rnd(6, 17)); vel[i].y += rnd(6, 14); vel[i].z += rnd(2, 8);
      rv[i].set(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9));
    });
  }
  function repair() {
    mode = 'back'; modeT = 0;
    cells.forEach((_, i) => { from[i].copy(pos[i]); prog[i] = 0; });
  }
  const ease = (x) => 1 - (1 - x) ** 3;

  function update(dt) {
    t += dt; modeT += dt;
    if (mode === 'fly') {
      alarm.intensity = 40 + Math.sin(t * 18) * 25;
      cells.forEach((_, i) => {
        vel[i].y -= 30 * dt; pos[i].addScaledVector(vel[i], dt);
        rot[i].x += rv[i].x * dt; rot[i].y += rv[i].y * dt; rot[i].z += rv[i].z * dt;
        if (pos[i].y < 0.5) { pos[i].y = 0.5; vel[i].y *= -0.32; vel[i].x *= 0.72; vel[i].z *= 0.72; rv[i].multiplyScalar(0.55); }
      });
      amount = Math.max(0.18, 1 - modeT * 0.7);
    } else if (mode === 'back') {
      alarm.intensity *= 0.9;
      let done = true;
      cells.forEach((c, i) => {
        if (modeT < delay[i]) { done = false; return; }
        prog[i] = Math.min(1, prog[i] + dt * 1.6);
        pos[i].lerpVectors(from[i], c.home, ease(prog[i]));
        rot[i].x *= 0.85; rot[i].y *= 0.85; rot[i].z *= 0.85;
        if (prog[i] < 1) done = false;
      });
      amount = 0.35 * (1 - Math.min(1, modeT / 1.6));
      if (done) { mode = 'whole'; cells.forEach((c, i) => { pos[i].copy(c.home); rot[i].set(0, 0, 0); }); }
    } else {
      alarm.intensity = 0; amount = 0.22 + 0.12 * Math.sin(t * 2.3);
      cells.forEach((c, i) => { pos[i].copy(c.home); });
      if (Math.floor(t * 12) !== Math.floor((t - dt) * 12)) screen.forEach((i) => { mesh.setColorAt(i, col.setHex(Math.random() < 0.18 ? AMBER.err : Math.random() < 0.3 ? 0x5a1408 : 0x1a0602)); });
      mesh.instanceColor.needsUpdate = true;
    }
    cells.forEach((_, i) => { dummy.position.copy(pos[i]); dummy.rotation.copy(rot[i]); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); });
    mesh.instanceMatrix.needsUpdate = true;
    cam.position.x = Math.sin(t * 0.5) * 4; cam.lookAt(0, 6.5, 0);
  }

  let on = false, last = 0;
  function loop(now) {
    if (!on) return;
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!vis.on || document.hidden) return;
    update(dt); glitch.uniforms.time.value = t; glitch.uniforms.amount.value = amount;
    comp.render();
  }
  return {
    crash, repair,
    setActive(v) { if (v && !on) { on = true; last = performance.now(); requestAnimationFrame(loop); mode = 'whole'; cells.forEach((c, i) => { pos[i].copy(c.home); rot[i].set(0, 0, 0); }); } else if (!v) on = false; },
  };
}

/* ───────── SHIP IT: lanzamiento del cohete ───────── */
/**
 * Cohete de vóxeles revolucionado desde el sprite, torre, humo y cámara que lo sigue. `t` en segundos desde el inicio:
 * 0–3 cuenta atrás, 3 ignición, 4,5 despegue, 9 en órbita.
 * @param {HTMLCanvasElement} canvas
 * @returns {{start(): void, stop(): void, time(): number}}
 */
export function createLaunchScene(canvas) {
  const renderer = makeRenderer(canvas), W = canvas.width, H = canvas.height;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0d0900);
  const cam = new THREE.PerspectiveCamera(34, W / H, 0.1, 400); cam.position.set(10, 8, 44);
  scene.add(new THREE.AmbientLight(0x6a4210, 1.6));
  const sun = new THREE.DirectionalLight(0xffcc66, 2.4); sun.position.set(14, 22, 20); scene.add(sun);
  const glow = new THREE.PointLight(0xffb000, 0, 60); scene.add(glow);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const lam = (c) => new THREE.MeshLambertMaterial({ color: c }), basic = (c) => new THREE.MeshBasicMaterial({ color: c });
  const add = (g, mat, x, y, z, sx, sy, sz, parent = scene) => { const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); parent.add(m); return m; };

  add(box, lam(0x140e02), 0, -0.5, 0, 160, 1, 160);
  const grid = new THREE.GridHelper(160, 80, 0x6b4c08, 0x2a1e07); grid.position.y = 0.02; scene.add(grid);
  add(box, lam(AMBER[2]), 0, 0.5, 0, 14, 1, 14);
  [-1, 1].forEach((s) => { // torres de servicio con cruces
    add(box, lam(AMBER[1]), s * 9, 11, -3, 1.2, 22, 1.2);
    for (let y = 3; y < 22; y += 4) add(box, lam(AMBER[2]), s * 6.2, y, -3, 5.6, 0.4, 0.4);
    add(box, basic(AMBER.err), s * 9, 22.4, -3, 0.9, 0.9, 0.9);
  });

  const cells = [];
  ROCKET.forEach((row, j) => {
    const half = row.slice(0, 6), y = 15 - j, i0 = [...half].findIndex((c) => c !== '.' && c !== 'a');
    if (i0 < 0) return;
    const r = 6 - i0;
    for (let x = -r + 0.5; x <= r - 0.5; x++) for (let z = -r + 0.5; z <= r - 0.5; z++) {
      const d = Math.hypot(x, z); if (d > r - 0.2) continue;
      const ch = half[5 - Math.min(5, Math.floor(d))];
      let c = AMBER[ch] ?? AMBER[3];
      if (j >= 4 && j <= 7 && z > 0 && Math.abs(x) < 1.6 && d > r - 1.4) c = j === 5 || j === 6 ? AMBER[1] : AMBER[2];
      cells.push([x, y, z, c]);
    }
    if (j >= 11 && j <= 13) [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([a, b]) => cells.push([a * (r + 0.5), y, b * (r + 0.5), AMBER.err]));
  });
  const body = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial(), cells.length);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  cells.forEach(([x, y, z, c], i) => { m4.setPosition(x, y, z); body.setMatrixAt(i, m4); body.setColorAt(i, col.setHex(c)); });
  const rocket = new THREE.Group(); rocket.add(body); scene.add(rocket);
  const flame = [AMBER[4], AMBER[3], AMBER[3], AMBER.err].map((c) => { const f = new THREE.Mesh(box, basic(c)); rocket.add(f); return f; });

  const puffs = Array.from({ length: 70 }, () => { const m = new THREE.Mesh(box, basic(AMBER[2])); m.visible = false; scene.add(m); return { m, life: 0, v: new THREE.Vector3() }; });
  let puffN = 0;
  const stars = Array.from({ length: 80 }, () => add(box, basic(AMBER[4]), rnd(-60, 60), rnd(30, 260), rnd(-60, -10), 0.35, 0.35, 0.35));

  const comp = new EffectComposer(renderer); comp.setSize(W, H);
  comp.addPass(new RenderPixelatedPass(3, scene, cam, { normalEdgeStrength: 0.25, depthEdgeStrength: 0.35 }));
  comp.addPass(new OutputPass());

  let on = false, t0 = 0, now = 0, last = 0;
  function frame(ts) {
    if (!on) return;
    requestAnimationFrame(frame);
    const t = (ts - t0) / 1000, dt = Math.min(0.05, (ts - last) / 1000); last = ts; now = t;
    const lift = t < 4.5 ? 0 : 2.1 * (t - 4.5) ** 2.1, y = 1 + lift;
    rocket.position.y = y;
    rocket.rotation.y = t > 4.5 ? (t - 4.5) * 0.35 : 0;
    const burn = t > 3 ? Math.min(1, (t - 3) / 0.6) : 0;
    flame.forEach((f, i) => { const hgt = burn * (1.5 + ((Math.floor(t * 14) + i * 3) % 4) * 0.9 + (t > 4.5 ? 3 : 0) + i * 0.3); f.scale.set(burn * (3.4 - i * 0.7), Math.max(0.01, hgt), burn * (3.4 - i * 0.7)); f.position.set(0, -hgt / 2 + 0.2, 0); });
    glow.intensity = burn * 160; glow.position.set(0, y - 2, 6);

    if (burn && y < 60) for (let k = 0; k < 2; k++) {
      const p = puffs[puffN++ % puffs.length]; p.m.visible = true; p.life = 1; p.m.position.set(rnd(-2, 2), 1.2, rnd(-2, 2)); p.m.scale.setScalar(rnd(1.5, 2.6));
      p.v.set(rnd(-1, 1), rnd(0.5, 3), rnd(-1, 1)).add(new THREE.Vector3(Math.sign(p.m.position.x) * rnd(5, 12), 0, Math.sign(p.m.position.z) * rnd(5, 12)).multiplyScalar(lift > 0 ? 0.6 : 1));
    }
    puffs.forEach((p) => { if (!p.m.visible) return; p.life -= dt * 0.55; if (p.life <= 0) { p.m.visible = false; return; } p.m.position.addScaledVector(p.v, dt); p.v.multiplyScalar(0.96); p.m.scale.setScalar(p.life * 2.6); p.m.material.color.setHex(p.life > 0.6 ? AMBER[4] : p.life > 0.3 ? AMBER[3] : AMBER[2]); });
    stars.forEach((s) => { s.position.y -= (lift > 0 ? lift * 0.05 : 0) * dt * 6; if (s.position.y < y - 30) s.position.y += 260; });

    const shake = burn * (t < 4.5 ? 0.35 : 0.9) * (t < 9 ? 1 : 0);
    cam.position.set(10 + rnd(-shake, shake), 8 + Math.max(0, y - 14) * 0.7 + rnd(-shake, shake), 44);
    cam.lookAt(0, 9 + Math.max(0, y - 10) * 0.85, 0);
    comp.render();
  }
  return {
    start() { on = true; t0 = last = performance.now(); puffs.forEach((p) => { p.m.visible = false; }); requestAnimationFrame(frame); },
    stop() { on = false; },
    time: () => now,
  };
}
