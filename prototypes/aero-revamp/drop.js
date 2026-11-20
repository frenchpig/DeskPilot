/* Mascota Gota de la piel Aero (three.js) y escena de error: la gota revienta en esquirlas de vidrio y gotas, y se rearma al reintentar. */
import * as THREE from 'three';
import { skyEnv, glassMaterial, fresnelMaterial } from './glass.js';
import { createDrop } from './mascot.js';
import { calm } from './motion.config.js';

/** Crea renderer, cámara, luces y entorno sobre un canvas existente. */
export function makeStage(canvas, { fov = 28, z = 8, y = 0.45 } = {}) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  r.setPixelRatio(1); r.setSize(canvas.width, canvas.height, false);
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05; r.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene(), env = skyEnv(r); scene.environment = env;
  const camera = new THREE.PerspectiveCamera(fov, canvas.width / canvas.height, 0.1, 100); camera.position.set(0, y, z); camera.lookAt(0, y * 0.5, 0);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9fdc84, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(-3, 5, 4); scene.add(sun);
  return { r, scene, camera, env };
}

/**
 * Mascota viva sobre un canvas: gota (o pompa) de cristal que reacciona al estado.
 * Renderiza a ~30 fps solo cuando el canvas es visible; en movimiento reducido, un fotograma por cambio de estado.
 */
export function mascotLoop(canvas, getMood, getKind, getLevel, { scale = 1, big = false } = {}) {
  const { r, scene, camera, env } = makeStage(canvas, big ? { fov: 30, z: 9.2, y: 0.9 } : { fov: 30, z: 8.6, y: 0.6 });
  const drop = createDrop(env, { big }); drop.group.scale.setScalar(scale); drop.group.position.y = big ? -0.2 : -0.35; scene.add(drop.group);
  let last = 0, lastMood = '', lastKind = '', poked = false;
  const t0 = performance.now();
  /* mirada al cursor: se mide el lienzo solo cuando se mueve el puntero */
  addEventListener('pointermove', (e) => {
    if (!canvas.offsetParent || getLevel() === 'none' || calm()) return;
    const b = canvas.getBoundingClientRect(), x = (e.clientX - (b.left + b.width / 2)) / 260, y = -(e.clientY - (b.top + b.height * 0.45)) / 260;
    drop.look(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)));
  }, { passive: true });
  canvas.addEventListener('pointerenter', () => drop.hover(true));
  canvas.addEventListener('pointerleave', () => drop.hover(false));
  canvas.addEventListener('pointerdown', () => { poked = true; drop.poke(); });
  const frame = (now) => {
    requestAnimationFrame(frame);
    if (!canvas.offsetParent || now - last < 33) return;
    last = now;
    const mood = getMood(), kind = getKind(), still = getLevel() === 'none' || calm();
    if (still && mood === lastMood && kind === lastKind && !poked) return;
    poked = false;
    if (mood !== lastMood) { drop.setMood(mood); lastMood = mood; }
    if (kind !== lastKind) { drop.setShape(kind); lastKind = kind; }
    drop.tick((now - t0) / 1000, still);
    r.render(scene, camera);
  };
  requestAnimationFrame(frame);
}

