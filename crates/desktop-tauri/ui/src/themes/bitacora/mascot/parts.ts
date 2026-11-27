/**
 * Piezas compartidas de las figuras de la bitácora en three.js: materiales de cartulina recortada (facetas planas y contorno
 * de tinta), chispas, estrellas, supernova, anillo del bucle, «Zzz», interrogante, llamas con vértices ondulantes, cara y
 * escenario. Solo se importa desde `figures.ts`, que a su vez se carga bajo demanda.
 */
import * as THREE from 'three';
import { clamp, rnd } from './model.ts';
import type { State } from './model.ts';

export const TAU = Math.PI * 2;
export const C = { cream: 0xf6e7c1, gold: 0xe9b948, toast: 0xc4781f, char: 0x241711, hull: 0xd9cdb0, brasa: 0xff9d36, oro: 0xfaca4b, turq: 0x65d2d2, log: 0x8a5a2b, stone: 0x8f8a82, star: 0xf6eed8, err: 0xff7a6b };
const INK = 0x1d0e08;
const _c = new THREE.Color();

type Basic = THREE.MeshBasicMaterial;
type Std = THREE.MeshStandardMaterial;

/** Deja `target` en la mezcla a→b (t 0..1) sin crear objetos por fotograma. */
export const tint = (target: THREE.Color, a: number, b: number, t: number): THREE.Color => target.set(a).lerp(_c.set(b), clamp(t));
/** Mezcla `target` hacia `c` una fracción `t`, desde su valor actual. */
export const lerpTo = (target: THREE.Color, c: number, t: number): THREE.Color => target.lerp(_c.set(c), t);
/** Material plano sin luz. */
export const basic = (color: number, o: THREE.MeshBasicMaterialParameters = {}): Basic => new THREE.MeshBasicMaterial({ color, ...o });
/** Material aditivo translúcido (fuego, haces). */
export const glowMat = (color: number, opacity = 0.9): Basic => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
/** Material facetado con luz. */
export const flat = (color: number, o: THREE.MeshStandardMaterialParameters = {}): Std => new THREE.MeshStandardMaterial({ color, roughness: 0.7, flatShading: true, ...o });

/**
 * Contorno de tinta: casco invertido un poco mayor (estética de recorte).
 *
 * @param mesh malla a contornear.
 * @param k escala del casco de tinta.
 * @returns la misma malla.
 */
export function inked<T extends THREE.Mesh>(mesh: T, k = 1.07): T {
  const o = new THREE.Mesh(mesh.geometry, basic(INK, { side: THREE.BackSide }));
  o.scale.setScalar(k);
  mesh.add(o);
  return mesh;
}

let dot: THREE.CanvasTexture | null = null;
/**
 * Textura circular suave para las partículas (una sola para todas las figuras).
 *
 * @returns la textura compartida.
 */
export function dotTex(): THREE.CanvasTexture {
  if (dot) return dot;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  if (g) {
    const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    r.addColorStop(0, '#fff');
    r.addColorStop(0.4, 'rgba(255,255,255,.75)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 32, 32);
  }
  dot = new THREE.CanvasTexture(c);
  return dot;
}

/** Suelta la textura compartida de las partículas (al liberar el último renderizador). */
export function disposeShared(): void {
  dot?.dispose();
  dot = null;
}

/** Chispas y humo. */
export interface Sparks {
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color: number): void;
  burst(x: number, y: number, z: number, k: number, speed: number, color: number, lift?: number): void;
  drip(dt: number, rate: number, at: readonly [number, number, number], spread: number, up: number, color: number, life?: number): void;
  update(dt: number): void;
}

/**
 * Chispas y humo (puntos aditivos con color por vértice).
 *
 * @param parent grupo donde colgar los puntos.
 * @param o cantidad, tamaño en píxeles, gravedad y rozamiento.
 * @returns sembradores (`emit`, `burst`, `drip`) y el integrador `update`.
 */
