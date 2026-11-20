/* Mascotas de la bitácora en three.js: Malvavisco (se tuesta en su palo), Sonda (exploradora con lente) y Fogata (espíritu del fuego).
   Estilo cartulina recortada: facetas planas, contorno de tinta y paleta de la piel. Cada figura recibe un estado común (ánimo mezclado, mirada,
   hover, squash, parpadeo, eventos) y lo traduce a su propio cuerpo. Un renderizador por tamaño pinta cada figura en su canvas 2D. */
import * as THREE from 'three';
import { calm, motion } from './motion.config.js';

const MC = motion.mascot, TAU = Math.PI * 2;
const C = { cream: 0xf6e7c1, gold: 0xe9b948, toast: 0xc4781f, char: 0x241711, hull: 0xd9cdb0, brasa: 0xff9d36, oro: 0xfaca4b, turq: 0x65d2d2, log: 0x8a5a2b, stone: 0x8f8a82, star: 0xf6eed8, err: 0xff7a6b };
const INK = 0x1d0e08;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const damp = (c, g, r, dt) => c + (g - c) * (1 - Math.exp(-r * dt));
const rnd = (a, b) => a + Math.random() * (b - a);
const _c = new THREE.Color(), _v = new THREE.Vector3();
/** Deja `target` en la mezcla a→b (t 0..1) sin crear objetos por fotograma. */
const tint = (target, a, b, t) => target.set(a).lerp(_c.set(b), clamp(t));
const basic = (color, o = {}) => new THREE.MeshBasicMaterial({ color, ...o });
const glowMat = (color, opacity = 0.9) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
const flat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, flatShading: true, ...o });
/** Contorno de tinta: casco invertido un poco mayor (estética de recorte). */
const inked = (mesh, k = 1.07) => { const o = new THREE.Mesh(mesh.geometry, basic(INK, { side: THREE.BackSide })); o.scale.setScalar(k); mesh.add(o); return mesh; };

/** Cara de cada ánimo (se mezcla según los pesos): apertura de ojos, sonrisa, boca abierta, cejas, mejillas y ojos en X. */
const EXPR = {
  running: { open: 0.95, smile: 0.75, mouth: 0.22, brow: -0.3, cheek: 0.7, x: 0 },
  waiting: { open: 1.2, smile: -0.2, mouth: 0.3, brow: 0.95, cheek: 0.3, x: 0 },
  idle: { open: 0.1, smile: 0.4, mouth: 0, brow: 0.15, cheek: 0.85, x: 0 },
  error: { open: 0, smile: -1, mouth: 0.18, brow: 0.9, cheek: 0, x: 1 },
};
const MOODS = Object.keys(EXPR);

const renderers = {};
/** Renderizador (offscreen) por tamaño, compartido por todas las mascotas de ese tamaño. */
function renderer(res) {
  if (renderers[res]) return renderers[res];
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setSize(res, res, false); r.setClearColor(0x000000, 0);
  return (renderers[res] = r);
}

let dot = null;
/** Textura circular suave para las partículas. */
function dotTex() {
  if (dot) return dot;
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d'), r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, '#fff'); r.addColorStop(0.4, 'rgba(255,255,255,.75)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 32, 32);
  return (dot = new THREE.CanvasTexture(c));
}

/** Chispas y humo (Points aditivos con color por vértice). emit/burst/drip siembran; update integra y atenúa. */
function makeSparks(parent, { count = 64, size = 7, gravity = -0.6, drag = 0.5 } = {}) {
  const pos = new Float32Array(count * 3).fill(-99), col = new Float32Array(count * 3), vel = new Float32Array(count * 3), base = new Float32Array(count * 3);
  const life = new Float32Array(count), max = new Float32Array(count).fill(1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size, sizeAttenuation: false, map: dotTex(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  pts.frustumCulled = false; parent.add(pts);
  let n = 0, acc = 0;
  const emit = (x, y, z, vx, vy, vz, l, color) => {
    const i = n++ % count, j = i * 3; _c.set(color);
    pos[j] = x; pos[j + 1] = y; pos[j + 2] = z; vel[j] = vx; vel[j + 1] = vy; vel[j + 2] = vz;
    base[j] = _c.r; base[j + 1] = _c.g; base[j + 2] = _c.b; life[i] = max[i] = l;
  };
  return {
    emit,
    burst(x, y, z, k, speed, color, lift = 0) {
      for (let i = 0; i < k; i++) {
        const a = Math.random() * TAU, b = Math.acos(rnd(-1, 1)), s = speed * rnd(0.5, 1);
        emit(x, y, z, Math.sin(b) * Math.cos(a) * s, Math.sin(b) * Math.sin(a) * s + lift, Math.cos(b) * s * 0.4, rnd(0.5, 1.1), color);
      }
    },
    drip(dt, rate, [ox, oy, oz], spread, up, color, life = 1.4) {
      acc += rate * dt;
      while (acc >= 1) { acc -= 1; emit(ox + rnd(-spread, spread), oy, oz + rnd(-spread, spread) * 0.5, rnd(-0.15, 0.15), up * rnd(0.6, 1.2), 0, life * rnd(0.7, 1.2), color); }
      if (acc > 3) acc = 0;
    },
    update(dt) {
      for (let i = 0; i < count; i++) {
        const j = i * 3;
        if (life[i] <= 0) { pos[j + 1] = -99; continue; }
        life[i] -= dt; vel[j + 1] += gravity * dt;
        const d = Math.max(0, 1 - drag * dt);
        vel[j] *= d; vel[j + 1] *= d; vel[j + 2] *= d;
        pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
        const f = clamp(life[i] / max[i]);
        col[j] = base[j] * f; col[j + 1] = base[j + 1] * f; col[j + 2] = base[j + 2] * f;
      }
      geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true;
    },
  };
}

/** Estrellas de fondo que titilan (solo versión grande). */
function makeStars(parent) {
  const n = 18, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[i * 3] = rnd(-2.4, 2.4); pos[i * 3 + 1] = rnd(-1.4, 2); pos[i * 3 + 2] = -3; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ size: 5, sizeAttenuation: false, map: dotTex(), color: C.star, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const p = new THREE.Points(geo, m); p.frustumCulled = false; parent.add(p);
  return { update(t) { m.opacity = 0.55 + Math.sin(t * 1.7) * 0.3; } };
}

/** Supernova: anillo y rayos que se expanden una vez por cada paso a «error». */
function makeNova(parent, r) {
  const g = new THREE.Group(), ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 8, 48), glowMat(0xff7a3d, 0)), spikes = [];
  g.add(ring);
  for (let i = 0; i < 10; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.02), glowMat(0xffd45e, 0)); s.userData.a = (i / 10) * TAU; g.add(s); spikes.push(s); }
  parent.add(g);
  let t = 1;
  return {
    g,
    fire() { t = 0; },
    update(dt) {
      if (t >= 1) return;
      t = Math.min(1, t + dt / 1.2);
      const e = 1 - Math.pow(1 - t, 3);
      ring.scale.setScalar(0.4 + e * 2.1); ring.material.opacity = (1 - t) * 0.9;
      for (const s of spikes) {
        const a = s.userData.a, d = 0.5 + e * 2.2 * r;
        s.position.set(Math.cos(a) * d, Math.sin(a) * d, 0); s.rotation.z = a - Math.PI / 2; s.scale.y = 1 + e; s.material.opacity = (1 - t) * 0.8;
      }
    },
  };
}