/** Escena de error: la gota roja se agita y al `crash()` estalla en esquirlas y gotas que caen a un charco; `repair()` las reúne. */
export function createErrorScene(canvas) {
  const { r, scene, camera, env } = makeStage(canvas, { fov: 30, z: 8.4, y: 0.7 });
  const drop = createDrop(env, { extras: false }); drop.setMood('error'); scene.add(drop.group);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(2.6, 40), new THREE.MeshBasicMaterial({ color: 0x9fe0ff, transparent: true, opacity: 0.0, depthWrite: false }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -1.18; ground.scale.setScalar(0.2); scene.add(ground);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(3.1, 40), new THREE.MeshBasicMaterial({ color: 0x86d65a, transparent: true, opacity: 0.55 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.2; scene.add(floor);

  const shardGeo = new THREE.TetrahedronGeometry(0.28);
  const shardMat = glassMaterial(env, 0xbfeaff, 0.62);
  const shards = Array.from({ length: 30 }, () => {
    const m = new THREE.Mesh(shardGeo, shardMat); const rim = new THREE.Mesh(shardGeo, fresnelMaterial(0xffffff, 1.6, 0.9)); m.add(rim);
    const a = Math.random() * Math.PI * 2, h = Math.random() * 1.8 - 0.6, rr = 0.9;
    m.userData = { home: new THREE.Vector3(Math.cos(a) * rr, h, Math.sin(a) * rr), v: new THREE.Vector3(Math.cos(a) * (1.4 + Math.random() * 2), 2 + Math.random() * 3, Math.sin(a) * (1.2 + Math.random() * 2)), spin: new THREE.Vector3(Math.random() * 8 - 4, Math.random() * 8 - 4, Math.random() * 8 - 4), rest: new THREE.Vector3(), restRot: new THREE.Euler(), s: 0.6 + Math.random() * 1.2 };
    m.scale.setScalar(m.userData.s); m.visible = false; scene.add(m); return m;
  });
  const dropMat = new THREE.MeshPhysicalMaterial({ color: 0x35b6f2, transparent: true, opacity: 0.9, roughness: 0.1, clearcoat: 1, envMap: env });
  const drops = Array.from({ length: 36 }, () => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.07 + Math.random() * 0.09, 10, 8), dropMat);
    const a = Math.random() * Math.PI * 2;
    m.userData = { v: new THREE.Vector3(Math.cos(a) * (1 + Math.random() * 3), 1.5 + Math.random() * 4, Math.sin(a) * (1 + Math.random() * 3)), rest: new THREE.Vector3() };
    m.visible = false; scene.add(m); return m;
  });

  let phase = 'idle', t0 = 0, active = false, raf = 0;
  const G = 9.5, FLOOR = -1.1, easeOutBack = (x) => 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2);
  const step = (now) => {
    raf = requestAnimationFrame(step);
    if (!canvas.offsetParent) return;
    const t = (now - t0) / 1000, still = calm();
    if (phase === 'idle') { drop.tick(now / 1000, still); }
    else if (phase === 'burst') {
      const tt = still ? 3 : Math.min(t, 3);
      for (const m of [...shards, ...drops]) {
        const u = m.userData, home = u.home ?? new THREE.Vector3(0, 0.2, 0);
        const p = home.clone().addScaledVector(u.v, tt); p.y = home.y + u.v.y * tt - 0.5 * G * tt * tt;
        if (p.y < FLOOR + (m.isMesh && u.home ? 0.12 : 0.06)) { p.y = FLOOR + (u.home ? 0.12 : 0.06); u.rest.copy(p); }
        else if (u.home) { m.rotation.set(u.spin.x * tt, u.spin.y * tt, u.spin.z * tt); u.restRot.copy(m.rotation); }
        m.position.copy(p);
      }
      ground.material.opacity = Math.min(0.5, tt * 0.8); ground.scale.setScalar(0.2 + Math.min(1, tt / 1.4) * 0.8);
    } else if (phase === 'rebuild') {
      const x = still ? 1 : Math.min(1, t / 1.3), e = easeOutBack(x);
      for (const m of [...shards, ...drops]) {
        const u = m.userData, home = u.home ?? new THREE.Vector3(0, 0.2, 0), from = u.rest.lengthSq() ? u.rest : m.position;
        m.position.lerpVectors(from, home, Math.min(1, e)); m.scale.setScalar((u.s ?? 1) * (1 - x * 0.9));
      }
      ground.material.opacity = 0.5 * (1 - x);
      if (x >= 1) { for (const m of [...shards, ...drops]) m.visible = false; drop.group.visible = true; drop.setMood('running'); phase = 'whole'; t0 = now; }
    } else if (phase === 'whole') {
      const x = Math.min(1, t / 0.7); drop.group.scale.setScalar(easeOutBack(x)); drop.tick(now / 1000, still);
    }
    r.render(scene, camera);
  };
  return {
    /** Activa o pausa el render según el estado global. */
    setActive(on) {
      if (on === active) return; active = on; cancelAnimationFrame(raf);
      if (on) { phase = 'idle'; drop.setMood('error'); drop.group.visible = true; drop.group.scale.setScalar(1); for (const m of [...shards, ...drops]) m.visible = false; ground.material.opacity = 0; raf = requestAnimationFrame(step); }
    },
    /** La gota estalla en esquirlas y gotas. */
    crash() {
      if (!active) return; phase = 'burst'; t0 = performance.now(); drop.group.visible = false;
      for (const m of shards) { m.visible = true; m.scale.setScalar(m.userData.s); m.userData.rest.set(0, 0, 0); }
      for (const m of drops) { m.visible = true; m.scale.setScalar(1); m.userData.rest.set(0, 0, 0); }
    },
    /** Las esquirlas vuelven a su sitio y la gota se rearma. */
    repair() { if (phase !== 'burst') return; phase = 'rebuild'; t0 = performance.now(); },
  };
}
