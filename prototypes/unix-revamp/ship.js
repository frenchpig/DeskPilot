/* Escena de Ship it: vuelo de cámara fsn sobre el repositorio (campo de pedestales con cables luminosos y paquetes) y despegue del cubo SGI de plástico desde la plataforma central. Se controla con start/go/stop; el tiempo de la escena lo lleva el propio módulo. */
import * as THREE from 'three';
import { calm, motion as M } from './motion.config.js';

const SKY = 0x060b1c;

/**
 * Crea la escena en `canvas`.
 * @param {HTMLCanvasElement} canvas Lienzo a pantalla completa del overlay.
 * @returns {{start: () => void, go: () => void, stop: () => void}} Control de la escena.
 */
export function createShip(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setClearColor(SKY);
  const scene = new THREE.Scene(); scene.fog = new THREE.Fog(SKY, 30, 95);
  const cam = new THREE.PerspectiveCamera(46, 1, 0.1, 400);
  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x1a2a4a, 1.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(-12, 26, 10); scene.add(sun);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x0a1330, roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; scene.add(ground);

  /* campo de pedestales del repositorio */
  const N = 9, STEP = 9, slabs = new THREE.InstancedMesh(new THREE.BoxGeometry(6, 0.4, 6), new THREE.MeshStandardMaterial({ color: 0x5b6f9c, roughness: 0.45 }), N * N);
  const blocks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x8fb4ff, roughness: 0.4, emissive: 0x16336b, emissiveIntensity: 0.6 }), N * N * 5);
  const m = new THREE.Matrix4(); let b = 0, seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = (i - (N - 1) / 2) * STEP, z = (j - (N - 1) / 2) * STEP;
    if (i === (N - 1) / 2 && j === (N - 1) / 2) { m.makeTranslation(x, 0.2, z); slabs.setMatrixAt(i * N + j, m); continue; }
    m.makeTranslation(x, 0.2, z); slabs.setMatrixAt(i * N + j, m);
    const cnt = 1 + Math.floor(rnd() * 4);
    for (let k = 0; k < cnt; k++) { const h = 0.6 + rnd() * 3.6; m.makeScale(1.1, h, 1.1); m.setPosition(x - 1.8 + (k % 3) * 1.8, 0.4 + h / 2, z - 1.2 + Math.floor(k / 3) * 1.8); blocks.setMatrixAt(b++, m); }
  }
  blocks.count = b; scene.add(slabs, blocks);

  /* cables luminosos entre pedestales y paquetes que viajan por ellos */
  const pts = [];
  for (let i = 0; i < N; i++) { const o = (i - (N - 1) / 2) * STEP; pts.push(o, 0.08, -(N * STEP) / 2, o, 0.08, (N * STEP) / 2, -(N * STEP) / 2, 0.08, o, (N * STEP) / 2, 0.08, o); }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  scene.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0x3fa9ff })));
  const PK = 90, pk = new THREE.BufferGeometry(), pos = new Float32Array(PK * 3), meta = Array.from({ length: PK }, () => ({ lane: Math.floor(rnd() * N), dir: rnd() > 0.5 ? 1 : -1, ax: rnd() > 0.5, t: rnd(), v: 0.05 + rnd() * 0.08 }));
  pk.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(pk, new THREE.PointsMaterial({ color: 0xe8f4ff, size: 0.7, sizeAttenuation: true })));

  /* plataforma y cubo SGI */
  const pad = new THREE.Mesh(new THREE.BoxGeometry(8, 0.9, 8), new THREE.MeshStandardMaterial({ color: 0x7d8aa6, roughness: 0.4 })); pad.position.y = 0.45; scene.add(pad);
  const cube = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.2, 3.2), new THREE.MeshPhysicalMaterial({ color: 0x6f8bd6, emissive: 0x16295c, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 }));
  const padLight = new THREE.PointLight(0xcfe0ff, 900, 60); padLight.position.set(8, 9, 10); scene.add(padLight);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(body.geometry), new THREE.LineBasicMaterial({ color: 0xf1f4f9 }));
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.12), new THREE.MeshBasicMaterial({ color: 0x7be89a })); led.position.set(0.9, -1.1, 1.62);
  cube.add(body, edges, led); cube.position.set(0, 2.5, 0); cube.rotation.y = Math.PI / 4; scene.add(cube);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(1.2, 4.5, 14), new THREE.MeshBasicMaterial({ color: 0xffb04a, transparent: true, opacity: 0.9 })); flame.rotation.x = Math.PI; flame.visible = false; scene.add(flame);
  const core = new THREE.Mesh(new THREE.ConeGeometry(0.65, 3.2, 12), new THREE.MeshBasicMaterial({ color: 0xfff1c9 })); core.rotation.x = Math.PI; core.visible = false; scene.add(core);

  /* estrellas lejanas, visibles al ascender */
  const sp = new Float32Array(600 * 3); for (let i = 0; i < 600; i++) { sp[i * 3] = (rnd() - 0.5) * 300; sp[i * 3 + 1] = 40 + rnd() * 180; sp[i * 3 + 2] = (rnd() - 0.5) * 300; }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfe0ff, size: 0.9, fog: false })));

  const camTarget = new THREE.Vector3();
  let t0 = 0, tGo = -1, raf = 0, running = false;
  const GO_AT = M.ship.count[3];

  function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
  new ResizeObserver(resize).observe(canvas);

  /** Cámara: vuelo en espiral que baja hacia la plataforma y, tras el despegue, sigue al cubo hacia arriba. */
  function place(t, still) {
    const lift = tGo < 0 ? 0 : t - tGo, cubeY = tGo < 0 ? 2.5 : 2.5 + lift * lift * 1.4;
    cube.position.y = cubeY;
    cube.rotation.y = Math.PI / 4 + (tGo < 0 ? 0 : lift * 0.9);
    flame.visible = core.visible = tGo >= 0 && lift < M.ship.end;
    if (flame.visible) { const f = 1 + Math.sin(t * 40) * 0.12; flame.position.set(0, cubeY - 3.8, 0); flame.scale.set(f, 1 + Math.min(lift, 3) * 0.12, f); core.position.set(0, cubeY - 3, 0); }
    if (tGo < 0) {
      const u = Math.min(t / GO_AT, 1), a = u * 2.2 - 0.6, r = 46 - u * 24, y = 20 - u * 12;
      cam.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
      camTarget.set(0, 2 + u * 2, 0);
    } else {
      const a = 1.6 + lift * 0.18, r = 22 + lift * 2.4, y = 8 + cubeY * 0.55;
      cam.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
      camTarget.set(0, cubeY - 2, 0);
    }
    cam.lookAt(camTarget);
    if (!still) for (let i = 0; i < PK; i++) {
      const p = meta[i], len = N * STEP, s = ((p.t + t * p.v * p.dir) % 1 + 1) % 1, lane = (p.lane - (N - 1) / 2) * STEP, along = (s - 0.5) * len;
      pos[i * 3] = p.ax ? lane : along; pos[i * 3 + 1] = 0.3; pos[i * 3 + 2] = p.ax ? along : lane;
    }
    pk.attributes.position.needsUpdate = true;
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    place((now - t0) / 1000, false);
    renderer.render(scene, cam);
  }

  return {
    start() {
      resize(); running = true; tGo = -1; t0 = performance.now(); cancelAnimationFrame(raf);
      if (calm()) { tGo = 0; place(2.6, true); renderer.render(scene, cam); running = false; return; }
      raf = requestAnimationFrame(frame);
    },
    go() { if (running) tGo = (performance.now() - t0) / 1000; },
    stop() { running = false; cancelAnimationFrame(raf); },
  };
}