/** Anillo orbital con su marcador: el progreso del bucle mientras espera. */
function makeLoop(parent, r) {
  const g = new THREE.Group(), ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 6, 64), basic(C.turq, { transparent: true, opacity: 0.55 }));
  const mark = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), basic(C.oro));
  g.add(ring, mark); g.visible = false; parent.add(g);
  return { g, update(t, on) { g.visible = on; mark.position.set(Math.cos(t * 1.4) * r, Math.sin(t * 1.4) * r, 0); } };
}

/** «Zzz» que suben y se desvanecen mientras duerme. */
function makeZs(parent, x, y) {
  const sh = new THREE.Shape(), pts = [[-0.5, 0.5], [0.5, 0.5], [0.5, 0.3], [-0.15, -0.3], [0.5, -0.3], [0.5, -0.5], [-0.5, -0.5], [-0.5, -0.3], [0.15, 0.3], [-0.5, 0.3]];
  pts.forEach(([px, py], i) => (i ? sh.lineTo(px, py) : sh.moveTo(px, py)));
  const geo = new THREE.ShapeGeometry(sh), zs = [0, 1, 2].map(() => new THREE.Mesh(geo, basic(C.star, { transparent: true, opacity: 0, depthWrite: false })));
  const g = new THREE.Group(); g.add(...zs); g.position.set(x, y, 0.3); parent.add(g);
  return {
    update(t, wt) {
      g.visible = wt > 0.02;
      zs.forEach((z, i) => {
        const p = (t * 0.32 + i / 3) % 1;
        z.position.set(p * 0.5 + Math.sin(p * 6) * 0.07, p * 0.95, 0); z.rotation.z = -0.2 + Math.sin(p * 5) * 0.12;
        z.scale.setScalar(0.12 + p * 0.14); z.material.opacity = (1 - p) * clamp(p * 6) * wt;
      });
    },
  };
}

/** Interrogante que flota mientras espera permiso. */
function makeQuestion(parent, x, y, color = C.turq) {
  const g = new THREE.Group(), m = basic(color, { transparent: true });
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.037, 6, 14, Math.PI * 1.5), m); hook.rotation.z = -Math.PI / 2;
  const stem = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.1, 0.03), m); stem.position.set(0, -0.19, 0);
  const point = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), m); point.position.set(0, -0.36, 0);
  g.add(hook, stem, point); g.position.set(x, y, 0.3); parent.add(g);
  return {
    update(t, wt) {
      g.visible = wt > 0.02; g.scale.setScalar(0.7 + wt * 0.5); g.position.y = y + Math.sin(t * 3) * 0.06; g.rotation.z = Math.sin(t * 2.2) * 0.12; m.opacity = wt;
    },
  };
}

/** Llama de varias capas (Lathe) con vértices ondulantes: sx/sy escalan, lean inclina la punta y flick agita los bordes. */
function makeFlame(parent, { w = 0.7, h = 1.6, seg = 10, rings = 14, layers }) {
  const g = new THREE.Group(); parent.add(g);
  const meshes = layers.map(([s, color, op, f], li) => {
    const top = h * (0.6 + 0.4 * s), pts = [];
    for (let i = 0; i < rings; i++) { const p = i / (rings - 1); pts.push(new THREE.Vector2(Math.max(Math.sin(Math.pow(p, 0.65) * Math.PI) * w * s * (1 - p * 0.3), 0.0001), p * top)); }
    const geo = new THREE.LatheGeometry(pts, seg), m = new THREE.Mesh(geo, glowMat(color, op));
    m.frustumCulled = false; m.userData = { base: geo.attributes.position.array.slice(), top, f: f || 1, ph: li * 1.7, op }; g.add(m);
    return m;
  });
  return {
    g, meshes,
    update(t, { sx = 1, sy = 1, lean = 0, flick = 1 }) {
      for (const m of meshes) {
        const { base, top, f, ph } = m.userData, a = m.geometry.attributes.position.array;
        for (let i = 0; i < a.length; i += 3) {
          const bx = base[i], by = base[i + 1], bz = base[i + 2], y01 = by / top, ang = Math.atan2(bz, bx);
          const wob = 1 + flick * 0.13 * Math.sin(t * 9 * f + ang * 3 + by * 4 + ph) * y01;
          a[i] = bx * wob * sx + lean * y01 * y01 + flick * 0.07 * Math.sin(t * 5 * f + by * 2 + ph) * y01;
          a[i + 1] = by * sy + flick * 0.05 * Math.sin(t * 13 * f + ang * 2 + ph) * y01;
          a[i + 2] = bz * wob * sx;
        }
        m.geometry.attributes.position.needsUpdate = true;
      }
    },
  };
}