export function makeSparks(parent: THREE.Object3D, { count = 64, size = 7, gravity = -0.6, drag = 0.5 } = {}): Sparks {
  const pos = new Float32Array(count * 3).fill(-99), col = new Float32Array(count * 3), vel = new Float32Array(count * 3), base = new Float32Array(count * 3);
  const life = new Float32Array(count), max = new Float32Array(count).fill(1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size, sizeAttenuation: false, map: dotTex(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  pts.frustumCulled = false;
  parent.add(pts);
  let n = 0, acc = 0;
  const emit: Sparks['emit'] = (x, y, z, vx, vy, vz, l, color) => {
    const i = n++ % count, j = i * 3;
    _c.set(color);
    pos[j] = x; pos[j + 1] = y; pos[j + 2] = z; vel[j] = vx; vel[j + 1] = vy; vel[j + 2] = vz;
    base[j] = _c.r; base[j + 1] = _c.g; base[j + 2] = _c.b;
    life[i] = max[i] = l;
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
        life[i] -= dt;
        vel[j + 1] += gravity * dt;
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

/**
 * Estrellas de fondo que titilan (solo versión grande).
 *
 * @param parent grupo donde colgarlas.
 * @returns actualizador con el tiempo en segundos.
 */
export function makeStars(parent: THREE.Object3D): { update(t: number): void } {
  const n = 18, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[i * 3] = rnd(-2.4, 2.4); pos[i * 3 + 1] = rnd(-1.4, 2); pos[i * 3 + 2] = -3; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ size: 5, sizeAttenuation: false, map: dotTex(), color: C.star, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const p = new THREE.Points(geo, m);
  p.frustumCulled = false;
  parent.add(p);
  return { update(t) { m.opacity = 0.55 + Math.sin(t * 1.7) * 0.3; } };
}

/**
 * Supernova: anillo y rayos que se expanden una vez por cada paso a «error».
 *
 * @param parent grupo donde colgarla.
 * @param r radio base del anillo.
 * @returns grupo (para posicionarla), `fire` para dispararla y `update`.
 */
export function makeNova(parent: THREE.Object3D, r: number): { g: THREE.Group; fire(): void; update(dt: number): void } {
  const g = new THREE.Group(), ringMat = glowMat(0xff7a3d, 0), ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 8, 48), ringMat);
  const spikes: { m: THREE.Mesh<THREE.BoxGeometry, Basic>; a: number }[] = [];
  g.add(ring);
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.02), glowMat(0xffd45e, 0));
    g.add(m);
    spikes.push({ m, a: (i / 10) * TAU });
  }
  parent.add(g);
  let t = 1;
  return {
    g,
    fire() { t = 0; },
    update(dt) {
      if (t >= 1) return;
      t = Math.min(1, t + dt / 1.2);
      const e = 1 - Math.pow(1 - t, 3);
      ring.scale.setScalar(0.4 + e * 2.1);
      ringMat.opacity = (1 - t) * 0.9;
      for (const { m, a } of spikes) {
        const d = 0.5 + e * 2.2 * r;
        m.position.set(Math.cos(a) * d, Math.sin(a) * d, 0);
        m.rotation.z = a - Math.PI / 2;
        m.scale.y = 1 + e;
        m.material.opacity = (1 - t) * 0.8;
      }
    },
  };
}

/**
 * Anillo orbital con su marcador: el progreso del bucle mientras espera.
 *
 * @param parent grupo donde colgarlo.
 * @param r radio del anillo.
 * @returns grupo (para posicionarlo) y `update(t, on)`.
 */
export function makeLoop(parent: THREE.Object3D, r: number): { g: THREE.Group; update(t: number, on: boolean): void } {
  const g = new THREE.Group(), ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 6, 64), basic(C.turq, { transparent: true, opacity: 0.55 }));
  const mark = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), basic(C.oro));
  g.add(ring, mark);
  g.visible = false;
  parent.add(g);
  return { g, update(t, on) { g.visible = on; mark.position.set(Math.cos(t * 1.4) * r, Math.sin(t * 1.4) * r, 0); } };
}

