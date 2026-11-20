/* Ciudad isométrica del Consejo en three.js (cámara ortográfica, baja resolución a propósito): crece con el trabajo, se incendia con los errores, se reconstruye al reintentar y celebra la inauguración del Ship it con cinta, fuegos artificiales y un globo. El lienzo es la única zona que anima por GPU; el resto de la interfaz solo usa transform y opacity. */
import * as THREE from 'three';
import { calm } from './motion.config.js';

const N = 10;
const HALF = (N - 1) / 2;
const SKY = { trabajando: 0x8fc1e3, permiso: 0xe0a56a, vacio: 0x1a2147, error: 0x6a3f3a };
const LIGHT = { trabajando: [0xffffff, 0.75, 0.85], permiso: [0xffd9a0, 0.7, 0.7], vacio: [0x8a9cff, 0.55, 0.3], error: [0xff9a80, 0.6, 0.6] };
const ZONES = [0xe8d9a8, 0x6aa7e0, 0xe0b73c, 0xd7e6ef];
const FIREWORKS = [3.3, 4.0, 4.7, 5.4, 6.2, 7.0];
const rnd = (a, b) => a + Math.random() * (b - a);
const isRoad = (i, j) => i === 5 || j === 4;
const isWater = (i, j) => i <= 1 && j <= 2;

/**
 * Crea la ciudad dentro de `canvas`.
 * @param {HTMLCanvasElement} canvas Lienzo destino.
 * @param {{w: number, h: number, inaug?: boolean}} opt Resolución interna y modo inauguración (todo construido, de noche).
 * @returns {{setState: (st: string) => void, start: () => void, stop: () => void, time: () => number, dispose: () => void}} Control de la escena.
 */