/** Cara compartida: ojos con brillo, cejas, mejillas y boca (sonrisa/ceño continua, boca abierta con lengua, ojos en X). */
function makeFace(parent, { y, z, gap, r, mouthY, overlay = false }) {
  const o = overlay ? { transparent: true, depthTest: false } : {}, dark = basic(0x2a1a12, o), white = basic(0xffffff, o);
  const g = new THREE.Group(); parent.add(g);
  const eyes = [];
  for (const s of [-1, 1]) {
    const eg = new THREE.Group(), ball = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), dark); ball.scale.z = 0.5;
    const gl = new THREE.Mesh(new THREE.SphereGeometry(r * 0.34, 8, 6), white); gl.position.set(-r * 0.3, r * 0.38, r * 0.45);
    const gl2 = new THREE.Mesh(new THREE.SphereGeometry(r * 0.17, 6, 5), white); gl2.position.set(r * 0.32, -r * 0.3, r * 0.45);
    eg.add(ball, gl, gl2);
    const cross = new THREE.Group();
    for (const a of [0.78, -0.78]) { const b = new THREE.Mesh(new THREE.BoxGeometry(r * 3, r * 0.55, r * 0.4), basic(0xf2dcc0, o)); b.rotation.z = a; cross.add(b); }
    cross.scale.setScalar(0.001);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(r * 2.7, r * 0.5, r * 0.4), dark);
    const cheek = new THREE.Mesh(new THREE.CircleGeometry(r * 1.3, 14), basic(0xe8806a, { transparent: true, opacity: 0.5, depthTest: !overlay }));
    g.add(eg, cross, brow, cheek); eyes.push({ s, eg, ball, cross, brow, cheek });
  }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(r * 1.7, r * 0.3, 6, 14, Math.PI), dark);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(1, 14), basic(0x3a1208, o)), tongue = new THREE.Mesh(new THREE.CircleGeometry(1, 10), basic(0xe8806a, o));
  g.add(mouth, hole, tongue);
  if (overlay) g.traverse((m) => { if (m.isMesh) m.renderOrder = 20; });
  return {
    g,
    /** @param {object} S estado común; x: {talk, wobble} extras de boca. */
    update(S, x = {}) {
      const e = S.e, open = clamp(e.open * (1 - S.blink) + S.hov * 0.12, 0, 1.25), k = 1 - S.w.idle * 0.6;
      const lx = S.look.x * r * 0.9 * k, ly = S.look.y * r * 0.7 * k;
      for (const q of eyes) {
        q.eg.position.set(q.s * gap + lx, y + ly, z); q.eg.visible = e.x < 0.5; q.ball.scale.y = Math.max(0.06, open);
        q.cross.position.set(q.s * gap, y, z + r * 0.4); q.cross.scale.setScalar(Math.max(0.001, e.x));
        q.brow.position.set(q.s * gap + lx * 0.4, y + r * 3 + Math.max(0, e.brow) * r * 0.8 + ly * 0.5 - (1 - Math.min(1, open)) * r * 0.6, z + r * 0.2);
        q.brow.rotation.z = -q.s * e.brow * 0.55;
        q.cheek.position.set(q.s * (gap + r * 1.8), y - r * 2.2, z - r * 0.3); q.cheek.material.opacity = e.cheek * 0.55 * (1 - e.x);
      }
      const smile = clamp(e.smile + S.hov * 0.45, -1, 1), m = clamp(e.mouth + S.hov * 0.25 + (x.talk || 0), 0, 1), ms = -smile;
      mouth.scale.set(1 + (x.wobble || 0) * 0.2, Math.abs(ms) < 0.08 ? (ms < 0 ? -0.08 : 0.08) : ms, 1); mouth.position.set(0, mouthY, z + r * 0.2);
      hole.scale.set(r * 1.4 * (1 - 0.3 * Math.abs(smile)), Math.max(0.001, r * 1.6 * m), 1);
      hole.position.set(0, mouthY - r * 0.5 * m - r * 0.2 * Math.max(0, smile), z + r * 0.15); hole.visible = m > 0.04;
      tongue.scale.set(hole.scale.x * 0.55, hole.scale.y * 0.45, 1); tongue.position.set(0, hole.position.y - hole.scale.y * 0.45, z + r * 0.17); tongue.visible = m > 0.18;
    },
  };
}

function stage(withFire) {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, 0.1, 30); cam.position.set(0, -0.05, 7.4);
  scene.add(new THREE.AmbientLight(0xffe7c4, 0.8));
  const key = new THREE.DirectionalLight(0xfff0d4, 2.4); key.position.set(-3, 4, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x65d2d2, 1.5); rim.position.set(4, 2, -3); scene.add(rim);
  let fire = null;
  if (withFire) { fire = new THREE.PointLight(0xff8a3a, 4, 6, 1.6); fire.position.set(0, -0.6, 1.8); scene.add(fire); }
  return { scene, cam, fire };
}

