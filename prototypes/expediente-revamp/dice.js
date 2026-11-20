/* Mesa de dados de Expediente (three.js): dos d6 de papel bajo la lámpara. Ruedan con rebotes hasta la cara pedida, se rompen en esquirlas ante un fallo crítico y se recomponen al reintentar. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { calm, motion as M } from './motion.config.js';

const PAPER = '#efe3c2', INK = '#2b2118', WINE = '#a8402f', NIGHT = 0x0b1a26;
const FACE_VALUES = [3, 4, 1, 6, 2, 5];
const NORMALS = { 1: [0, 1, 0], 6: [0, -1, 0], 3: [1, 0, 0], 4: [-1, 0, 0], 2: [0, 0, 1], 5: [0, 0, -1] };
const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
const UP = new THREE.Vector3(0, 1, 0);

/** Textura de una cara: papel viejo con manchas y los puntos del valor (el 1 va en vino, como el sello). */
function faceTexture(value, base) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(120,90,40,${Math.random() * 0.07})`; g.beginPath(); g.arc(Math.random() * 128, Math.random() * 128, 2 + Math.random() * 14, 0, 7); g.fill(); }
  g.strokeStyle = 'rgba(60,40,20,.35)'; g.lineWidth = 3; g.strokeRect(2, 2, 124, 124);
  g.fillStyle = value === 1 ? WINE : INK;
  for (const [x, y] of PIPS[value]) { g.beginPath(); g.arc(64 + x * 30, 64 + y * 30, value === 1 ? 17 : 11, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const faceMats = (base) => FACE_VALUES.map((v) => new THREE.MeshStandardMaterial({ map: faceTexture(v, base), roughness: 0.78, metalness: 0 }));

/** Orientación final con la cara `v` mirando hacia arriba y un giro aleatorio sobre el eje vertical. */
function finalQuat(v, yaw = (Math.random() - 0.5) * 1.1) {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...NORMALS[v]), UP);
  return new THREE.Quaternion().setFromAxisAngle(UP, yaw).multiply(q);
}

const tableTexture = () => {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 110, 10, 128, 128, 190); gr.addColorStop(0, '#2c4a55'); gr.addColorStop(1, '#0d1f2a');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(232,176,72,${Math.random() * 0.05})`; g.beginPath(); g.arc(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 20, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
};

/**
 * Crea una mesa de dados en un canvas.
 * @param {HTMLCanvasElement} canvas Lienzo con width/height ya fijados.
 * @param {{ship?: boolean, camera?: [number, number, number]}} [opt] `ship` activa el travelling lento de Ship it.
 * @returns {{setActive(on: boolean): void, roll(values: number[], ms?: number, done?: () => void): void, crash(onImpact?: () => void): void, repair(done?: () => void): void, pose(values: number[]): void, time(): number, reset(): void}}
 */
