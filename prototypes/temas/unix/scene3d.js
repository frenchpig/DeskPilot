/*
 * Paisaje FSN en WebGL (three.js r170 fijado, solo se descarga en este tema y solo si hace falta).
 * Suelo cuadriculado oscuro; proyectos como losas, sesiones como torres azules unidas por cables; los subagentes
 * son bloques que crecen sobre la torre activa y la cámara vuela hacia ella. Etiquetas y marcas son DOM encima
 * del canvas (texto nítido y accesible). Un único renderer; `dispose()` libera geometrías, materiales y contexto.
 */
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
import { buildLayout, TOWER_H } from './geom.js';
import { shorten } from './flat.js';

const MAX_DPR = 2;
const MAX_SUBS = 8;
const CLEAR = 0x060b1c;
const BODY = 0x2a5fd6;
const BODY_ACTIVE = 0x3f7bff;
const BODY_ERROR = 0xd0344a;
const CAP = { idle: 0x7f95d0, busy: 0x45d0ff, waiting: 0xffb020, ended: 0x55e08f, interrupted: 0xff5a5a, starting: 0x7f95d0 };
const MOOD_ACCENT = { idle: 0x7fb2ff, running: 0x45d0ff, waiting: 0xffb020, ok: 0x55e08f, error: 0xff4d62 };
const MARK_TEXT = { waiting: '?', ok: '✓', error: '×' };
const CAM = { dist: 8.6, height: 6.6, azimuth: 0.32, drift: 0.16, intro: { dist: 30, height: 20 } };
const ERROR_OFFSETS = [[0, 0, 0, 0], [0.28, 0.06, 0.1, 0.32], [-0.5, -0.18, -0.2, -0.62]];

/** Crea un `Vector3` a partir de coordenadas de mundo. */
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

/**
 * Monta el paisaje dentro de `host` (un contenedor posicionado con tamaño propio).
 * @param {HTMLElement} host Contenedor del canvas y de la capa de etiquetas.
 * @param {{onLost:()=>void}} hooks `onLost` se llama si el navegador pierde el contexto WebGL.
 * @returns {{setModel, setMood, frame, resize, stats, dispose}} Controlador del paisaje.
 * @throws {Error} Si no se puede crear el contexto WebGL.
 */