/** Sombra suave bajo la figura (da peso al recorte). */
function shadow(parent, y, w) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(1, 24), basic(0x000000, { transparent: true, opacity: 0.28, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = y; m.scale.set(w, w * 0.3, 1); parent.add(m);
  return m;
}

const MALLOW_TOAST = [C.cream, C.gold, C.toast, C.char].map((c) => new THREE.Color(c));

/** Malvavisco: cápsula facetada en su palo sobre la hoguera; se tuesta por abajo, mueve los bracitos y gira la cara hacia el cursor. */
function malvavisco(big) {
  const { scene, cam, fire } = stage(true), root = new THREE.Group(); scene.add(root);
  const sp = makeSparks(root, { count: big ? 110 : 70 }), stars = big ? makeStars(root) : null;
  shadow(root, -1.72, 1.6);
  const base = new THREE.Group(); base.position.y = -1.62; root.add(base);
  const logMat = flat(C.log, { roughness: 0.95 });
  for (const s of [-1, 1]) { const log = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 2.1, 7), logMat), 1.12); log.rotation.set(0, s * 0.5, Math.PI / 2); log.position.set(0, 0, s * 0.15); base.add(log); }
  [[-1.25, 0.35, 0.24], [1.2, 0.3, 0.26], [-0.8, -0.5, 0.2], [0.85, -0.45, 0.2], [-0.2, 0.7, 0.18]].forEach(([x, z, s]) => {
    const st = inked(new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), flat(C.stone, { roughness: 1 })), 1.1); st.position.set(x, s * 0.3, z); st.rotation.y = x; base.add(st);
  });
  const coal = new THREE.Mesh(new THREE.CircleGeometry(0.7, 20), glowMat(0xff5a1c, 0.5)); coal.rotation.x = -Math.PI / 2; coal.position.y = 0.12; base.add(coal);
  const flame = makeFlame(root, { w: 0.6, h: 1.55, seg: 9, rings: 12, layers: [[1, 0xff7a2e, 0.8, 1], [0.68, 0xffb52e, 0.9, 1.4], [0.38, 0xffe9a3, 0.95, 1.9]] });
  flame.g.position.set(0, -1.5, 0);
  if (big) {
    const smore = new THREE.Group(); smore.position.set(-1.45, -1.55, 0.5); smore.rotation.y = 0.5; smore.scale.setScalar(0.85); root.add(smore);
    [[0xc99a52, 0.12, 0.8, 0], [0x4a2a1a, 0.1, 0.7, 0.12], [0xc99a52, 0.12, 0.8, 0.23]].forEach(([c, h, w, y], i) => { const b = inked(new THREE.Mesh(new THREE.BoxGeometry(w, h, w), flat(c)), 1.08); b.position.y = y + 0.06; b.rotation.y = i * 0.18; smore.add(b); });
  }
  const rig = new THREE.Group(); rig.position.set(1.5, -1.9, 0); rig.rotation.z = 0.55; root.add(rig);
  const stick = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 3.1, 6), flat(C.log, { roughness: 0.9 })), 1.5); stick.position.y = 1.55; rig.add(stick);
  const mallow = new THREE.Group(); mallow.position.y = 2.9; rig.add(mallow);
  const mat = flat(0xffffff, { vertexColors: true, roughness: 0.55 }), body = inked(new THREE.Mesh(new THREE.CapsuleGeometry(0.46, 0.5, 4, 10), mat), 1.06); mallow.add(body);
  const pa = body.geometry.attributes.position, n = pa.count, cols = new Float32Array(n * 3);
  body.geometry.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const heat = Float32Array.from({ length: n }, (_, i) => clamp(0.5 - pa.getY(i) * 0.75 + 0.22 * Math.sin(pa.getX(i) * 9 + pa.getZ(i) * 7)));
  let lastPaint = -1;
  /** Pinta el tueste por vértice: la parte baja (junto al fuego) se dora y quema primero. */
  const paint = (toast) => {
    if (Math.abs(toast - lastPaint) < 0.008) return; lastPaint = toast;
    for (let i = 0; i < n; i++) {
      const a = toast * (0.3 + heat[i]), seg = a < 0.5 ? 0 : a < 1 ? 1 : 2, f = seg === 0 ? a / 0.5 : seg === 1 ? (a - 0.5) / 0.5 : (a - 1) / 0.5;
      _c.copy(MALLOW_TOAST[seg]).lerp(MALLOW_TOAST[seg + 1], clamp(f)); cols[i * 3] = _c.r; cols[i * 3 + 1] = _c.g; cols[i * 3 + 2] = _c.b;
    }
    body.geometry.attributes.color.needsUpdate = true;
  };
  const armMat = flat(C.cream, { roughness: 0.6 }), arms = [-1, 1].map((s) => {
    const sh = new THREE.Group(); sh.position.set(s * 0.45, -0.02, 0.06);
    const a = inked(new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.2, 3, 8), armMat), 1.18); a.position.y = -0.17; sh.add(a); mallow.add(sh);
    return { s, sh };
  });
  const face = makeFace(mallow, { y: 0.1, z: 0.47, gap: 0.18, r: 0.055, mouthY: -0.1 });
  const sweat = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), basic(C.turq, { transparent: true })); sweat.scale.y = 1.4; mallow.add(sweat);
  const ques = makeQuestion(mallow, 0.05, 1.05), zs = makeZs(mallow, 0.35, 0.8);
  const crown = makeFlame(mallow, { w: 0.2, h: 0.55, seg: 7, rings: 9, layers: [[1, 0xff7a2e, 0.85, 1], [0.6, 0xffe08a, 0.9, 1.5]] }); crown.g.position.set(0.05, 0.64, 0);
  const nova = makeNova(root, 0.9), loop = makeLoop(mallow, 0.95); loop.g.position.z = -0.1;
  let toast = 0, pop = 0, wave = 0, lastWave = 0;
  return {
    scene, cam,
    update(S) {
      const { t, dt, w, ev } = S, run = w.running, wait = w.waiting, idle = w.idle, err = w.error;
      mallow.getWorldPosition(_v); const mx = _v.x, my = _v.y;
      if (ev.error) { nova.fire(); nova.g.position.set(mx, my, 0); sp.burst(mx, my, 0.3, 28, 3.2, 0xff7a3d, 1); }
      if (ev.swap) sp.burst(mx, my, 0.3, 10, 1.8, C.cream, 0.6);
      if (ev.boop) { sp.burst(mx, my, 0.3, 16, 2.6, C.oro, 1.6); wave = 1; pop = 0.4; }
      if (ev.crackle) { pop = 0.4; sp.burst(rnd(-0.3, 0.3), -0.2, 0.2, 4, 1.4, C.oro, 1.4); }
      pop = damp(pop, 0, 9, dt); wave = damp(wave, 0, 2.2, dt);
      const breath = Math.sin(t * (1.3 + run * 1.1)) * (0.018 + idle * 0.022);
      rig.rotation.z = 0.55 + run * (-0.17 + Math.sin(t * 2.6) * 0.05) + wait * (0.2 + Math.sin(t * 21) * 0.012) + idle * 0.34 + err * (0.4 + Math.sin(t * 45) * 0.04) + S.hov * S.look.x * 0.06;
      mallow.position.y = 2.9 + S.hop * 0.9;
      mallow.rotation.set(-S.look.y * 0.18 * (1 - idle) + err * 0.1, S.look.x * 0.4 * (1 - idle * 0.7), -rig.rotation.z + idle * (0.12 + Math.sin(t * 1.1) * 0.05));
      mallow.scale.set(S.sx * (1 + breath * 0.6), S.sy * (1 + breath), S.sx * (1 + breath * 0.6));
      toast = damp(toast, err * 1.4 + (1 - err) * (run * (Math.sin(t * 0.5) * 0.5 + 0.5) * 0.85 + wait * 0.3 + idle * 0.05), 2, dt); paint(toast);
      tint(armMat.color, C.cream, C.toast, toast * 0.8);
      const up = clamp(S.hov * 0.8 + wave + err * 1.4 + wait * 0.2, 0, 1.6);
      for (const { s, sh } of arms) sh.rotation.z = s * (0.4 + up * 1.9 + (up > 0.05 ? Math.sin(t * 11 + (s > 0 ? 0 : 1.6)) * 0.25 * up : 0) + run * Math.sin(t * 2.6 + s) * 0.12);
      sweat.visible = wait > 0.05; sweat.material.opacity = wait; sweat.position.set(0.4, 0.5 - ((t * 0.8) % 1) * 0.7, 0.2);
      ques.update(t, wait); zs.update(t, idle);
      const sy = 0.4 * idle + 1.2 * run + 0.75 * wait + 0.3 * err;
      flame.update(t, { sx: 0.85 + 0.2 * run, sy: sy * (1 + pop * 0.5), lean: Math.sin(t * 1.7) * 0.12 + S.look.x * 0.1, flick: 0.7 + run * 0.6 + pop });
      flame.meshes.forEach((m, i) => {
        tint(m.material.color, [0xff7a2e, 0xffb52e, 0xffe9a3][i], [0x6b3515, 0x8a4a22, 0xaa6a3a][i], err); m.material.opacity = m.userData.op * (1 - 0.5 * idle - 0.4 * err);
      });
      crown.g.scale.setScalar(0.001 + err); crown.update(t, { sx: 1, sy: 1, lean: 0.05, flick: 1.3 });
      fire.intensity = 2.5 + run * 4 + pop * 4 + Math.sin(t * 13) * 0.4 * (run + 0.3); coal.material.opacity = 0.3 + Math.sin(t * 2) * 0.12 + run * 0.3 + pop * 0.4;
      sp.drip(dt, 1.5 + run * 14 + wait * 3, [0, -0.5, 0], 0.4, 1.3, err > 0.5 ? 0x884422 : C.oro, 1.5);
      face.update(S, { talk: run * Math.max(0, Math.sin(t * 9)) * 0.2, wobble: wait * Math.sin(t * 14) });
      nova.update(dt); loop.update(t, wait > 0.3); sp.update(dt); stars?.update(t);
    },
  };
}