export function createDiceScene(canvas, opt = {}) {
  const W = canvas.width, H = canvas.height;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.setClearColor(NIGHT, 1);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(36, W / H, 0.1, 30);
  const camBase = new THREE.Vector3(...(opt.camera ?? [0, 3.4, 4.4]));
  cam.position.copy(camBase); cam.lookAt(0, -0.2, 0);

  scene.add(new THREE.AmbientLight(0xffe2b0, 0.55));
  const lamp = new THREE.SpotLight(0xffd699, 90, 14, 0.55, 0.6, 1.6);
  lamp.position.set(-2.2, 5, 1.6); lamp.castShadow = true; lamp.shadow.mapSize.set(512, 512); lamp.shadow.bias = -0.0008;
  scene.add(lamp, lamp.target);
  const fill = new THREE.DirectionalLight(0x6ec3eb, 0.35); fill.position.set(3, 2, -2); scene.add(fill);

  const table = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshStandardMaterial({ map: tableTexture(), roughness: 1 }));
  table.rotation.x = -Math.PI / 2; table.position.y = -0.5; table.receiveShadow = true; scene.add(table);

  const motes = (() => {
    const n = 70, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { p[i * 3] = (Math.random() - 0.5) * 5; p[i * 3 + 1] = Math.random() * 3.2 - 0.3; p[i * 3 + 2] = (Math.random() - 0.5) * 4; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffe2b0, size: 0.03, transparent: true, opacity: 0.55, depthWrite: false }));
    scene.add(pts); return pts;
  })();

  const geo = new RoundedBoxGeometry(1, 1, 1, 3, 0.13);
  const paper = faceMats(PAPER), wine = faceMats('#c6604e');
  const count = opt.count ?? 2;
  const rest = (i) => new THREE.Vector3((i - (count - 1) / 2) * 1.35, 0, (i % 2 ? 0.25 : -0.15));
  const dice = Array.from({ length: count }, (_, i) => {
    const mesh = new THREE.Mesh(geo, paper); mesh.castShadow = true; mesh.position.copy(rest(i)); scene.add(mesh);
    mesh.quaternion.copy(finalQuat(i % 2 ? 4 : 2, 0.3 * (i + 1)));
    return { mesh, anim: null, home: rest(i) };
  });

  const shardMat = [new THREE.MeshStandardMaterial({ color: '#c6604e', roughness: 0.8 }), new THREE.MeshStandardMaterial({ color: '#efe3c2', roughness: 0.85 })];
  const shards = [];
  let mode = 'idle', modeT0 = 0, onModeDone = null, active = false, raf = 0, t0 = performance.now(), last = t0, doneCb = null;

  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const easeOut = (p) => 1 - (1 - p) ** 3;

  function roll(values, ms = M.roll.ms, done) {
    if (calm()) { pose(values); setTimeout(() => done?.(), 0); return; }
    const now = performance.now();
    dice.forEach((d, i) => {
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      d.anim = {
        t0: now + i * ms * M.roll.gap, dur: ms * (1 + i * 0.1), axis, spin: M.roll.spin * (0.8 + Math.random() * 0.5),
        fromPos: new THREE.Vector3(-3.2 + Math.random() * 1.2, 1.4 + Math.random() * 0.6, 1.6 - Math.random() * 1.2),
        qEnd: finalQuat(values[i] ?? 1), v: values[i] ?? 1,
      };
      d.mesh.visible = true; d.mesh.material = paper;
    });
    mode = 'rolling'; doneCb = done ?? null;
  }

  function breakDice() {
    for (const d of dice) {
      d.mesh.visible = false;
      for (let s = 0; s < 14; s++) {
        const size = 0.16 + Math.random() * 0.3;
        const m = new THREE.Mesh(new THREE.BoxGeometry(size, size * (0.4 + Math.random() * 0.5), size * (0.5 + Math.random() * 0.6)), shardMat[s % 3 ? 1 : 0]);
        m.castShadow = true; m.position.copy(d.mesh.position).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5));
        m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6); scene.add(m);
        shards.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * M.shatter.spread, 1.5 + Math.random() * 2.4, (Math.random() - 0.5) * M.shatter.spread), w: new THREE.Vector3(Math.random() * 9 - 4.5, Math.random() * 9 - 4.5, Math.random() * 9 - 4.5), home: d.home.clone(), at: null });
      }
    }
    mode = 'shards'; modeT0 = performance.now();
  }
  const clearShards = () => { for (const s of shards) { scene.remove(s.m); s.m.geometry.dispose(); } shards.length = 0; };

  function crash(onImpact) {
    if (calm()) { pose([1, 1]); for (const d of dice) d.mesh.material = wine; render(0); onImpact?.(); return; }
    roll([1, 1], 900, () => {
      for (const d of dice) { d.mesh.material = wine; }
      setTimeout(() => { breakDice(); onImpact?.(); }, 260);
    });
  }
  function repair(done) {
    if (mode !== 'shards') { roll([5, 4], 900, done); return; }
    for (const s of shards) s.at = s.m.position.clone();
    mode = 'repair'; modeT0 = performance.now(); onModeDone = () => { clearShards(); roll([5, 4], 900, done); };
  }
  function pose(values) {
    clearShards(); mode = 'idle';
    dice.forEach((d, i) => { d.anim = null; d.mesh.visible = true; d.mesh.material = paper; d.mesh.position.copy(d.home); d.mesh.quaternion.copy(finalQuat(values[i] ?? 1, 0.25 * (i + 1))); });
    render(0);
  }
  function reset() { clearShards(); mode = 'idle'; for (const d of dice) { d.anim = null; d.mesh.visible = true; d.mesh.material = paper; d.mesh.position.copy(d.home); } }

  function updateRoll(now) {
    let live = false;
    for (const d of dice) {
      const a = d.anim; if (!a) continue;
      const p = clamp01((now - a.t0) / a.dur);
      if (p < 1) live = true;
      const e = easeOut(p), bounce = Math.abs(Math.sin(p * Math.PI * M.roll.bounces)) * (1 - p) ** 1.6 * 1.3;
      d.mesh.position.set(a.fromPos.x + (d.home.x - a.fromPos.x) * e, d.home.y + (1 - e) * (a.fromPos.y - d.home.y) * 0.4 + bounce, a.fromPos.z + (d.home.z - a.fromPos.z) * e);
      d.mesh.quaternion.copy(a.qEnd).multiply(new THREE.Quaternion().setFromAxisAngle(a.axis, a.spin * (1 - e) ** 1.4));
      if (p >= 1) d.anim = null;
    }
    if (!live && mode === 'rolling') { mode = 'idle'; const cb = doneCb; doneCb = null; cb?.(); }
  }
  function updateShards(dt, now) {
    if (mode === 'shards') {
      for (const s of shards) {
        s.v.y -= M.shatter.gravity * dt; s.m.position.addScaledVector(s.v, dt);
        s.m.rotation.x += s.w.x * dt; s.m.rotation.y += s.w.y * dt; s.m.rotation.z += s.w.z * dt;
        if (s.m.position.y < -0.38) { s.m.position.y = -0.38; s.v.y *= -0.3; s.v.x *= 0.82; s.v.z *= 0.82; s.w.multiplyScalar(0.8); }
      }
    } else if (mode === 'repair') {
      const p = clamp01((now - modeT0) / M.repair.ms), e = p * p * (3 - 2 * p);
      for (const s of shards) { s.m.position.lerpVectors(s.at, s.home, e); s.m.scale.setScalar(1 - e * 0.7); }
      if (p >= 1) { const cb = onModeDone; onModeDone = null; cb?.(); }
    }
  }

  function render(t) {
    lamp.intensity = 90 + Math.sin(t * 3.1) * 3 + Math.sin(t * 7.7) * 1.5;
    motes.rotation.y = t * 0.02; motes.position.y = Math.sin(t * 0.3) * 0.12;
    if (opt.ship) { const p = clamp01(t / 6); cam.position.set(camBase.x, camBase.y - p * 1.1, camBase.z - p * 1.5); cam.lookAt(0, -0.2, 0); }
    renderer.render(scene, cam);
  }
  function frame(now) {
    if (!active) return;
    raf = requestAnimationFrame(frame);
    const settled = !opt.ship && (mode === 'idle' || (mode === 'shards' && now - modeT0 > M.shatter.ms));
    if (document.hidden || now - last < (settled ? M.scene.idleMs : M.scene.frameMs)) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    updateRoll(now); updateShards(dt, now); render((now - t0) / 1000);
  }
  function setActive(on) {
    if (on === active) return;
    active = on; cancelAnimationFrame(raf);
    if (on) { last = performance.now(); if (!calm()) raf = requestAnimationFrame(frame); else render(0); }
    else if (opt.ship) t0 = performance.now();
  }
  render(0);
  return { setActive, roll, crash, repair, pose, reset, time: () => (performance.now() - t0) / 1000, restart: () => { t0 = performance.now(); } };
}