export function createScene(host, hooks) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
  renderer.setClearColor(CLEAR, 1);
  const canvas = renderer.domElement;
  canvas.className = 'fsn__canvas';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);
  const labelLayer = host.querySelector('.fsn__labels');

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(CLEAR, 15, 38);
  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 80);
  scene.add(new THREE.HemisphereLight(0xb9ccff, 0x0a1230, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.position.set(-5, 9, 6);
  scene.add(sun);

  const disposables = [];
  const own = (o) => { disposables.push(o); return o; };
  const world = new THREE.Group();
  scene.add(world);
  const dynamic = new THREE.Group();
  scene.add(dynamic);

  /* Suelo: plano oscuro + dos rejillas (la roja solo se ve en `error`). */
  const floor = new THREE.Mesh(own(new THREE.PlaneGeometry(60, 60)), own(new THREE.MeshBasicMaterial({ color: 0x070d24 })));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.01;
  world.add(floor);
  const grid = new THREE.GridHelper(48, 48, 0x3a6ad0, 0x18337a);
  const gridRed = new THREE.GridHelper(48, 48, 0xff5a6e, 0x6a1a2c);
  gridRed.visible = false;
  for (const g of [grid, gridRed]) { own(g.geometry); own(g.material); world.add(g); }

  const boxGeo = own(new THREE.BoxGeometry(1, 1, 1));
  const edgeGeo = own(new THREE.EdgesGeometry(boxGeo));
  const edgeMatSoft = own(new THREE.LineBasicMaterial({ color: 0x3f6ad0, transparent: true, opacity: 0.7 }));
  const edgeMatActive = own(new THREE.LineBasicMaterial({ color: 0xffffff }));
  const wireMat = own(new THREE.LineBasicMaterial({ color: 0x4f86ff, transparent: true, opacity: 0.85 }));
  const pathMat = own(new THREE.LineBasicMaterial({ color: 0xaee8ff }));
  const blockMat = own(new THREE.MeshLambertMaterial({ color: MOOD_ACCENT.running, emissive: 0x0b3a52 }));
  const packetMat = own(new THREE.MeshBasicMaterial({ color: 0xe8fbff }));
  const ringGeo = own(new THREE.RingGeometry(0.98, 1.06, 48));
  const beamGeo = own(new THREE.CylinderGeometry(0.42, 0.42, 7, 20, 1, true));
  const beamMat = own(new THREE.MeshBasicMaterial({ color: MOOD_ACCENT.ok, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const selMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
  const pulseMats = [0, 1].map(() => own(new THREE.MeshBasicMaterial({ color: MOOD_ACCENT.running, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })));

  /* Elementos del árbol, reconstruidos solo cuando cambia el conjunto de sesiones. */
  let signature = '';
  let layout = null;
  let towers = [];
  let labels = [];
  let packets = [];
  const blocks = Array.from({ length: MAX_SUBS }, () => {
    const m = new THREE.Mesh(boxGeo, blockMat);
    m.visible = false;
    dynamic.add(m);
    return { mesh: m, size: 0 };
  });
  const selRing = new THREE.Mesh(ringGeo, selMat);
  const pulses = pulseMats.map((mat) => new THREE.Mesh(ringGeo, mat));
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.visible = false;
  for (const r of [selRing, ...pulses]) { r.rotation.x = -Math.PI / 2; r.position.y = 0.07; dynamic.add(r); }
  dynamic.add(beam);

  const state = { mood: 'idle', subs: 0, errorFor: 0, shake: 0, okFor: 99 };
  const cam = { pos: v3(0, CAM.intro.height, CAM.intro.dist), look: v3(0, 0, 0), ready: false };
  let size = { w: 320, h: 250 };
  let disposed = false;

  const sessionsSignature = (list) => list.map((s) => `${s.id}|${s.project}|${s.label}`).join(';');

  /** Quita del grafo y libera lo creado por la última construcción del árbol. */
  function clearTree() {
    while (world.children.length > 3) {
      const o = world.children[world.children.length - 1];
      world.remove(o);
    }
    towers = [];
    packets.forEach((p) => dynamic.remove(p));
    packets = [];
    labels.forEach((l) => l.el.remove());
    labels = [];
  }

  /** Añade una etiqueta DOM anclada a un punto de mundo. */
  function addLabel(text, anchor, cls) {
    const el = document.createElement('span');
    el.className = `fsn__tag ${cls}`;
    el.textContent = text;
    labelLayer.appendChild(el);
    const rec = { el, anchor, w: 0 };
    labels.push(rec);
    return rec;
  }

  function slab(w, h, d, x, z, color, edgeMat) {
    const g = new THREE.Group();
    const m = new THREE.Mesh(boxGeo, own(new THREE.MeshLambertMaterial({ color })));
    m.scale.set(w, h, d);
    m.position.y = h / 2;
    const e = new THREE.LineSegments(edgeGeo, edgeMat);
    e.scale.copy(m.scale);
    e.position.copy(m.position);
    g.add(m, e);
    g.position.set(x, 0, z);
    world.add(g);
    return g;
  }

  /** Construye pedestales, torres, cables y etiquetas a partir del modelo. */
  function buildTree(sessions) {
    clearTree();
    layout = buildLayout(sessions);
    slab(0.9, 0.12, 0.9, layout.root.x, layout.root.z, 0x1d3a86, edgeMatSoft);
    addLabel('/', v3(layout.root.x, 0.5, layout.root.z), 'fsn__tag--root');
    layout.projects.forEach((p) => {
      slab(p.w, 0.12, p.d, p.x, p.z, 0x16316f, edgeMatSoft);
      addLabel(shorten(p.name, 20), v3(p.x, 0.3, p.z - p.d / 2 - 0.15), 'fsn__tag--proj');
    });
    layout.towers.forEach((t) => {
      slab(1.5, 0.1, 1.5, t.x, t.z, 0x14295e, edgeMatSoft);
      const bodyMat = own(new THREE.MeshLambertMaterial({ color: BODY }));
      const capMat = own(new THREE.MeshBasicMaterial({ color: CAP.idle }));
      const group = new THREE.Group();
      group.position.set(t.x, 0.1, t.z);
      const segs = [0, 1, 2].map(() => { const s = new THREE.Mesh(boxGeo, bodyMat); group.add(s); return s; });
      const cap = new THREE.Mesh(boxGeo, capMat);
      cap.scale.set(0.98, 0.1, 0.98);
      const outline = new THREE.LineSegments(edgeGeo, edgeMatActive);
      group.add(cap, outline);
      world.add(group);
      const tag = addLabel('', v3(t.x, 0, t.z + 0.95), 'fsn__tag--tower');
      towers.push({ t, group, segs, cap, capMat, bodyMat, outline, tag, h: 0.1, seg: ERROR_OFFSETS.map(() => [0, 0, 0, 0]) });
    });
    packets = [0, 1, 2].map(() => { const m = new THREE.Mesh(own(new THREE.SphereGeometry(0.1, 10, 8)), packetMat); m.visible = false; dynamic.add(m); return m; });
    wiresFrom(layout);
    mark = addLabel('', v3(0, 0, 0), 'fsn__tag--mark');
    applyMark();
  }

  /** Refleja el mood en la marca flotante («?», «✓», «×») sobre la torre activa. */
  function applyMark() {
    if (!mark) return;
    const txt = MARK_TEXT[state.mood];
    mark.el.hidden = !txt;
    mark.el.textContent = txt ?? '';
    mark.el.dataset.mood = state.mood;
  }

  function wiresFrom(l) {
    const seg = [];
    l.wires.forEach((w) => { for (let i = 0; i < w.pts.length - 1; i += 1) seg.push(w.pts[i][0], 0.04, w.pts[i][1], w.pts[i + 1][0], 0.04, w.pts[i + 1][1]); });
    const g = own(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
    world.add(new THREE.LineSegments(g, wireMat));
  }

  let mark = null;

  /** Actualiza qué torre está activa, estado y alturas objetivo. */
  function syncTowers(sessions) {
    sessions.forEach((s, i) => {
      const tw = towers[i];
      if (!tw) return;
      Object.assign(tw.t, { status: s.status, active: s.active, subs: s.subs });
      tw.t.h = (TOWER_H[s.status] ?? 0.9) + (s.active ? 0.35 : 0);
      tw.tag.el.textContent = shorten(s.label, s.active ? 22 : 12);
      tw.tag.el.dataset.active = String(!!s.active);
      tw.tag.el.dataset.status = s.status;
    });
    activeTower = towers.find((tw) => tw.t.active) ?? towers[0] ?? null;
    activePath = layout?.towers[towers.indexOf(activeTower)]?.path ?? [];
  }

  let activeTower = null;
  let activePath = [];
  let activeLine = null;

  /** Línea resaltada del camino raíz → proyecto → sesión activa. */
  function rebuildActiveLine() {
    if (activeLine) { dynamic.remove(activeLine); activeLine.geometry.dispose(); }
    if (!activePath.length) { activeLine = null; return; }
    const g = new THREE.BufferGeometry().setFromPoints(activePath.map(([x, z]) => v3(x, 0.06, z)));
    activeLine = new THREE.Line(g, pathMat);
    dynamic.add(activeLine);
  }

  function setModel(sessions) {
    const sig = sessionsSignature(sessions);
    if (sig !== signature) { signature = sig; buildTree(sessions); }
    const prev = activeTower;
    syncTowers(sessions);
    if (activeTower !== prev || !activeLine) rebuildActiveLine();
  }

  function setMood(mood, subs) {
    if (mood === 'error' && state.mood !== 'error') state.shake = 1;
    if (mood === 'ok' && state.mood !== 'ok') state.okFor = 0;
    state.mood = mood;
    state.subs = Math.max(0, Math.min(MAX_SUBS, subs));
    const accent = MOOD_ACCENT[mood] ?? MOOD_ACCENT.idle;
    blockMat.color.setHex(accent);
    blockMat.emissive.setHex(mood === 'error' ? 0x4a0f1a : mood === 'ok' ? 0x0c4a22 : mood === 'waiting' ? 0x4d3300 : 0x0b3a52);
    pulseMats.forEach((m) => m.color.setHex(accent));
    grid.visible = mood !== 'error';
    gridRed.visible = mood === 'error';
    applyMark();
  }

  function resize() {
    const w = Math.max(80, host.clientWidth);
    const h = Math.max(80, host.clientHeight);
    size = { w, h };
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  /** Coloca (con suavizado exponencial) la cámara orbitando ligeramente alrededor de la torre activa. */
  function moveCamera(dt, t) {
    const target = activeTower ? v3(activeTower.t.x + 1, 0.6, activeTower.t.z - 0.6) : v3(0, 0.5, 1);
    const az = CAM.azimuth + CAM.drift * Math.sin(t * 0.14);
    const wide = layout ? Math.max(0, layout.extent - 3.2) * 0.35 : 0;
    const want = v3(target.x + Math.sin(az) * (CAM.dist + wide), CAM.height + wide * 0.4, target.z + Math.cos(az) * (CAM.dist + wide));
    const k = 1 - Math.exp(-dt * (cam.ready ? 2.2 : 1.4));
    cam.pos.lerp(want, k);
    cam.look.lerp(target, 1 - Math.exp(-dt * 3));
    if (!cam.ready && cam.pos.distanceTo(want) < 0.4) cam.ready = true;
    camera.position.copy(cam.pos);
    if (state.shake > 0.01) {
      camera.position.x += Math.sin(t * 61) * 0.08 * state.shake;
      camera.position.y += Math.sin(t * 47 + 1) * 0.06 * state.shake;
      state.shake *= Math.exp(-dt * 3.2);
    }
    camera.lookAt(cam.look);
  }

  const lerp = (a, b, k) => a + (b - a) * k;

  function updateTowers(dt, t) {
    const kh = 1 - Math.exp(-dt * 5);
    const ke = 1 - Math.exp(-dt * 4);
    towers.forEach((tw) => {
      const isActive = tw === activeTower;
      const broken = isActive && state.mood === 'error';
      tw.h = lerp(tw.h, tw.t.h, kh);
      const sh = tw.h / 3;
      tw.segs.forEach((s, i) => {
        const off = tw.seg[i];
        const goal = broken ? ERROR_OFFSETS[i] : [0, 0, 0, 0];
        for (let j = 0; j < 4; j += 1) off[j] = lerp(off[j], goal[j], ke);
        s.scale.set(0.9, sh * 0.98, 0.9);
        s.position.set(off[0], sh * (i + 0.5) + off[1], off[2]);
        s.rotation.z = off[3];
      });
      tw.cap.position.set(tw.seg[2][0], tw.h + 0.05 + tw.seg[2][1], tw.seg[2][2]);
      tw.cap.rotation.z = tw.seg[2][3];
      const pulse = state.mood === 'running' && tw.t.status === 'busy' ? 0.6 + 0.4 * Math.sin(t * 5 + tw.t.x) : 1;
      tw.capMat.color.setHex(broken ? MOOD_ACCENT.error : CAP[tw.t.status] ?? CAP.idle).multiplyScalar(pulse);
      tw.bodyMat.color.setHex(broken ? BODY_ERROR : isActive ? BODY_ACTIVE : BODY);
      tw.outline.visible = isActive && !broken;
      tw.outline.scale.set(0.98, tw.h + 0.1, 0.98);
      tw.outline.position.y = (tw.h + 0.1) / 2;
    });
  }

  function updateBlocks(dt, t) {
    const tw = activeTower;
    const ks = 1 - Math.exp(-dt * 7);
    blocks.forEach((b, i) => {
      const want = tw && i < state.subs ? 0.34 : 0;
      b.size = lerp(b.size, want, ks);
      b.mesh.visible = b.size > 0.01 && !!tw;
      if (!b.mesh.visible) return;
      const layer = Math.floor(i / 4);
      const bob = state.mood === 'running' ? Math.sin(t * 3.2 + i * 1.3) * 0.07 : 0;
      b.mesh.scale.set(b.size, b.size, b.size);
      b.mesh.position.set(
        tw.t.x + (i % 2 ? 1 : -1) * 0.23,
        0.1 + tw.t.h + 0.12 + b.size / 2 + layer * 0.38 + bob,
        tw.t.z + (Math.floor(i / 2) % 2 ? 1 : -1) * 0.23,
      );
      b.mesh.rotation.y = state.mood === 'running' ? Math.sin(t * 1.5 + i) * 0.25 : 0;
    });
  }

  /** Anillo de selección, pulsos de `running`, rayo de `ok` y paquetes que viajan por el cable. */
  function updateEffects(dt, t) {
    const tw = activeTower;
    const show = !!tw;
    selRing.visible = show;
    if (!show) return;
    const accent = MOOD_ACCENT[state.mood] ?? MOOD_ACCENT.idle;
    selMat.color.setHex(state.mood === 'idle' ? 0xffffff : accent);
    for (const r of [selRing, ...pulses]) r.position.set(tw.t.x, 0.07, tw.t.z);
    selRing.scale.setScalar(0.92 + 0.04 * Math.sin(t * 2));
    pulses.forEach((p, i) => {
      const live = state.mood === 'running' || (state.mood === 'ok' && state.okFor < 1.6 && i === 0);
      const phase = ((t * 0.8 + i * 0.5) % 1);
      const prog = state.mood === 'ok' ? state.okFor / 1.6 : phase;
      p.scale.setScalar(1 + prog * 1.9);
      pulseMats[i].opacity = live ? 0.75 * (1 - prog) : 0;
    });
    state.okFor += dt;
    beam.visible = state.mood === 'ok';
    beam.position.set(tw.t.x, 3.5, tw.t.z);
    beamMat.opacity = 0.16 + 0.07 * Math.sin(t * 3);

    const run = state.mood === 'running' && activePath.length > 1;
    packets.forEach((p, i) => {
      p.visible = run;
      if (run) placeOnPath(p, ((t * 0.32 + i / packets.length) % 1));
    });
  }

  /** Coloca `obj` a la fracción `u` (0–1) de la longitud total del camino activo. */
  function placeOnPath(obj, u) {
    let total = 0;
    const lens = [];
    for (let i = 0; i < activePath.length - 1; i += 1) {
      const l = Math.hypot(activePath[i + 1][0] - activePath[i][0], activePath[i + 1][1] - activePath[i][1]);
      lens.push(l);
      total += l;
    }
    let d = u * total;
    for (let i = 0; i < lens.length; i += 1) {
      if (d <= lens[i] || i === lens.length - 1) {
        const f = lens[i] ? d / lens[i] : 0;
        obj.position.set(lerp(activePath[i][0], activePath[i + 1][0], f), 0.12, lerp(activePath[i][1], activePath[i + 1][1], f));
        return;
      }
      d -= lens[i];
    }
  }

  /** Proyecta las etiquetas DOM sobre el canvas con una sola escritura de `transform` cada una. */
  function updateLabels() {
    const tmp = v3(0, 0, 0);
    labels.forEach((l) => {
      if (l === mark) return;
      anchorLabel(l, tmp);
    });
    if (mark && activeTower && !mark.el.hidden) {
      const tw = activeTower;
      const rows = Math.ceil(state.subs / 4);
      mark.anchor.set(tw.t.x, 0.1 + tw.t.h + 0.35 + rows * 0.38 + 0.45, tw.t.z);
      anchorLabel(mark, tmp);
    }
  }

  function anchorLabel(l, tmp) {
    tmp.copy(l.anchor).project(camera);
    const vis = tmp.z < 1;
    l.el.style.visibility = vis ? '' : 'hidden';
    l.el.style.transform = `translate(${((tmp.x * 0.5 + 0.5) * size.w).toFixed(1)}px, ${((-tmp.y * 0.5 + 0.5) * size.h).toFixed(1)}px) translate(-50%, -50%)`;
  }

  /** Avanza la simulación `dt` segundos y dibuja un fotograma. */
  function frame(dt, t) {
    if (disposed) return;
    moveCamera(dt, t);
    updateTowers(dt, t);
    updateBlocks(dt, t);
    updateEffects(dt, t);
    updateLabels();
    renderer.render(scene, camera);
  }

  /** Cifras reales para el presupuesto de recursos (geometrías, texturas, llamadas y triángulos del último fotograma). */
  function stats() {
    return { ...renderer.info.memory, frames: renderer.info.render.frame, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, lines: renderer.info.render.lines, size: { ...size }, dpr: renderer.getPixelRatio() };
  }

  /** Libera geometrías, materiales, etiquetas y el contexto WebGL. Idempotente. */
  function dispose() {
    if (disposed) return;
    disposed = true;
    clearTree();
    if (activeLine) activeLine.geometry.dispose();
    packets.forEach((p) => dynamic.remove(p));
    canvas.removeEventListener('webglcontextlost', onLost);
    disposables.forEach((o) => o.dispose?.());
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
    labelLayer.replaceChildren();
  }

  const onLost = (e) => { e.preventDefault(); hooks.onLost(); };
  canvas.addEventListener('webglcontextlost', onLost);
  resize();

  return { setModel, setMood, frame, resize, stats, dispose };
}