/** Sonda: casco facetado con lente-ojo (párpado, pupila, cejas-visera), barra de LEDs que hace de boca, orejas-aleta, antena, plato y propulsor. */
function sonda(big) {
  const { scene, cam } = stage(), root = new THREE.Group(); scene.add(root);
  const sp = makeSparks(root, { count: big ? 100 : 64 }), stars = big ? makeStars(root) : null, sh = shadow(root, -1.72, 1.3);
  const body = new THREE.Group(); root.add(body);
  const hull = flat(C.hull, { roughness: 0.5, metalness: 0.12 }), orange = flat(0xc9690c), metal = flat(0x2a2438, { roughness: 0.4 });
  body.add(inked(new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 1), hull), 1.05));
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.06, 5, 16), orange); band.rotation.x = Math.PI / 2; band.position.y = -0.32; body.add(band);
  [[0.9, 1.0, 0.22, orange], [-1.1, 1.25, 0.18, metal], [2.3, 1.5, 0.2, orange], [-2.4, 1.0, 0.16, metal], [3.6, 0.9, 0.14, orange]].forEach(([th, ph, sz, m]) => {
    const p = new THREE.Mesh(new THREE.BoxGeometry(sz, sz * 0.7, 0.05), m); p.position.setFromSphericalCoords(0.9, ph, th); p.lookAt(p.position.clone().multiplyScalar(2)); body.add(p);
  });
  const barrel = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.36, 14), metal), 1.08); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.08, 0.8); body.add(barrel);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 5, 16), flat(0x8c7a5a, { metalness: 0.3 })); rim.position.set(0, 0.08, 0.98); body.add(rim);
  const irisMat = new THREE.MeshStandardMaterial({ color: C.turq, emissive: 0x1d6b6b, roughness: 0.2 }), eye = new THREE.Group(); eye.position.set(0, 0.08, 0.99); body.add(eye);
  const iris = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 10), irisMat); iris.scale.z = 0.3; eye.add(iris);
  const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), basic(0x0b1020)); pupil.position.z = 0.1; pupil.scale.z = 0.4; eye.add(pupil);
  const glint = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), basic(0xffffff)); glint.position.set(-0.13, 0.13, 0.15); eye.add(glint);
  const glint2 = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 5), basic(0xffffff)); glint2.position.set(0.12, -0.1, 0.15); eye.add(glint2);
  const cracks = new THREE.Group(); cracks.position.set(0, 0.08, 1.12);
  [0.6, -0.5, 1.7].forEach((a) => { const c = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.03, 0.02), basic(0x120a14)); c.rotation.z = a; cracks.add(c); }); body.add(cracks);
  const brows = [-1, 1].map((s) => { const b = inked(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 0.1), orange), 1.2); b.position.set(s * 0.2, 0.62, 0.86); body.add(b); return { s, b }; });
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.2, 0.12), metal); strip.position.set(0, -0.66, 0.66); body.add(strip);
  const ledMat = basic(C.turq), leds = [0, 1, 2, 3, 4].map((i) => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.15, 0.04), ledMat); l.position.set((i - 2) * 0.14, -0.66, 0.74); body.add(l); return l; });
  const ears = [-1, 1].map((s) => {
    const g = new THREE.Group(); g.position.set(s * 0.88, 0.02, 0);
    const fin = inked(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.46, 0.36), flat(0xb9a98a)), 1.12); fin.position.y = 0.2; g.add(fin);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.37), orange); tip.position.y = 0.42; g.add(tip); body.add(g);
    return { s, g };
  });
  const dish = new THREE.Group(); dish.position.set(0.5, 0.8, 0.05); body.add(dish);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 5), metal); mast.position.y = 0.1; dish.add(mast);
  const bowl = inked(new THREE.Mesh(new THREE.SphereGeometry(0.26, 9, 5, 0, TAU, 0, Math.PI / 2), flat(C.hull, { side: THREE.DoubleSide })), 1.1); bowl.position.y = 0.26; dish.add(bowl);
  const ant = new THREE.Group(); ant.position.set(-0.3, 0.84, 0); body.add(ant);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 5), flat(0x5e3b1a)); stem.position.y = 0.25; ant.add(stem);
  const bulbMat = new THREE.MeshStandardMaterial({ color: C.brasa, emissive: C.brasa, emissiveIntensity: 0.9 }), bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), bulbMat); bulb.position.y = 0.58; ant.add(bulb);
  const legs = [0, 2.1, 4.2].map((a) => {
    const g = new THREE.Group(); g.position.set(Math.cos(a) * 0.5, -0.72, Math.sin(a) * 0.5); g.rotation.y = -a;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.55, 5), flat(0x8c7a5a)); leg.position.y = -0.27; g.add(leg);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.14), orange); foot.position.y = -0.55; g.add(foot); body.add(g);
    return g;
  });
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.17, 0.26, 10), flat(0x8c7a5a)); nozzle.position.y = -0.93; body.add(nozzle);
  const jet = makeFlame(body, { w: 0.17, h: 0.8, seg: 7, rings: 9, layers: [[1, 0xff7a2e, 0.85, 1], [0.6, 0xffe9a3, 0.95, 1.7]] }); jet.g.position.y = -1.0; jet.g.rotation.x = Math.PI;
  const beamG = new THREE.Group(); beamG.position.set(0, 0.08, 1.0); body.add(beamG);
  const beam = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.4, 20, 1, true), glowMat(C.turq, 0)); beam.rotation.x = -Math.PI / 2; beam.position.z = 1.2; beamG.add(beam);
  const orbit = new THREE.Group(); orbit.rotation.x = 1.15; root.add(orbit);
  orbit.add(new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.012, 6, 56), basic(C.turq, { transparent: true, opacity: 0.45 })));
  const tags = [0, 1, 2].map(() => { const g = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.02), basic(C.oro)); orbit.add(g); return g; });
  const buddy = big ? new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), new THREE.MeshStandardMaterial({ color: C.turq, emissive: 0x2a9a9a, flatShading: true })) : null; if (buddy) root.add(buddy);
  const nova = makeNova(root, 1.1), loop = makeLoop(root, 1.35), zs = makeZs(body, 0.5, 0.85), ques = makeQuestion(body, -0.55, 1.15, C.oro);
  let pop = 0, spin = 0;
  const pat = [(i, t) => 0.25 + 0.75 * Math.abs(Math.sin(t * 9 + i * 1.7)), (i, t) => (i === 2 ? 0.4 + 0.5 * (Math.sin(t * 5) > 0 ? 1 : 0) : 0.12), (i, t) => (i === 2 ? 0.2 + 0.12 * Math.sin(t * 1.3) : 0.07), () => 0.07];
  const smile = [0.2, 0.5, 0.85, 0.5, 0.2];
  return {
    scene, cam,
    update(S) {
      const { t, dt, w, e, ev } = S, run = w.running, wait = w.waiting, idle = w.idle, err = w.error;
      bulb.getWorldPosition(_v);
      if (ev.error) { nova.fire(); nova.g.position.y = root.position.y; sp.burst(0, root.position.y, 0.3, 28, 3.2, C.brasa, 1); }
      if (ev.swap) sp.burst(0, root.position.y + 0.2, 0.5, 10, 1.8, C.turq, 0.6);
      if (ev.boop) { sp.burst(0, root.position.y, 0.5, 16, 2.6, C.turq, 1.4); pop = 0.6; spin = 1; }
      if (ev.crackle) { pop = 0.35; sp.burst(_v.x, _v.y, 0.2, err > 0.5 ? 9 : 4, err > 0.5 ? 2.2 : 1.2, err > 0.5 ? C.brasa : C.turq, 0.6); }
      pop = damp(pop, 0, 8, dt); spin = damp(spin, 0, 1.4, dt);
      root.position.y = Math.sin(t * (1.2 + run * 1.2)) * (0.07 + run * 0.04) * (1 - idle) - idle * 0.28 - err * 0.35 + S.hop;
      body.rotation.set(-S.look.y * 0.28 + err * 0.15 + idle * 0.08, S.look.x * 0.5 * (1 - idle) + run * Math.sin(t * 1.3) * 0.3 + wait * 0.25 + spin * spin * 6, Math.sin(t * 0.8) * 0.04 + err * (0.3 + Math.sin(t * 38) * 0.04));
      body.scale.set(S.sx, S.sy, S.sx);
      sh.scale.set(1.3 - (S.hop + root.position.y) * 0.3, 0.39, 1); sh.material.opacity = 0.28 - (S.hop + root.position.y) * 0.08;
      const open = clamp(e.open * (1 - S.blink) + S.hov * 0.12, 0.05, 1.25), shut = Math.max(0.07, open);
      eye.scale.set(1 + Math.max(0, open - 1) * 0.6, shut, 1);
      eye.position.x = clamp(S.look.x * 0.15 + run * Math.sin(t * 2.2) * 0.12, -0.2, 0.2); eye.position.y = 0.08 + clamp(S.look.y * 0.1 + wait * 0.1, -0.15, 0.15);
      pupil.scale.set(0.8 + S.hov * 0.5 + wait * 0.4, 0.8 + S.hov * 0.5 + wait * 0.4, 0.4); pupil.visible = glint.visible = glint2.visible = err < 0.5;
      tint(irisMat.color, C.turq, 0xffcc66, wait); irisMat.color.lerp(_c.set(0x44344a), err); tint(irisMat.emissive, 0x1d6b6b, 0x6b4a10, wait); irisMat.emissive.lerp(_c.set(0x1a1220), err);
      cracks.visible = err > 0.5; cracks.scale.setScalar(err);
      for (const { s, b } of brows) { b.rotation.z = -s * e.brow * 0.5; b.position.y = 0.62 + Math.max(0, e.brow) * 0.05; }
      for (const { s, g } of ears) g.rotation.z = -s * (0.25 + wait * 0.4 - idle * 0.35 - err * 0.6 + run * Math.sin(t * 14) * 0.33 + S.hov * 0.2 + Math.sin(t * 1.4 + s) * 0.03);
      dish.rotation.set(-S.look.y * 0.5 - 0.15 - idle * 0.8, 0, -0.45 + S.look.x * 0.5 - idle * 0.6); dish.scale.setScalar(1 - idle * 0.4);
      ant.rotation.z = 0.2 + Math.sin(t * 1.7) * 0.05 + err * 0.9 + S.sq * 0.3;
      bulbMat.emissiveIntensity = idle * (0.35 + 0.5 * (Math.sin(t * 2) * 0.5 + 0.5)) + run * (0.5 + 0.5 * (Math.sin(t * 9) * 0.5 + 0.5)) + wait * (0.3 + 0.7 * (Math.sin(t * 5) > 0 ? 1 : 0)) + err * 0.1 + pop;
      legs.forEach((g) => { g.rotation.z = 0.2 + idle * 0.7 + err * 0.4 + wait * 0.1; });
      jet.g.scale.setScalar(clamp(run + 0.25 * wait + pop * 0.5 + 0.001)); jet.update(t, { sx: 1, sy: 0.8 + run * 0.4, lean: 0, flick: 1.3 });
      beam.material.opacity = run * (0.14 + 0.06 * Math.sin(t * 3)); beamG.rotation.y = S.look.x * 0.4 + Math.sin(t * 1.5) * 0.2 * run;
      tint(hull.color, C.hull, 0x6a5a48, err);
      orbit.visible = run > 0.05; orbit.rotation.z = t * 0.5; tags.forEach((g, i) => { const a = t * 1.8 + (i / 3) * TAU; g.position.set(Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0); g.rotation.z = a; });
      for (let i = 0; i < 5; i++) {
        let h = 0; MOODS.forEach((m, k) => { h += w[m] * pat[k](i, t); });
        leds[i].scale.y = Math.max(0.08, h + (smile[i] - h) * S.hov);
      }
      tint(ledMat.color, C.turq, C.oro, wait); ledMat.color.lerp(_c.set(C.err), err);
      sp.drip(dt, run * 14, [0, root.position.y - 1.4, 0], 0.12, -1.2, C.brasa, 0.7); sp.drip(dt, err * 6, [0, root.position.y + 0.9, 0], 0.15, 0.8, 0x6b6576, 1.8);
      if (buddy) { buddy.position.set(Math.cos(t * 0.8) * 1.5 + S.look.x * 0.3, Math.sin(t * 1.1) * 0.5 + 0.5 + S.look.y * 0.3, 0.3); buddy.rotation.set(t, t * 1.3, 0); buddy.scale.setScalar(1 - idle * 0.5); }
      ques.update(t, wait); zs.update(t, idle); nova.update(dt); loop.update(t, wait > 0.3); sp.update(dt); stars?.update(t);
    },
  };
}

