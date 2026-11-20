/* Escenas 3D de la piel Manivela, siempre pasadas por el tramado de dos tintas: el engranaje del error (se atasca y suelta dientes) y el lanzamiento de Ship it (un juguete de cuerda). */
import * as THREE from 'three';
import { createDither } from './dither.js';
import { calm, motion as M } from './motion.config.js';

const gray = (v) => new THREE.MeshLambertMaterial({ color: new THREE.Color(v, v, v) });
const BLACK = () => new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide });
const lit = (scene) => {
  scene.background = new THREE.Color(0xffffff);
  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const d = new THREE.DirectionalLight(0xffffff, 1.5); d.position.set(-2.2, 3.4, 4); scene.add(d);
};

/** Añade a `mesh` un contorno de tinta (casco invertido ligeramente mayor). */
function outlined(mesh, grow = 1.07) {
  const o = new THREE.Mesh(mesh.geometry, BLACK()); o.scale.setScalar(grow); mesh.add(o); return mesh;
}

/** Bucle a `fps` fijos que solo corre mientras `on()` devuelva true. */
function loop(on, step, fps) {
  let raf = 0, last = 0;
  const tick = (now) => {
    raf = 0;
    if (!on()) return;
    raf = requestAnimationFrame(tick);
    if (document.hidden || now - last < 1000 / fps) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now; step(dt);
  };
  return { wake() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } } };
}

/* ───────────────────────── error: engranaje que se atasca ───────────────────────── */

/**
 * Engranaje 3D con dientes sueltos: gira, se atasca con una sacudida y suelta los dientes; `repair` los devuelve.
 * @param {HTMLCanvasElement} canvas Lienzo de 176x136 píxeles lógicos.
 * @returns {{setActive:(on:boolean)=>void, crash:()=>void, repair:()=>void}} Control de la escena.
 */
export function createErrorScene(canvas) {
  const W = 176, H = 136, scene = new THREE.Scene(); lit(scene);
  const cam = new THREE.PerspectiveCamera(34, W / H, 0.1, 50); cam.position.set(0, 0.4, 7.2); cam.lookAt(0, 0, 0);
  const gear = new THREE.Group(); scene.add(gear);
  const core = outlined(new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.7, 28).rotateX(Math.PI / 2), gray(0.62)), 1.05);
  const hub = outlined(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.9, 16).rotateX(Math.PI / 2), gray(0.12)), 1.12);
  gear.add(core, hub);
  const teeth = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2, m = outlined(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.7), gray(0.7)), 1.1);
    const home = { x: Math.cos(a) * 1.62, y: Math.sin(a) * 1.62, r: a - Math.PI / 2 };
    m.userData = { home, v: new THREE.Vector3(), spin: 0, fly: 0 }; m.position.set(home.x, home.y, 0); m.rotation.z = home.r; gear.add(m); return m;
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.2), gray(0.2)); floor.position.set(0, -2.35, -0.4); scene.add(floor);
  const d = createDither(canvas, { w: W, h: H, scene, camera: cam });

  let active = false, state = 'run', spin = 0, tilt = 0, t = 0;
  const l = loop(() => active, (dt) => {
    t += dt;
    if (state === 'run') { spin += dt * 1.6; gear.rotation.z = spin; gear.rotation.x = Math.sin(t * 0.8) * 0.12; }
    else if (state === 'crashed') {
      gear.rotation.z += Math.sin(t * 40) * 0.01 * Math.max(0, 1 - tilt); gear.rotation.x = 0.35 * Math.min(1, tilt += dt * 3);
      for (const m of teeth) { const u = m.userData; if (!u.fly) continue; u.v.y -= 9 * dt; m.position.addScaledVector(u.v, dt); m.rotation.z += u.spin * dt; if (m.position.y < -2.1) { m.position.y = -2.1; u.v.set(0, 0, 0); u.spin = 0; } }
    } else if (state === 'repair') {
      let done = true;
      for (const m of teeth) { const u = m.userData; m.position.lerp(new THREE.Vector3(u.home.x, u.home.y, 0), Math.min(1, dt * 7)); m.rotation.z += (u.home.r - m.rotation.z) * Math.min(1, dt * 7); if (m.position.distanceTo(new THREE.Vector3(u.home.x, u.home.y, 0)) > 0.02) done = false; }
      gear.rotation.x *= 1 - Math.min(1, dt * 6); if (done) { state = 'run'; for (const m of teeth) m.userData.fly = 0; }
    }
    d.render();
  }, M.scene.fps);
  d.render();

  return {
    setActive(on) { active = on; if (on) l.wake(); },
    crash() {
      state = 'crashed'; tilt = 0;
      teeth.forEach((m, i) => { const u = m.userData; if (i % 2 === 0 || i === 5) { u.fly = 1; u.v.set(Math.cos(u.home.r + 1.57) * 2.4 + (Math.random() - 0.5) * 1.5, 2.6 + Math.random() * 2, 0); u.spin = (Math.random() - 0.5) * 12; } });
      if (calm()) { teeth.forEach((m) => { if (m.userData.fly) m.position.set(m.userData.home.x * 1.4, -2.1, 0); }); gear.rotation.x = 0.35; d.render(); }
      else l.wake();
    },
    repair() { state = 'repair'; active = true; l.wake(); if (calm()) { state = 'run'; teeth.forEach((m) => { m.position.set(m.userData.home.x, m.userData.home.y, 0); m.rotation.z = m.userData.home.r; m.userData.fly = 0; }); gear.rotation.x = 0; d.render(); } },
  };
}