/**
 * «Zzz» que suben y se desvanecen mientras duerme.
 *
 * @param parent grupo donde colgarlas.
 * @param x posición horizontal de origen.
 * @param y posición vertical de origen.
 * @returns actualizador con el tiempo y el peso del ánimo `idle`.
 */
export function makeZs(parent: THREE.Object3D, x: number, y: number): { update(t: number, wt: number): void } {
  const sh = new THREE.Shape();
  const pts: [number, number][] = [[-0.5, 0.5], [0.5, 0.5], [0.5, 0.3], [-0.15, -0.3], [0.5, -0.3], [0.5, -0.5], [-0.5, -0.5], [-0.5, -0.3], [0.15, 0.3], [-0.5, 0.3]];
  pts.forEach(([px, py], i) => (i ? sh.lineTo(px, py) : sh.moveTo(px, py)));
  const geo = new THREE.ShapeGeometry(sh);
  const zs = [0, 1, 2].map(() => new THREE.Mesh(geo, basic(C.star, { transparent: true, opacity: 0, depthWrite: false })));
  const g = new THREE.Group();
  g.add(...zs);
  g.position.set(x, y, 0.3);
  parent.add(g);
  return {
    update(t, wt) {
      g.visible = wt > 0.02;
      zs.forEach((z, i) => {
        const p = (t * 0.32 + i / 3) % 1;
        z.position.set(p * 0.5 + Math.sin(p * 6) * 0.07, p * 0.95, 0);
        z.rotation.z = -0.2 + Math.sin(p * 5) * 0.12;
        z.scale.setScalar(0.12 + p * 0.14);
        z.material.opacity = (1 - p) * clamp(p * 6) * wt;
      });
    },
  };
}

/**
 * Interrogante que flota mientras espera permiso.
 *
 * @param parent grupo donde colgarlo.
 * @param x posición horizontal.
 * @param y posición vertical base.
 * @param color color del signo.
 * @returns actualizador con el tiempo y el peso del ánimo `waiting`.
 */
export function makeQuestion(parent: THREE.Object3D, x: number, y: number, color: number = C.turq): { update(t: number, wt: number): void } {
  const g = new THREE.Group(), m = basic(color, { transparent: true });
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.037, 6, 14, Math.PI * 1.5), m);
  hook.rotation.z = -Math.PI / 2;
  const stem = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.1, 0.03), m);
  stem.position.set(0, -0.19, 0);
  const point = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), m);
  point.position.set(0, -0.36, 0);
  g.add(hook, stem, point);
  g.position.set(x, y, 0.3);
  parent.add(g);
  return {
    update(t, wt) {
      g.visible = wt > 0.02;
      g.scale.setScalar(0.7 + wt * 0.5);
      g.position.y = y + Math.sin(t * 3) * 0.06;
      g.rotation.z = Math.sin(t * 2.2) * 0.12;
      m.opacity = wt;
    },
  };
}

/** Malla de una capa de llama con los datos de su ondulación. */
export type FlameMesh = THREE.Mesh<THREE.LatheGeometry, Basic> & { userData: { base: Float32Array; top: number; f: number; ph: number; op: number } };
/** Forma de la llama en un fotograma. */
export interface FlameShape { sx?: number; sy?: number; lean?: number; flick?: number }

/**
 * Llama de varias capas (Lathe) con vértices ondulantes.
 *
 * @param parent grupo donde colgarla.
 * @param o ancho, alto, segmentos, anillos y capas `[escala, color, opacidad, frecuencia]`.
 * @returns grupo, mallas de las capas y `update` con la forma del fotograma.
 */