/** Fogata: espíritu del fuego facetado, con cara, bracitos de llama, leña en tipi, piedras y brasas que chisporrotean. */
function fogata(big) {
  const { scene, cam, fire } = stage(true), root = new THREE.Group(); root.position.y = -0.15; scene.add(root);
  const sp = makeSparks(root, { count: big ? 120 : 80 }), smoke = makeSparks(root, { count: 30, size: big ? 16 : 14, gravity: 0.25, drag: 0.3 }), stars = big ? makeStars(root) : null;
  shadow(root, -1.45, 1.9);
  const logMat = flat(C.log, { roughness: 0.95 });
  [-2.4, -1.57, -0.75].forEach((a) => {
    const g = new THREE.Group(); g.position.set(Math.cos(a) * 0.62, -1.4, Math.sin(a) * 0.62); g.rotation.set(0, -a, 0.55);
    const l = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 1.7, 7), logMat), 1.12); l.position.y = 0.8; g.add(l); root.add(g);
  });
  for (const s of [-1, 1]) { const l = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1.9, 7), logMat), 1.12); l.rotation.set(0, s * 0.4, Math.PI / 2); l.position.set(0, -1.38, 0.38 + s * 0.12); root.add(l); }
  for (let i = 0; i < 8; i++) {
    if (i === 2) continue;
    const a = (i / 8) * TAU, s = 0.17 + (i % 3) * 0.04, st = inked(new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), flat(C.stone, { roughness: 1 })), 1.1);
    st.position.set(Math.cos(a) * 1.4, -1.4 + s * 0.3, Math.sin(a) * 0.8); st.rotation.set(a, a * 2, 0); root.add(st);
  }
  const coal = new THREE.Mesh(new THREE.CircleGeometry(0.75, 20), glowMat(0xff5a1c, 0.5)); coal.rotation.x = -Math.PI / 2; coal.position.y = -1.34; root.add(coal);
  const flame = makeFlame(root, { w: 0.82, h: 2.0, seg: 10, rings: 14, layers: [[1, 0xff7a2e, 0.85, 1], [0.72, 0xffb52e, 0.9, 1.4], [0.42, 0xffe9a3, 0.95, 1.9]] });
  flame.g.position.set(0, -1.35, 0);
  const head = new THREE.Group(); root.add(head);
  const face = makeFace(head, { y: 0, z: 0, gap: 0.22, r: 0.075, mouthY: -0.2, overlay: true });
  const armMat = glowMat(0xff9d36, 0.9), arms = [-1, 1].map((s) => {
    const g = new THREE.Group(), c = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.55, 6), armMat); c.position.y = 0.26; g.add(c); root.add(g); return { s, g };
  });
  const ques = makeQuestion(root, 0, 1.25, C.turq), zs = makeZs(root, 0.55, -0.3);
  let stickG = null, mini = null, flies = null;
  if (big) {
    stickG = new THREE.Group(); stickG.position.set(1.6, -1.4, 0.2); stickG.rotation.z = 0.75; root.add(stickG);
    const s = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.7, 6), flat(C.log)), 1.5); s.position.y = 0.85; stickG.add(s);
    mini = inked(new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.1, 3, 8), flat(C.cream)), 1.12); mini.position.y = 1.65; stickG.add(mini);
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(18), 3));
    flies = new THREE.Points(fg, new THREE.PointsMaterial({ size: 9, sizeAttenuation: false, map: dotTex(), color: C.turq, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); flies.frustumCulled = false; root.add(flies);
  }
  const nova = makeNova(root, 1.0), loop = makeLoop(root, 1.4); loop.g.position.y = 0.2;
  const NORMAL = [0xff7a2e, 0xffb52e, 0xffe9a3], DEAD = [0x6b3515, 0x8a4a22, 0xaa6a3a];
  let pop = 0, wave = 0;
  return {
    scene, cam,
    update(S) {
      const { t, dt, w, ev } = S, run = w.running, wait = w.waiting, idle = w.idle, err = w.error;
      const sy = (1.3 * run + 0.95 * wait + 0.5 * idle + 0.42 * err) * (1 + pop * 0.2 + Math.sin(t * 1.3) * 0.05 * idle + S.hov * 0.1) * S.sy;
      const sx = (1.08 * run + wait + 0.72 * idle + 0.58 * err) * S.sx, lean = Math.sin(t * 1.7) * 0.12 * (1 + run) + S.look.x * (0.18 + 0.3 * S.hov) * (1 - idle * 0.7) + wait * Math.sin(t * 3.1) * 0.1;
      const topY = -1.35 + 1.9 * sy;
      if (ev.error) { nova.fire(); nova.g.position.y = -0.3; sp.burst(0, -0.3, 0.3, 30, 3.4, 0xff7a3d, 0.8); }
      if (ev.swap) sp.burst(0, -0.2, 0.4, 10, 1.8, C.oro, 0.8);
      if (ev.boop) { sp.burst(0, -0.2, 0.4, 18, 2.6, C.oro, 2); wave = 1; pop = 0.5; }
      if (ev.crackle) { pop = 0.4; sp.burst(rnd(-0.3, 0.3) + lean * 0.3, topY - 0.3, 0.1, 5, 1.6, C.oro, 1.2); }
      pop = damp(pop, 0, 9, dt); wave = damp(wave, 0, 2.2, dt);
      root.position.y = -0.15 + S.hop * 0.8;
      flame.update(t, { sx, sy, lean, flick: 0.8 + run * 0.7 - err * 0.2 + pop });
      flame.meshes.forEach((m, i) => {
        tint(m.material.color, NORMAL[i], DEAD[i], err); if (i === 2) m.material.color.lerp(_c.set(0xb5f3ee), wait * 0.9);
        m.material.opacity = m.userData.op * (1 - 0.35 * err - 0.25 * idle);
      });
      head.position.set(lean * 0.33 + S.look.x * 0.1 * sx, -1.35 + 0.82 * sy, 0.72 * sx + 0.04); head.rotation.z = lean * 0.2;
      face.update(S, { talk: run * Math.max(0, Math.sin(t * 8)) * 0.2 + idle * (0.1 + 0.12 * Math.sin(t * 1.3)), wobble: wait * Math.sin(t * 14) });
      for (const { s, g } of arms) {
        g.position.set(s * 0.72 * sx + lean * 0.15, -1.35 + 0.55 * sy, 0.25);
        g.rotation.z = -s * (0.8 - idle * 0.3 + (S.hov * 0.7 + wave + run * 0.35) * Math.sin(t * 10 + (s > 0 ? 0 : 1.6)) * 0.5 + wait * (-0.45 + Math.sin(t * 18) * 0.1) + err * 0.6);
      }
      armMat.opacity = 0.9 * (1 - 0.35 * err); tint(armMat.color, 0xff9d36, 0x8a4a22, err);
      zs.update(t, idle);
      coal.material.opacity = 0.3 + Math.sin(t * 2) * 0.12 + run * 0.3 + pop * 0.5; fire.intensity = 3 + run * 4 + pop * 5 + Math.sin(t * 13) * 0.4 * (run + 0.3);
      sp.drip(dt, 3 + run * 16 + wait * 5 - err * 2, [lean * 0.3, -0.3, 0], 0.35 * sx, 1.4 + run * 0.6, err > 0.5 ? 0x884422 : C.oro, 1.5);
      smoke.drip(dt, idle * 2.2 + err * 9, [lean * 0.4, topY, 0], 0.15, 0.6, 0x6b6576, 2.2);
      if (mini) {
        tint(mini.material.color, C.cream, C.toast, run); mini.material.color.lerp(_c.set(C.char), err);
        const p = flies.geometry.attributes.position.array;
        for (let i = 0; i < 6; i++) { const a = t * (0.4 + i * 0.07) + i * 1.9, r = 1.7 + (i % 3) * 0.25; p[i * 3] = Math.cos(a) * r + S.look.x * 0.3 * (i % 2); p[i * 3 + 1] = -0.3 + Math.sin(a * 1.3 + i) * 0.9 + S.look.y * 0.3; p[i * 3 + 2] = Math.sin(a) * 0.6; }
        flies.geometry.attributes.position.needsUpdate = true; flies.material.opacity = 0.5 + Math.sin(t * 3) * 0.3 - idle * 0.3;
      }
      ques.update(t, wait);
      nova.update(dt); loop.update(t, wait > 0.3); sp.update(dt); smoke.update(dt); stars?.update(t);
    },
  };
}