/* ───────────────────────── Ship it: juguete de cuerda ───────────────────────── */

const LAUNCH = { release: 3, ramp: 4.5, land: 7.6, end: 8 };

/**
 * Juguete de cuerda 3D: se le da cuerda, rueda hasta una rampa, vuela dejando humo tramado y aterriza en la plataforma de producción.
 * @param {HTMLCanvasElement} canvas Lienzo de 360x221 píxeles lógicos.
 * @returns {{start:()=>void, stop:()=>void, time:()=>number}} Control; `time()` da los segundos desde el inicio.
 */
export function createLaunchScene(canvas) {
  const W = 360, H = 221, scene = new THREE.Scene(); lit(scene);
  const cam = new THREE.PerspectiveCamera(36, W / H, 0.1, 80);
  const table = outlined(new THREE.Mesh(new THREE.BoxGeometry(80, 0.6, 4), gray(0.85)), 1.01); table.position.set(14, -0.3, 0); scene.add(table);
  const ramp = outlined(new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.25, 2.2), gray(0.35)), 1.04); ramp.position.set(3.4, 0.35, 0); ramp.rotation.z = 0.32; scene.add(ramp);
  const pad = outlined(new THREE.Mesh(new THREE.BoxGeometry(5, 0.5, 3), gray(0.35)), 1.04); pad.position.set(19.5, 0.0, 0); scene.add(pad);
  const flagPole = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 0.08), gray(0.1)); flagPole.position.set(21.4, 1.4, 0); scene.add(flagPole);
  const flag = outlined(new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.7, 0.05), gray(0.06)), 1.12); flag.position.set(21.95, 2.3, 0); flag.scale.y = 0.001; scene.add(flag);
  for (let i = 0; i < 9; i++) { const c = new THREE.Mesh(new THREE.SphereGeometry(1 + (i % 3) * 0.5, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 0.8, 0.8) })); c.position.set(-4 + i * 5.4, 6.5 + (i % 4) * 1.1, -9); c.scale.set(2.1, 0.7, 0.7); scene.add(c); }

  const toy = new THREE.Group(); scene.add(toy);
  const body = outlined(new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 1.0), gray(0.78)), 1.06); body.position.y = 0.95; toy.add(body);
  const head = outlined(new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.7, 0.8), gray(0.9)), 1.08); head.position.set(0.7, 1.65, 0); toy.add(head);
  const eye = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.2), gray(0.02)); eye.position.set(1.02, 1.74, 0.34); toy.add(eye);
  const wheels = [0.42, -0.42].map((x) => { const w = outlined(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 14).rotateX(Math.PI / 2), gray(0.2)), 1.1); w.position.set(x, 0.4, 0.62); toy.add(w); const w2 = w.clone(); w2.position.z = -0.62; toy.add(w2); return [w, w2]; }).flat();
  const key = new THREE.Group(); key.position.set(-0.78, 1.1, 0); toy.add(key);
  const stem = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.1), gray(0.1)); stem.position.x = -0.25; key.add(stem);
  const bow = outlined(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.18), gray(0.55)), 1.12); bow.position.x = -0.55; key.add(bow);
  const puffs = Array.from({ length: 22 }, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.55, 0.55) })); m.visible = false; m.userData = { age: 9 }; scene.add(m); return m; });

  const d = createDither(canvas, { w: W, h: H, scene, camera: cam });
  let on = false, T = 0, puffAt = 0, camX = -2;

  /** Posición y giro del juguete en el instante `t`. */
  function pose(t) {
    if (t < LAUNCH.release) return { x: -3, y: 0, rz: 0, run: 0 };
    if (t < LAUNCH.ramp) { const u = t - LAUNCH.release, x = -3 + 0.5 * 5.3 * u * u; return { x, y: x > 2.5 ? (x - 2.5) * 0.3 : 0, rz: x > 2.5 ? 0.3 : 0, run: 1 }; }
    const u = Math.min(t, LAUNCH.land) - LAUNCH.ramp, x0 = 3.5, y0 = 0.6;
    const x = Math.min(19, x0 + 4.6 * u * 1.15), y = u >= LAUNCH.land - LAUNCH.ramp ? 0.5 : y0 + 5.2 * u - 3.4 * u * u, fly = u < LAUNCH.land - LAUNCH.ramp;
    return { x, y: Math.max(0.5, y), rz: fly ? 0.3 - u * 0.9 : 0, run: fly ? 2 : 0 };
  }

  function frame(t, dt) {
    const p = pose(t);
    toy.position.set(p.x, p.y, 0); toy.rotation.z = p.rz;
    const shake = t < LAUNCH.release ? Math.sin(t * 60) * 0.015 * Math.min(1, t / 2) : 0; toy.position.y += shake;
    key.rotation.x = t < LAUNCH.release ? -t * (6 + t * 3) : -t * 18;
    for (const w of wheels) w.rotation.z -= p.run ? 0.35 : 0;
    flag.scale.y = Math.min(1, Math.max(0.001, (t - LAUNCH.land) * 1.4));
    camX += (Math.max(-2, Math.min(p.x, 16)) - camX) * Math.min(1, dt * 4);
    cam.position.set(camX + 1.6, 2.2, t > LAUNCH.ramp ? 8.6 : 6.8); cam.lookAt(camX + 2, 1.5, 0);
    if (p.run && t - puffAt > 0.09) { puffAt = t; const m = puffs.find((q) => q.userData.age > 1); if (m) { m.userData.age = 0; m.position.set(p.x - 1, p.y + 0.7, 0.2); m.visible = true; } }
    for (const m of puffs) { const u = m.userData; u.age += dt; if (u.age > 1) { m.visible = false; continue; } m.position.y += dt * 0.9; m.scale.setScalar(0.4 + u.age * 1.6); }
    d.render();
  }

  const l = loop(() => on, (dt) => { T += dt; frame(T, dt); if (T > LAUNCH.end + 6) on = false; }, M.scene.fps);
  frame(0, 0);
  return {
    start() { T = 0; puffAt = 0; camX = -2; for (const m of puffs) m.userData.age = 9; if (calm()) { T = LAUNCH.end; frame(T, 1); return; } on = true; l.wake(); },
    stop() { on = false; },
    time: () => T,
  };
}