export function makeFlame(parent: THREE.Object3D, { w = 0.7, h = 1.6, seg = 10, rings = 14, layers }: { w?: number; h?: number; seg?: number; rings?: number; layers: readonly (readonly [number, number, number, number?])[] }): { g: THREE.Group; meshes: FlameMesh[]; update(t: number, s: FlameShape): void } {
  const g = new THREE.Group();
  parent.add(g);
  const meshes = layers.map(([s, color, op, f], li) => {
    const top = h * (0.6 + 0.4 * s), pts: THREE.Vector2[] = [];
    for (let i = 0; i < rings; i++) { const p = i / (rings - 1); pts.push(new THREE.Vector2(Math.max(Math.sin(Math.pow(p, 0.65) * Math.PI) * w * s * (1 - p * 0.3), 0.0001), p * top)); }
    const geo = new THREE.LatheGeometry(pts, seg), m = new THREE.Mesh(geo, glowMat(color, op)) as FlameMesh;
    m.frustumCulled = false;
    m.userData = { base: Float32Array.from(geo.attributes.position.array), top, f: f || 1, ph: li * 1.7, op };
    g.add(m);
    return m;
  });
  return {
    g,
    meshes,
    update(t, { sx = 1, sy = 1, lean = 0, flick = 1 }) {
      for (const m of meshes) {
        const { base, top, f, ph } = m.userData, a = m.geometry.attributes.position.array as Float32Array;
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

/** Cara compartida de una figura. */
export interface Face { g: THREE.Group; update(S: State, x?: { talk?: number; wobble?: number }): void }

/**
 * Cara compartida: ojos con brillo, cejas, mejillas y boca (sonrisa/ceño continua, boca abierta con lengua, ojos en X).
 *
 * @param parent grupo donde colgarla.
 * @param o posición (`y`, `z`), separación de ojos, radio, altura de la boca y si se pinta por encima de todo.
 * @returns grupo y `update` con el estado común y los extras de boca.
 */
export function makeFace(parent: THREE.Object3D, { y, z, gap, r, mouthY, overlay = false }: { y: number; z: number; gap: number; r: number; mouthY: number; overlay?: boolean }): Face {
  const o = overlay ? { transparent: true, depthTest: false } : {}, dark = basic(0x2a1a12, o), white = basic(0xffffff, o);
  const g = new THREE.Group();
  parent.add(g);
  const eyes: { s: number; eg: THREE.Group; ball: THREE.Mesh; cross: THREE.Group; brow: THREE.Mesh; cheek: THREE.Mesh<THREE.CircleGeometry, Basic> }[] = [];
  for (const s of [-1, 1]) {
    const eg = new THREE.Group(), ball = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), dark);
    ball.scale.z = 0.5;
    const gl = new THREE.Mesh(new THREE.SphereGeometry(r * 0.34, 8, 6), white);
    gl.position.set(-r * 0.3, r * 0.38, r * 0.45);
    const gl2 = new THREE.Mesh(new THREE.SphereGeometry(r * 0.17, 6, 5), white);
    gl2.position.set(r * 0.32, -r * 0.3, r * 0.45);
    eg.add(ball, gl, gl2);
    const cross = new THREE.Group();
    for (const a of [0.78, -0.78]) { const b = new THREE.Mesh(new THREE.BoxGeometry(r * 3, r * 0.55, r * 0.4), basic(0xf2dcc0, o)); b.rotation.z = a; cross.add(b); }
    cross.scale.setScalar(0.001);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(r * 2.7, r * 0.5, r * 0.4), dark);
    const cheek = new THREE.Mesh(new THREE.CircleGeometry(r * 1.3, 14), basic(0xe8806a, { transparent: true, opacity: 0.5, depthTest: !overlay }));
    g.add(eg, cross, brow, cheek);
    eyes.push({ s, eg, ball, cross, brow, cheek });
  }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(r * 1.7, r * 0.3, 6, 14, Math.PI), dark);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(1, 14), basic(0x3a1208, o)), tongue = new THREE.Mesh(new THREE.CircleGeometry(1, 10), basic(0xe8806a, o));
  g.add(mouth, hole, tongue);
  if (overlay) g.traverse((m) => { if (m instanceof THREE.Mesh) m.renderOrder = 20; });
  return {
    g,
    update(S, x = {}) {
      const e = S.e, open = clamp(e.open * (1 - S.blink) + S.hov * 0.12, 0, 1.25), k = 1 - S.w.idle * 0.6;
      const lx = S.look.x * r * 0.9 * k, ly = S.look.y * r * 0.7 * k;
      for (const q of eyes) {
        q.eg.position.set(q.s * gap + lx, y + ly, z);
        q.eg.visible = e.x < 0.5;
        q.ball.scale.y = Math.max(0.06, open);
        q.cross.position.set(q.s * gap, y, z + r * 0.4);
        q.cross.scale.setScalar(Math.max(0.001, e.x));
        q.brow.position.set(q.s * gap + lx * 0.4, y + r * 3 + Math.max(0, e.brow) * r * 0.8 + ly * 0.5 - (1 - Math.min(1, open)) * r * 0.6, z + r * 0.2);
        q.brow.rotation.z = -q.s * e.brow * 0.55;
        q.cheek.position.set(q.s * (gap + r * 1.8), y - r * 2.2, z - r * 0.3);
        q.cheek.material.opacity = e.cheek * 0.55 * (1 - e.x);
      }
      const smile = clamp(e.smile + S.hov * 0.45, -1, 1), m = clamp(e.mouth + S.hov * 0.25 + (x.talk || 0), 0, 1), ms = -smile;
      mouth.scale.set(1 + (x.wobble || 0) * 0.2, Math.abs(ms) < 0.08 ? (ms < 0 ? -0.08 : 0.08) : ms, 1);
      mouth.position.set(0, mouthY, z + r * 0.2);
      hole.scale.set(r * 1.4 * (1 - 0.3 * Math.abs(smile)), Math.max(0.001, r * 1.6 * m), 1);
      hole.position.set(0, mouthY - r * 0.5 * m - r * 0.2 * Math.max(0, smile), z + r * 0.15);
      hole.visible = m > 0.04;
      tongue.scale.set(hole.scale.x * 0.55, hole.scale.y * 0.45, 1);
      tongue.position.set(0, hole.position.y - hole.scale.y * 0.45, z + r * 0.17);
      tongue.visible = m > 0.18;
    },
  };
}