const KINDS = { malvavisco, sonda, fogata };
export const MASCOT_KINDS = Object.keys(KINDS);

/** Estado común que reciben las figuras: ánimo mezclado, expresión, mirada, hover, squash/salto, parpadeo y eventos del fotograma. */
const newState = (big) => ({
  big, t: Math.random() * 10, dt: 0, mood: '', w: { running: 0, waiting: 0, idle: 1, error: 0 }, e: { ...EXPR.idle }, look: { x: 0, y: 0 }, hov: 0,
  sq: 0, sqv: 0, hop: 0, hv: 0, sx: 1, sy: 1, blink: 0, bt: -1, nextBlink: rnd(...MC.blink), nextCrackle: rnd(...MC.crackle), ev: {},
});

/** Avanza el estado un paso: pesos de ánimo, expresión, muelle de squash, salto, parpadeo, mirada y eventos. */
function advance(S, dt, mood, still, input) {
  S.dt = dt; S.ev = { error: false, boop: false, swap: false, crackle: false };
  const changed = S.mood !== mood;
  if (changed) {
    const first = S.mood === ''; S.mood = mood;
    if (!first && !still) { S.ev.swap = true; S.ev.error = mood === 'error'; S.sq = MC.boop.swapSquash; S.sqv = 0; S.hv = MC.boop.swapHop; }
  }
  for (const m of MOODS) S.w[m] = still ? (m === mood ? 1 : 0) : damp(S.w[m], m === mood ? 1 : 0, MC.blend, dt);
  for (const f of Object.keys(EXPR.idle)) S.e[f] = MOODS.reduce((a, m) => a + S.w[m] * EXPR[m][f], 0);
  if (still) { S.look.x = S.look.y = S.hov = S.sq = S.hop = S.blink = 0; S.sx = S.sy = 1; return; }
  if (input.boop) { input.boop = false; S.sq = MC.boop.squash; S.sqv = 0; S.hv = MC.boop.hop; S.ev.boop = true; }
  S.sqv += (-MC.boop.k * S.sq - MC.boop.c * S.sqv) * dt; S.sq += S.sqv * dt;
  if (S.hv !== 0 || S.hop > 0) {
    S.hv -= MC.boop.gravity * dt; S.hop += S.hv * dt;
    if (S.hop <= 0) { if (S.hv < -1.2) { S.sq = clamp(-S.hv * 0.14); S.sqv = 0; } S.hop = 0; S.hv = 0; }
  }
  S.sy = 1 - S.sq * 0.26 + clamp(S.hv * 0.012, -0.1, 0.14); S.sx = 1 / Math.sqrt(S.sy);
  const recent = performance.now() - input.lastMove < MC.wanderAfter * 1000;
  const tx = recent ? input.lx : Math.sin(S.t * 0.35) * 0.7, ty = recent ? input.ly : Math.sin(S.t * 0.5 + 1) * 0.4;
  S.look.x = damp(S.look.x, tx, MC.lookRate, dt); S.look.y = damp(S.look.y, ty, MC.lookRate, dt);
  S.hov = damp(S.hov, input.hover ? 1 : 0, MC.hoverRate, dt);
  if (S.bt >= 0) { S.bt += dt; const p = S.bt / (MC.blinkMs / 1000); S.blink = Math.sin(clamp(p) * Math.PI); if (p >= 1) { S.bt = -1; S.blink = 0; S.nextBlink = Math.random() < 0.2 ? 0.18 : rnd(...MC.blink); } }
  else if ((S.nextBlink -= dt) <= 0) S.bt = 0;
  if ((S.nextCrackle -= dt) <= 0) { S.ev.crackle = true; S.nextCrackle = rnd(...MC.crackle); }
}