export function createCity(canvas, { w, h, inaug = false }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setPixelRatio(1); renderer.setSize(w, h, false);
  const scene = new THREE.Scene();
  const view = inaug ? 5.9 : 6.2, aspect = w / h;
  const cam = new THREE.OrthographicCamera(-view * aspect, view * aspect, view, -view, 0.1, 80);
  const camBase = new THREE.Vector3(12, 12, 12);
  cam.position.copy(camBase); cam.lookAt(0, inaug ? 1.2 : 0.4, 0);
  const amb = new THREE.AmbientLight(0xffffff, 0.75), sun = new THREE.DirectionalLight(0xffffff, 0.85);
  sun.position.set(6, 12, 4); scene.add(amb, sun);
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = (c, extra = {}) => new THREE.MeshLambertMaterial({ color: c, ...extra });

  const world = new THREE.Group(); scene.add(world);
  const slots = [], fires = [], cars = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = i - HALF, z = j - HALF, water = isWater(i, j), road = isRoad(i, j);
    const th = water ? 0.15 : road ? 0.3 : 0.34 + ((i * 7 + j * 3) % 5) * 0.03;
    const tile = new THREE.Mesh(geo, mat(water ? 0x3f8fd4 : road ? 0x4a4d52 : [0x3e9a5b, 0x378c52, 0x44a362][(i + j) % 3]));
    tile.scale.set(1, th, 1); tile.position.set(x, th / 2 - 0.1, z); world.add(tile);
    if (!water && !road && (i + j) % 7 !== 3) slots.push({ x, z, top: th - 0.1, zone: ZONES[(i * 3 + j * 5) % 4], hgt: rnd(0.5, 2.3), s: 0, t: 0, burnt: false, at: 0 });
  }
  for (const b of slots) {
    b.body = new THREE.Mesh(geo, mat(b.zone)); b.roof = new THREE.Mesh(geo, mat(0x7a5a4a));
    b.body.add(b.roof); world.add(b.body); place(b);
  }
  const order = slots.map((_, i) => i).sort(() => Math.random() - 0.5);
  let built = 0;

  /** Sitúa y escala el edificio según su escala actual `s`. */
  function place(b) {
    const hh = Math.max(0.001, b.hgt * b.s);
    b.body.scale.set(0.72, hh, 0.72); b.body.position.set(b.x, b.top + hh / 2, b.z);
    b.body.visible = b.s > 0.01; b.roof.scale.set(1.12, 0.12 / hh, 1.12); b.roof.position.y = 0.5;
  }
  const grow = (n = 1) => { for (let q = 0; q < n && built < order.length; q++) slots[order[built++]].t = 1; };
  grow(inaug ? order.length : Math.round(slots.length * 0.55));

  const car = new THREE.BoxGeometry(0.22, 0.12, 0.12);
  for (let q = 0; q < 6; q++) { const m = new THREE.Mesh(car, mat([0xff5a4a, 0xffd23f, 0xffffff][q % 3])); world.add(m); cars.push({ m, axis: q % 2, p: rnd(-HALF, HALF), v: (q % 2 ? 1 : -1) * rnd(0.8, 1.4) }); }
  const flameGeo = new THREE.ConeGeometry(0.28, 0.9, 5), flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a1f }), flameMat2 = new THREE.MeshBasicMaterial({ color: 0xffe14a });
  const smokeMat = new THREE.MeshBasicMaterial({ color: 0x2c2a2e, transparent: true, opacity: 0.7 });

  /* Inauguración: cinta, fuegos artificiales y globo */
  const ribbon = [], bursts = [];
  let balloon = null;
  if (inaug) {
    const post = new THREE.BoxGeometry(0.1, 1, 0.1);
    for (const dx of [-0.46, 0.46]) { const p = new THREE.Mesh(post, mat(0xffffff)); p.position.set(0.5 + dx, 0.5, HALF + 0.2); world.add(p); }
    for (const dx of [-0.23, 0.23]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.04), new THREE.MeshBasicMaterial({ color: 0xd8261c })); r.position.set(0.5 + dx, 0.85, HALF + 0.2); world.add(r); ribbon.push(r); }
    balloon = new THREE.Group();
    const env = new THREE.Mesh(new THREE.SphereGeometry(0.8, 10, 8), new THREE.MeshLambertMaterial({ color: 0xff8a1f, emissive: 0x552200 }));
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.22, 10, 1, true), new THREE.MeshLambertMaterial({ color: 0xfff1c9, side: THREE.DoubleSide }));
    const basket = new THREE.Mesh(geo, mat(0x7a5a4a)); basket.scale.set(0.34, 0.26, 0.34); basket.position.y = -1.25;
    env.position.y = 0; balloon.add(env, band, basket); balloon.position.set(-3.8, 1, 3.2); balloon.visible = false; scene.add(balloon);
  }
  const FW_COLORS = [0xffd23f, 0xff5a4a, 0x7dff6a, 0x8ad4ff, 0xffffff, 0xff9ad2];
  /** Crea una explosión de partículas en `pos`. */
  function burst(pos, color) {
    const n = 54, g = new THREE.BufferGeometry(), arr = new Float32Array(n * 3), vel = [];
    for (let q = 0; q < n; q++) {
      arr.set([pos.x, pos.y, pos.z], q * 3);
      const a = Math.random() * Math.PI * 2, e = Math.acos(rnd(-1, 1)), sp = rnd(1.6, 3.2);
      vel.push(new THREE.Vector3(Math.sin(e) * Math.cos(a) * sp, Math.cos(e) * sp, Math.sin(e) * Math.sin(a) * sp));
    }
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color, size: 0.8, sizeAttenuation: true, transparent: true }));
    scene.add(pts); bursts.push({ pts, vel, age: 0 });
  }

  function ignite() {
    const live = slots.filter((b) => b.t === 1 && b.s > 0.6).sort(() => Math.random() - 0.5).slice(0, 5);
    for (const b of live) {
      b.burnt = true; b.body.material.color.set(0x2a2220);
      const f1 = new THREE.Mesh(flameGeo, flameMat), f2 = new THREE.Mesh(flameGeo, flameMat2), sm = new THREE.Mesh(geo, smokeMat);
      f2.scale.setScalar(0.55); sm.scale.setScalar(0.35); world.add(f1, f2, sm); fires.push({ b, f1, f2, sm, ph: rnd(0, 6) });
    }
  }
  function extinguish(now) {
    for (const f of fires) { world.remove(f.f1, f.f2, f.sm); f.b.t = 0; f.b.at = now + 0.4 + Math.random() * 0.9; }
    fires.length = 0;
  }

  let state = 'trabajando', t0 = 0, running = false, raf = 0, last = 0, tgrow = 0, quakeAt = -9, shipT = 0;
  const reactToState = () => {
    renderer.setClearColor(inaug ? SKY.vacio : SKY[state]);
    const [c, ai, si] = inaug ? LIGHT.vacio : LIGHT[state];
    amb.color.set(c); amb.intensity = ai; sun.intensity = si; sun.color.set(c);
    const glow = state === 'vacio' || inaug;
    for (const b of slots) b.body.material.emissive.set(glow && !b.burnt ? 0x5a4a1a : 0x000000);
  };
  reactToState();

  /** Avanza la simulación `dt` segundos con el reloj `now`. */
  function update(dt, now) {
    if (state === 'trabajando' && !inaug && now - tgrow > 2.6) { tgrow = now; grow(); }
    for (const b of slots) {
      if (b.t === 0 && b.at && now >= b.at && b.burnt) { b.burnt = false; b.body.material.color.set(b.zone); b.t = 1; b.at = 0; }
      const d = b.t - b.s; b.s += Math.abs(d) < 0.004 ? d : d * Math.min(1, dt * 3.2); place(b);
    }
    for (const c of cars) {
      const sp = state === 'trabajando' || inaug ? 1 : state === 'error' ? 0 : 0.35;
      c.p += c.v * dt * sp; if (c.p > HALF + 0.6) c.p = -HALF - 0.6; if (c.p < -HALF - 0.6) c.p = HALF + 0.6;
      c.axis ? c.m.position.set(5 - HALF + 0.12, 0.28, c.p) : c.m.position.set(c.p, 0.28, 4 - HALF - 0.12);
      c.m.rotation.y = c.axis ? 0 : Math.PI / 2; c.m.visible = state !== 'error' || sp > 0;
    }
    for (const f of fires) {
      const fl = 0.8 + 0.35 * Math.sin(now * 14 + f.ph), top = f.b.top + f.b.hgt * f.b.s;
      f.f1.position.set(f.b.x, top + 0.2, f.b.z); f.f1.scale.set(fl, fl * 1.1, fl);
      f.f2.position.set(f.b.x + 0.05, top + 0.1, f.b.z); f.f2.scale.setScalar(0.5 + 0.25 * Math.sin(now * 19 + f.ph));
      const k = (now * 0.6 + f.ph) % 1; f.sm.position.set(f.b.x + k * 0.5, top + 0.6 + k * 2.4, f.b.z - k * 0.3); f.sm.scale.setScalar(0.3 + k * 0.5);
    }
    cam.position.copy(camBase);
    if (state === 'error' && now - quakeAt < 1.3 && !inaug) { const a = (1 - (now - quakeAt) / 1.3) * 0.22; cam.position.x += Math.sin(now * 60) * a; cam.position.y += Math.cos(now * 73) * a; }
    if (inaug) updateShip(dt, now);
  }

  function updateShip(dt, now) {
    shipT = now;
    const fall = Math.max(0, shipT - 3.2);
    ribbon.forEach((r, i) => { const s = i ? 1 : -1; r.position.y = 0.85 - fall * fall * 1.4; r.rotation.z = s * Math.min(1.3, fall * 2.2); r.visible = r.position.y > -0.5; });
    FIREWORKS.forEach((t, i) => { if (shipT >= t && !bursts.some((b) => b.id === i)) { burst(new THREE.Vector3(rnd(-3.5, 3.5), rnd(3.5, 6), rnd(-3, 2)), FW_COLORS[i % FW_COLORS.length]); bursts[bursts.length - 1].id = i; } });
    for (const b of bursts) {
      b.age += dt; const p = b.pts.geometry.attributes.position;
      b.vel.forEach((v, q) => { v.y -= 2.6 * dt; p.setXYZ(q, p.getX(q) + v.x * dt, p.getY(q) + v.y * dt, p.getZ(q) + v.z * dt); });
      p.needsUpdate = true; b.pts.material.opacity = Math.max(0, 1 - b.age / 1.9);
    }
    if (balloon) { const r = Math.max(0, shipT - 3.6); balloon.visible = r > 0; balloon.position.set(3.6 - r * 0.7, 2.2 + r * 0.9, 3.6 - r * 0.2); balloon.rotation.z = Math.sin(r * 1.5) * 0.06; }
  }

  function frame(ts) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden || ts - last < 40) return;
    const dt = Math.min(0.1, (ts - last) / 1000); last = ts;
    update(dt, (ts - t0) / 1000); renderer.render(scene, cam);
  }
  /** Con movimiento reducido: asienta el estado de golpe y dibuja un único fotograma. */
  function still() {
    for (const b of slots) { b.s = b.t; place(b); }
    update(0.016, (performance.now() - t0) / 1000);
    if (inaug) updateShip(0.2, 3.4);
    renderer.render(scene, cam);
  }

  return {
    setState(st) {
      const prev = state; state = st; reactToState();
      const now = (performance.now() - t0) / 1000;
      if (st === 'error' && prev !== 'error') { ignite(); quakeAt = now; }
      if (prev === 'error' && st !== 'error') extinguish(now);
      if (st === 'trabajando') grow(2);
      if (calm()) { if (prev === 'error' && st !== 'error') for (const b of slots) if (b.burnt) { b.burnt = false; b.body.material.color.set(b.zone); b.t = 1; } still(); }
    },
    start() { t0 = performance.now(); shipT = 0; running = true; last = 0; cancelAnimationFrame(raf); if (calm()) { still(); return; } raf = requestAnimationFrame(frame); },
    stop() { running = false; cancelAnimationFrame(raf); },
    time: () => shipT,
    dispose() { running = false; cancelAnimationFrame(raf); renderer.dispose(); },
  };
}