/**
 * Escenario común: cámara, luz ambiente, luz principal, contraluz turquesa y, si hay fuego, su luz puntual.
 *
 * @param withFire `true` para añadir la luz de la hoguera.
 * @returns escena, cámara y la luz del fuego (o `null`).
 */
export function stage(withFire = false): { scene: THREE.Scene; cam: THREE.PerspectiveCamera; fire: THREE.PointLight | null } {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
  cam.position.set(0, -0.05, 7.4);
  scene.add(new THREE.AmbientLight(0xffe7c4, 0.8));
  const key = new THREE.DirectionalLight(0xfff0d4, 2.4);
  key.position.set(-3, 4, 5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x65d2d2, 1.5);
  rim.position.set(4, 2, -3);
  scene.add(rim);
  let fire: THREE.PointLight | null = null;
  if (withFire) { fire = new THREE.PointLight(0xff8a3a, 4, 6, 1.6); fire.position.set(0, -0.6, 1.8); scene.add(fire); }
  return { scene, cam, fire };
}

/**
 * Sombra suave bajo la figura (da peso al recorte).
 *
 * @param parent grupo donde colgarla.
 * @param y altura del suelo.
 * @param w ancho de la elipse.
 * @returns la malla de la sombra.
 */
export function shadow(parent: THREE.Object3D, y: number, w: number): THREE.Mesh<THREE.CircleGeometry, Basic> {
  const m = new THREE.Mesh(new THREE.CircleGeometry(1, 24), basic(0x000000, { transparent: true, opacity: 0.28, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  m.scale.set(w, w * 0.3, 1);
  parent.add(m);
  return m;
}

/**
 * Libera geometrías, materiales y texturas propias de una escena.
 *
 * @param scene escena a soltar.
 */
export function disposeScene(scene: THREE.Scene): void {
  const mats = new Set<THREE.Material>(), geos = new Set<THREE.BufferGeometry>();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh || o instanceof THREE.Points)) return;
    geos.add(o.geometry);
    (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => mats.add(m));
  });
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
}

/** Figura lista para pintar: su escena, su cámara y el paso que traduce el estado común a su cuerpo. */
export interface Rig { scene: THREE.Scene; cam: THREE.PerspectiveCamera; update(S: State): void }

export type { State };