/**
 * Anima una mascota sobre un canvas 2D. Reconstruye la figura al cambiar de tipo; reacciona al cursor (mirada), al hover/foco y al clic.
 * @param {HTMLCanvasElement} canvas Destino 2D (ancho/alto = px de pantalla × dpr).
 * @param {() => string} getMood running | waiting | idle | error.
 * @param {() => string} getKind malvavisco | sonda | fogata.
 * @param {() => string} getLevel full | subtle | none.
 * @param {{big?: boolean}} [opts] big: versión grande, con más detalle y accesorios.
 */
export function mascotLoop(canvas, getMood, getKind, getLevel, { big = false } = {}) {
  const ctx = canvas.getContext('2d'), rd = renderer(big ? MC.res.big : MC.res.small), S = newState(big);
  const input = { lx: 0, ly: 0, hover: false, boop: false, lastMove: -1e9 };
  let kind = '', fig = null, last = performance.now(), acc = 0, visible = true, dirty = true, shownMood = '';
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(canvas);
  const host = canvas.closest('button') || canvas;
  addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    input.lx = clamp((e.clientX - (r.left + r.width / 2)) / 300, -1, 1); input.ly = clamp(-(e.clientY - (r.top + r.height / 2)) / 300, -1, 1); input.lastMove = performance.now();
  }, { passive: true });
  host.addEventListener('pointerenter', () => { input.hover = true; });
  host.addEventListener('pointerleave', () => { input.hover = false; });
  host.addEventListener('focusin', () => { input.hover = true; });
  host.addEventListener('focusout', () => { input.hover = false; });
  host.addEventListener('click', () => { input.boop = true; });
  if (host === canvas) canvas.style.cursor = 'pointer';
  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible || document.hidden) return;
    const still = getLevel() === 'none' || calm(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    acc += dt; if (!still && acc < 1 / MC.fps) return;
    const step = still ? 0 : acc, mood = getMood(); acc = 0;
    if (kind !== getKind()) { kind = getKind(); fig = KINDS[kind](big); dirty = true; }
    if (still && !dirty && mood === shownMood) return;
    S.t += step * (getLevel() === 'subtle' ? 0.5 : 1);
    advance(S, step, mood, still, input);
    fig.update(S); dirty = false; shownMood = mood;
    fig.cam.aspect = 1; fig.cam.updateProjectionMatrix(); rd.render(fig.scene, fig.cam);
    ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(rd.domElement, 0, 0, canvas.width, canvas.height);
  }
  requestAnimationFrame(frame);
}
