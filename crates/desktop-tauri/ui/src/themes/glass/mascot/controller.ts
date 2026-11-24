/**
 * Controlador de la mascota de Neo Wiwo: el Thinking Orb en three.js con cara, antena con inercia y carácter propio por
 * variante (orb, prism, lens). Port de `prototypes/neo-revamp/mascot.js`. Se importa bajo demanda desde `Mascot.svelte`,
 * así que ni three.js ni anime.js entran en el JS inicial. Un solo `requestAnimationFrame` sirve a todas las mascotas.
 */
import { animate } from 'animejs';
import * as THREE from 'three';
import type { MotionLevel } from '../../../lib/motion/engine.ts';
import { MOTION, EXPRESSIVE } from '../motion.config.ts';
import { FACE_FS, FACE_VS } from './face.ts';
import { PRESETS, lookGoal, nextBlinkAt, pointerVector, type OrbKind, type OrbMood, type Pose } from './model.ts';
import { LIME, SHARD_FS, SHARD_VS, SPHERE_FS, SPHERE_VS, dustPoints, makeRenderer, ringSet, shardGeometry } from './orb.ts';

const C = MOTION.mascot;
const FACE_Z: Readonly<Record<OrbKind, number>> = { orb: 1.03, prism: 1.04, lens: 0.7 };
const KIND_ID: Readonly<Record<OrbKind, number>> = { orb: 0, prism: 1, lens: 2 };
const INK = new THREE.Color(0x13134d);
const CREAM = new THREE.Color(0xfff6ea);
const UP = new THREE.Vector3(0, 1, 0);

/** Valores animados: la pose más los impulsos de gestos (`hop`, `sq`, `kick`...) que mueven los tweens. */
interface Live extends Pose { time: number; press: number; hop: number; sq: number; kick: number; pop: number; yawn: number; flash: number; hover: number }

/** Estado que no se anima con tweens: mirada, parpadeo, sueño y muelle de la antena. */
interface Runtime {
  kind: OrbKind; mood: OrbMood; look: THREE.Vector2; tilt: number; sleep: number; awake: boolean;
  blinkAt: number; blinkT: number; dbl: boolean; bx: number; by: number; bvx: number; bvy: number;
}

export interface MascotOptions {
  kind: OrbKind;
  mood: OrbMood;
  /** Versión grande: añade chispas orbitando. */
  rich: boolean;
  /** Tamaño del hueco; fija los fotogramas por segundo. */
  size: 'md' | 'sm';
  /** Nivel de movimiento efectivo en este momento. */
  level: () => MotionLevel;
  /** Distancia de la cámara (más lejos, el orbe se ve más chico dentro del lienzo). */
  cam?: number;
}

/** Mascota sobre un canvas: lo que la interfaz necesita para cambiar su estado o soltarla. */
export interface MascotHandle {
  /** Lleva la mascota a un estado con la curva expresiva y su gesto de entrada; sin movimiento cambia de golpe. */
  setMood(mood: OrbMood): void;
  /** Cambia de variante (orb, prism o lens). */
  setKind(kind: OrbKind): void;
  /** Salto con anticipación, estiramiento y aplastamiento. */
  hop(strength?: number): void;
  /** Libera el bucle, los oyentes, las animaciones y el contexto WebGL. */
  destroy(): void;
}

/* ───────── puntero y bucle compartidos ───────── */

const pointer = { x: -1e4, y: -1e4, t: -1e9 };
let pointerUsers = 0;

const onPointer = (e: PointerEvent): void => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.t = performance.now();
};

interface Loop { canvas: HTMLCanvasElement; fps: number; level: () => MotionLevel; last: number; visible: boolean; draw: (now: number, dt: number) => void }

const loops = new Set<Loop>();
let raf = 0;

/** Un solo bucle para todas las mascotas; se detiene solo cuando no queda ninguna. */
function pump(now: number): void {
  raf = loops.size > 0 ? requestAnimationFrame(pump) : 0;
  if (document.hidden) return;
  for (const l of loops) {
    const level = l.level();
    const fps = level === 'none' ? 1 : level === 'subtle' ? l.fps / 2 : l.fps;
    const gap = now - l.last;
    if (!l.visible || !l.canvas.isConnected || gap < 1000 / fps) continue;
    l.last = now;
    l.draw(now, Math.min(gap / 1000, 0.05));
  }
}

/**
 * Registra un bucle de dibujo y empieza a escuchar el puntero si es el primero.
 *
 * @param l bucle con su lienzo, sus fotogramas por segundo y su función de dibujo.
 * @returns baja del bucle: lo quita y suelta el puntero y el `requestAnimationFrame` si era el último.
 */
function addLoop(l: Loop): () => void {
  if (pointerUsers++ === 0) addEventListener('pointermove', onPointer, { passive: true });
  loops.add(l);
  if (raf === 0) raf = requestAnimationFrame(pump);
  const watch = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([e]) => { l.visible = e.isIntersecting; }) : null;
  watch?.observe(l.canvas);
  return () => {
    watch?.disconnect();
    loops.delete(l);
    if (--pointerUsers === 0) {
      removeEventListener('pointermove', onPointer);
      pointer.t = -1e9;
    }
    if (loops.size === 0) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
}

/** Número de bucles vivos (para las pruebas). */
export const liveLoops = (): number => loops.size;

/** Mascotas con contexto WebGL abierto. */
let contexts = 0;

/* ───────── escena ───────── */

/** Sprite con un glifo (?, z, ✦) para los gestos de estado; se repinta al cargar la fuente. */
function glyph(char: string, color: string, size: number, alive: () => boolean): THREE.Sprite {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const tex = new THREE.CanvasTexture(cv);
  const draw = (): void => {
    const g = cv.getContext('2d');
    if (!g || !alive()) return;
    g.clearRect(0, 0, 128, 128);
    g.font = '800 104px "Plus Jakarta Sans", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(char, 64, 70);
    tex.needsUpdate = true;
  };
  draw();
  void document.fonts?.ready.then(draw);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
  sprite.scale.setScalar(size);
  sprite.renderOrder = 12;
  return sprite;
}

/** Todo lo que el dibujo toca en cada fotograma. */
interface Rig {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera;
  u: Record<'uTime' | 'uWobble' | 'uJit' | 'uErr' | 'uGlow' | 'uSpeed' | 'uAlpha', THREE.IUniform<number>>;
  fu: Record<string, THREE.IUniform>; su: { uF: THREE.IUniform<number> };
  bodies: Record<OrbKind, THREE.Mesh>; shards: THREE.Mesh; rings: ReturnType<typeof ringSet>; dust: ReturnType<typeof dustPoints>;
  head: THREE.Group; face: THREE.Mesh; shutter: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>; root: THREE.Group;
  bulbMat: THREE.MeshBasicMaterial; halo: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>; bulb: THREE.Mesh; crown: THREE.Mesh; stem: THREE.Mesh;
  dots: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[]; qm: THREE.Sprite; zs: THREE.Sprite[]; stars: THREE.Sprite[]; sparks: THREE.Sprite[];
  shadows: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>[];
}

/** Cuerpos según la variante: esfera, icosaedro facetado y lente achatada. */
function buildBodies(material: THREE.ShaderMaterial): Record<OrbKind, THREE.Mesh> {
  const prism = new THREE.IcosahedronGeometry(1, 1);
  prism.computeVertexNormals();
  const lens = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), material);
  lens.scale.set(1.1, 1.1, 0.68);
  return { orb: new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), material), prism: new THREE.Mesh(prism, material), lens };
}

/** Antena, bombilla, corona y halo del orbe. */
function buildAntenna(scene: THREE.Scene): Pick<Rig, 'bulbMat' | 'halo' | 'bulb' | 'crown' | 'stem'> {
  const bulbMat = new THREE.MeshBasicMaterial({ color: LIME });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0.25, depthWrite: false }));
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.115, 18, 14), bulbMat);
  const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), bulbMat);
  const stemGeo = new THREE.CylinderGeometry(0.016, 0.016, 1, 6);
  stemGeo.translate(0, 0.5, 0);
  const stem = new THREE.Mesh(stemGeo, new THREE.MeshBasicMaterial({ color: 0x2525c8 }));
  scene.add(stem, bulb, halo, crown);
  return { bulbMat, halo, bulb, crown, stem };
}

/** Gestos de estado: puntos de trabajo, interrogación, zetas, estrellas de error, chispas y sombras. */
function buildGestures(scene: THREE.Scene, rich: boolean, alive: () => boolean): Pick<Rig, 'dots' | 'qm' | 'zs' | 'stars' | 'sparks' | 'shadows'> {
  const dots = [0.05, 0.075, 0.105].map((r, i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0 }));
    m.position.set(0.98 + i * 0.27, 1.02 + i * 0.25, 0.3);
    return m;
  });
  const qm = glyph('?', '#4242ff', 0.78, alive);
  qm.position.set(1.08, 1.3, 0.4);
  const zs = [0, 1, 2].map(() => glyph('z', '#6e6eff', 0.4, alive));
  const stars = [0, 1, 2].map(() => glyph('✦', '#3bff00', 0.36, alive));
  const sparks = rich
    ? Array.from({ length: 7 }, (_, i) => {
        const s = glyph('✦', i % 2 ? '#d8d8ff' : '#3bff00', 0.2 + (i % 3) * 0.06, alive);
        const a = (i / 7) * 6.283 + 0.4;
        const r = 1.55 + (i % 3) * 0.2;
        s.position.set(Math.cos(a) * r, Math.sin(a) * r * 0.8, 0.2);
        s.userData = { ph: i * 1.3, a, r };
        return s;
      })
    : [];
  const shadows = ([[1.0, 0.07], [0.62, 0.1]] as const).map(([s, o]) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(s, 40), new THREE.MeshBasicMaterial({ color: 0x292929, transparent: true, opacity: o, depthWrite: false }));
    m.scale.y = 0.26;
    m.position.set(0, -1.55, -0.5);
    return m;
  });
  scene.add(...dots, qm, ...zs, ...stars, ...sparks, ...shadows);
  return { dots, qm, zs, stars, sparks, shadows };
}

/**
 * Monta la escena completa de la mascota.
 *
 * @param canvas lienzo con `width`/`height` de render.
 * @param opts opciones de la mascota.
 * @param alive indica si la mascota sigue viva (los glifos no se repintan después de soltarla).
 * @returns el aparejo con todo lo que el dibujo necesita.
 * @throws Error si el navegador no ofrece WebGL.
 */
function buildRig(canvas: HTMLCanvasElement, opts: MascotOptions, alive: () => boolean): Rig {
  const renderer = makeRenderer(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, canvas.width / canvas.height, 0.1, 50);
  camera.position.set(0, 0.1, opts.cam ?? 7);
  camera.lookAt(0, 0, 0);
  const u = {
    uTime: { value: 0 }, uWobble: { value: 1 }, uJit: { value: 0 }, uErr: { value: 0 }, uGlow: { value: 1 }, uSpeed: { value: 1 }, uAlpha: { value: 1 },
  };
  const bodies = buildBodies(new THREE.ShaderMaterial({ vertexShader: SPHERE_VS, fragmentShader: SPHERE_FS, uniforms: u, transparent: true }));
  const su = { uF: { value: 0 } };
  const shardMat = new THREE.ShaderMaterial({
    vertexShader: SHARD_VS, fragmentShader: SHARD_FS, side: THREE.DoubleSide, transparent: true,
    uniforms: { uTime: u.uTime, uErr: u.uErr, uGlow: u.uGlow, uSpeed: u.uSpeed, uF: su.uF },
  });
  const shards = new THREE.Mesh(shardGeometry(), shardMat);
  const rings = ringSet();
  const dust = dustPoints(opts.rich ? 110 : 60);
  dust.material.uniforms.uPx.value = canvas.height / 90;
  const fu = {
    uTime: u.uTime, uBlink: { value: 0 }, uLid: { value: 0 }, uSize: { value: 1 }, uHappy: { value: 0 }, uOpen: { value: 0 }, uBrow: { value: 0 },
    uJoy: { value: 0 }, uErr: u.uErr, uKind: { value: KIND_ID[opts.kind] }, uAlpha: { value: 1 }, uLook: { value: new THREE.Vector2() }, uInk: { value: new THREE.Color(INK) },
  };
  const face = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.7), new THREE.ShaderMaterial({ vertexShader: FACE_VS, fragmentShader: FACE_FS, uniforms: fu, transparent: true, depthTest: false, depthWrite: false }));
  face.renderOrder = 10;
  const shutter = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.016, 8, 72), new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0.85, depthTest: false }));
  shutter.renderOrder = 11;
  const head = new THREE.Group();
  head.add(face, shutter);
  const root = new THREE.Group();
  root.add(bodies.orb, bodies.prism, bodies.lens, shards, rings.grp, dust, head);
  scene.add(root);
  return { renderer, scene, camera, u, fu, su, bodies, shards, rings, dust, head, face, shutter, root, ...buildAntenna(scene), ...buildGestures(scene, opts.rich, alive) };
}

/** Libera geometrías, materiales, texturas y el contexto WebGL de un aparejo. */
function disposeRig(rig: Rig): void {
  rig.scene.traverse((o) => {
    const obj = o as THREE.Mesh;
    obj.geometry?.dispose();
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      (m as THREE.SpriteMaterial).map?.dispose();
      m.dispose();
    }
  });
  rig.renderer.dispose();
  rig.renderer.forceContextLoss();
}

/* ───────── dibujo ───────── */

const clamp01 = (v: number): number => THREE.MathUtils.clamp(v, 0, 1);

/** Ajusta una variante visible: cuerpo, accesorio, cara y obturador a la vez. */
function applyKind(rig: Rig, kind: OrbKind): void {
  for (const k of Object.keys(rig.bodies) as OrbKind[]) rig.bodies[k].visible = k === kind;
  rig.face.position.z = FACE_Z[kind];
  rig.shutter.position.z = FACE_Z[kind] + 0.012;
  rig.fu.uKind.value = KIND_ID[kind];
  rig.shutter.visible = kind === 'lens';
  rig.bulb.visible = rig.stem.visible = rig.halo.visible = kind === 'orb';
  rig.crown.visible = kind === 'prism';
}

/** Parpadeo con ritmo irregular y parpadeo doble ocasional; devuelve la apertura del parpadeo (0 abierto, 1 cerrado). */
function blinkValue(rt: Runtime, t: number, dt: number): number {
  if (rt.blinkT < 0 && t >= rt.blinkAt) {
    rt.blinkT = 0;
    rt.dbl = Math.random() < C.blink.double;
  }
  if (rt.blinkT < 0) return 0;
  rt.blinkT += dt / C.blink.dur;
  const v = Math.sin(Math.min(rt.blinkT, 1) * Math.PI);
  if (rt.blinkT >= 1) {
    rt.blinkT = -1;
    rt.blinkAt = nextBlinkAt(t, rt.dbl, Math.random());
    rt.dbl = false;
  }
  return v;
}

/** Antena y corona: muelle con inercia que sigue al cuerpo (follow-through). */
function spring(rt: Runtime, dt: number, tx: number, ty: number): void {
  const k = C.antenna.stiffness;
  const c = C.antenna.damping;
  const n = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    rt.bvx += ((tx - rt.bx) * k - rt.bvx * c) * h;
    rt.bvy += ((ty - rt.by) * k - rt.bvy * c) * h;
    rt.bx += rt.bvx * h;
    rt.by += rt.bvy * h;
  }
}

/** Mueve la mirada, el sueño y el parpadeo; devuelve el parpadeo de este fotograma. */
function updateLife(rt: Runtime, canvas: HTMLCanvasElement, t: number, dt: number, now: number): number {
  const r = canvas.getBoundingClientRect();
  const to = pointerVector(pointer.x - (r.left + r.width / 2), pointer.y - (r.top + r.height / 2));
  rt.awake = now - pointer.t < C.look.wake * 1000;
  const [lx, ly] = lookGoal(rt.mood, t, rt.awake, to);
  const f = 1 - Math.exp(-C.look.follow * dt);
  rt.look.x += (lx - rt.look.x) * f;
  rt.look.y += (ly - rt.look.y) * f;
  const sleepGoal = rt.mood === 'idle' && !rt.awake ? 1 : 0;
  rt.sleep += (sleepGoal - rt.sleep) * (1 - Math.exp(-(sleepGoal ? 0.9 : 6) * dt));
  return blinkValue(rt, t, dt);
}

/** Uniformes de la cara a partir de la pose viva. */
function applyFace(rig: Rig, st: Live, rt: Runtime, t: number, blink: number): void {
  const { fu } = rig;
  const joy = clamp01((st.hover * 0.85 + st.flash) * (1 - st.err));
  const zzz = rt.sleep * st.zz;
  (fu.uLook.value as THREE.Vector2).set(rt.look.x, rt.look.y);
  fu.uBlink.value = Math.max(blink, rt.sleep * 0.97 * (0.92 + Math.sin(t * 1.3) * 0.08));
  fu.uLid.value = clamp01(st.lid);
  fu.uSize.value = st.size + st.pop;
  fu.uHappy.value = st.happy + st.hover * 0.45 * (1 - st.err);
  fu.uOpen.value = clamp01(st.open + st.yawn + zzz * (0.18 + Math.sin(t * 1.3) * 0.08));
  fu.uBrow.value = st.brow * (1 - rt.sleep * 0.6) + st.pop * 1.5;
  fu.uJoy.value = joy;
  (fu.uInk.value as THREE.Color).copy(INK).lerp(CREAM, clamp01(st.fracture * 2.5));
}

/** Cuerpo, anillos, nube y esquirlas; devuelve la escala vertical y la del cuerpo para anclar la antena. */
function applyBody(rig: Rig, st: Live, rt: Runtime, t: number): { sy: number; bs: number; bob: number; squash: number } {
  const { u, root, bodies, rings, dust } = rig;
  u.uTime.value = t;
  u.uWobble.value = st.wobble;
  u.uJit.value = st.jit;
  u.uErr.value = st.err;
  u.uGlow.value = st.glow;
  u.uSpeed.value = st.speed;
  const breath = 1 + Math.sin(t * (1.15 + st.speed * 0.45)) * 0.022 * (1 + st.glow) + Math.sin(t * 0.55) * 0.01;
  const core = Math.max(0, 1 - st.fracture * 1.6);
  const squash = st.sq + st.press * 0.18 - st.hover * 0.1;
  const sx = (1 + squash * 0.17) * st.scale;
  const sy = (1 - squash * 0.17) * st.scale;
  root.scale.set(sx, sy, sx);
  const bob = Math.sin(t * 0.8) * 0.045 + (rt.mood === 'running' ? Math.abs(Math.sin(t * 5.2)) * 0.03 : 0);
  root.position.y = st.hop + bob;
  root.rotation.z = rt.tilt;
  root.rotation.y = Math.sin(t * 0.3) * 0.12 + rt.look.x * 0.18;
  root.rotation.x = -rt.look.y * 0.1;
  rig.head.rotation.y = rt.look.x * 0.4;
  rig.head.rotation.x = -rt.look.y * 0.28;
  const bs = breath * (0.5 + core * 0.5);
  bodies.orb.scale.setScalar(bs);
  bodies.prism.scale.setScalar(bs * 1.04);
  bodies.prism.rotation.y = t * 0.15;
  bodies.lens.scale.set(1.1 * bs, 1.1 * bs, 0.68 * bs);
  u.uAlpha.value = clamp01(core * 1.4 + st.fracture * 0.42);
  rig.su.uF.value = st.fracture;
  rig.shards.visible = st.fracture > 0.005;
  rig.shards.rotation.y = t * 0.12 * st.fracture;
  rings.grp.rotation.y = t * 0.35 * st.ringSpeed;
  rings.grp.rotation.z = Math.sin(t * 0.4) * 0.15;
  rings.blue.material.opacity = 0.62 * st.ring;
  rings.lime.material.opacity = 0.6 * st.ring;
  rings.blue.rotation.z = t * 0.9 * st.ringSpeed;
  rings.lime.rotation.x = 0.5 + t * 0.7 * st.ringSpeed;
  const ph = (t * 0.55) % 1;
  rings.ask.scale.setScalar(0.75 + ph * 0.6);
  rings.ask.position.y = 1.0 + ph * 0.55;
  rings.ask.material.opacity = st.ask * (1 - ph) * 0.8;
  dust.material.uniforms.uTime.value = t;
  dust.material.uniforms.uDust.value = st.dust;
  rig.shutter.rotation.z = t * (0.5 + st.speed * 0.4);
  rig.shutter.material.opacity = 0.35 + 0.5 * clamp01(st.glow);
  return { sy, bs, bob, squash };
}

/** Antena y corona: la base sigue al cuerpo y el extremo llega tarde y se pasa. */
function applyAntenna(rig: Rig, st: Live, rt: Runtime, t: number, dt: number, still: boolean, sy: number, bs: number): void {
  const { stem, bulb, halo, crown, bulbMat } = rig;
  const topY = rig.root.position.y + 0.98 * sy * bs;
  const topX = -Math.sin(rt.tilt) * 0.98;
  const rest = rt.kind === 'prism' ? 0.5 : 0.52;
  const tx = topX - Math.sin(rt.tilt) * rest;
  const ty = topY + Math.cos(rt.tilt) * rest;
  if (still) {
    rt.bx = tx; rt.by = ty; rt.bvx = rt.bvy = 0;
  } else {
    spring(rt, dt, tx, ty);
  }
  const dx = rt.bx - topX;
  const dy = rt.by - topY;
  const len = Math.hypot(dx, dy) || 1e-4;
  stem.position.set(topX, topY, 0);
  stem.scale.y = len;
  stem.quaternion.setFromUnitVectors(UP, new THREE.Vector3(dx / len, dy / len, 0));
  const pulse = 0.5 + 0.5 * Math.sin(t * st.bulbRate);
  const color = new THREE.Color(LIME).lerp(new THREE.Color(0x6e6eff), clamp01(1 - st.bulb)).lerp(new THREE.Color(0xff4a3d), st.err);
  bulbMat.color.copy(color);
  halo.material.color.copy(color);
  halo.material.opacity = (0.12 + 0.3 * pulse) * st.bulb;
  bulb.position.set(rt.bx, rt.by, 0);
  halo.position.copy(bulb.position);
  halo.scale.setScalar(1 + pulse * 0.4);
  crown.position.set(rt.bx, rt.by + 0.1, 0);
  crown.rotation.y = t * (0.8 + st.speed * 0.6);
  crown.rotation.z = rt.bvx * 0.08;
  crown.scale.setScalar(0.85 + pulse * 0.25 * st.bulb);
}

/** Gestos de estado: puntos de trabajo, interrogación, zetas, estrellas y chispas; y las sombras del suelo. */
function applyGestures(rig: Rig, st: Live, rt: Runtime, t: number, bob: number, squash: number): void {
  const zzz = rt.sleep * st.zz;
  rig.dots.forEach((d, i) => {
    const w = clamp01(Math.sin(t * 5 - i * 0.9) * 0.5 + 0.7);
    d.material.opacity = st.dots * w;
    d.scale.setScalar(0.75 + w * 0.45);
  });
  rig.qm.material.opacity = st.qm * clamp01(0.7 + Math.sin(t * 3) * 0.3);
  rig.qm.position.y = 1.3 + st.hop + Math.sin(t * 3) * 0.05;
  rig.qm.material.rotation = Math.sin(t * 2.2) * 0.2;
  rig.zs.forEach((z, i) => {
    const p = (t * 0.28 + i / 3) % 1;
    z.position.set(0.8 + p * 0.55 + i * 0.05, 0.75 + p * 1.0, 0.3);
    z.scale.setScalar(0.22 + p * 0.3);
    z.material.opacity = zzz * Math.sin(p * Math.PI) * 0.9;
  });
  rig.stars.forEach((s, i) => {
    const a = t * 3.4 + (i * 6.283) / 3;
    s.position.set(Math.cos(a) * 0.72, 1.12 + st.hop + Math.sin(a) * 0.16, Math.sin(a) * 0.5 + 0.4);
    s.material.opacity = st.stars * 0.95;
    s.material.rotation = a;
  });
  for (const s of rig.sparks) {
    const { ph, a, r } = s.userData as { ph: number; a: number; r: number };
    const w = 0.5 + 0.5 * Math.sin(t * 1.7 + ph);
    s.material.opacity = st.spark * w * 0.85;
    s.position.set(Math.cos(a + t * 0.12) * r, Math.sin(a + t * 0.12) * r * 0.8 + bob, 0.2);
    s.scale.setScalar((0.16 + w * 0.12) * (1 + (ph % 2) * 0.4));
  }
  rig.shadows.forEach((s, i) => {
    const k = 1 - st.hop * 0.7;
    s.scale.x = k * st.scale * (1 + squash * 0.1);
    s.scale.y = 0.26 * k;
    s.material.opacity = [0.07, 0.1][i] * (1 - st.fracture * 0.6) * k;
  });
}

/* ───────── controlador ───────── */

/**
 * Crea la mascota en `canvas`.
 *
 * @param canvas lienzo ya dentro del documento, con `width`/`height` de render.
 * @param opts variante, estado inicial, tamaño y lector del nivel de movimiento.
 * @returns manejador para cambiar de estado o variante, saltar y liberar.
 * @throws Error si el navegador no ofrece WebGL.
 */
export function createMascot(canvas: HTMLCanvasElement, opts: MascotOptions): MascotHandle {
  if (contexts >= C.maxContexts) throw new Error('Sin contextos WebGL libres para otra mascota');
  let alive = true;
  const rig = buildRig(canvas, opts, () => alive);
  contexts++;
  const st: Live = { ...PRESETS[opts.mood], time: 0, press: 0, hop: 0, sq: 0, kick: 0, pop: 0, yawn: 0, flash: 0, hover: 0 };
  const rt: Runtime = {
    kind: opts.kind, mood: opts.mood, look: new THREE.Vector2(), tilt: 0, sleep: opts.mood === 'idle' ? 1 : 0, awake: false,
    blinkAt: 1.2, blinkT: -1, dbl: false, bx: 0, by: 1.5, bvx: 0, bvy: 0,
  };
  const tweens = new Set<{ cancel(): unknown }>();
  const still = (): boolean => opts.level() === 'none';
  const tween = (params: Record<string, unknown>): void => {
    tweens.add(animate(st, params as never) as unknown as { cancel(): unknown });
  };
  applyKind(rig, rt.kind);

  /** Un fotograma: tiempo propio, vida (mirada, sueño, parpadeo), cuerpo, antena y gestos. */
  const draw = (now: number, dt: number): void => {
    const quiet = still();
    if (!quiet) st.time += dt;
    const t = st.time;
    const blink = quiet ? 0 : updateLife(rt, canvas, t, dt, now);
    applyFace(rig, st, rt, t, blink);
    const tiltGoal = st.tilt + st.kick - rt.look.x * 0.07;
    rt.tilt += (tiltGoal - rt.tilt) * (quiet ? 1 : 1 - Math.exp(-9 * dt));
    const { sy, bs, bob, squash } = applyBody(rig, st, rt, t);
    for (const k of Object.keys(rig.bodies) as OrbKind[]) rig.bodies[k].visible = k === rt.kind;
    applyAntenna(rig, st, rt, t, dt, quiet, sy, bs);
    applyGestures(rig, st, rt, t, bob, squash);
    rig.renderer.render(rig.scene, rig.camera);
  };
  const stop = addLoop({ canvas, fps: C.fps[opts.size], level: opts.level, last: 0, visible: true, draw });
  draw(performance.now(), 0);

  const hop = (strength = 1): void => {
    if (still()) return;
    const H = C.hop;
    tween({
      sq: [{ to: H.squash * strength, duration: H.anticipate }, { to: -H.stretch * strength, duration: H.rise }, { to: -0.12, duration: H.fall }, { to: H.squash * 0.8 * strength, duration: 70 }, { to: 0, duration: H.settle, ease: EXPRESSIVE }],
      hop: [{ to: 0, duration: H.anticipate }, { to: H.height * strength, duration: H.rise, ease: 'outQuad' }, { to: 0, duration: H.fall, ease: 'inQuad' }, { to: 0, duration: 70 + H.settle }],
    });
  };

  /** Reacción al entrar en un estado: cada uno entra con su propio gesto. */
  const enter = (mood: OrbMood): void => {
    const ease = EXPRESSIVE;
    if (mood === 'waiting') {
      tween({ pop: [{ to: 0.35, duration: 120 }, { to: 0, duration: 560, ease }] });
      hop(0.8);
    } else if (mood === 'running') {
      tween({ sq: [{ to: 0.4, duration: 130 }, { to: -0.2, duration: 160 }, { to: 0, duration: 420, ease }], kick: [{ to: -0.1, duration: 130 }, { to: 0, duration: 520, ease }] });
    } else if (mood === 'idle') {
      tween({ yawn: [{ to: 0, duration: 400 }, { to: 0.9, duration: 700, ease: 'outQuad' }, { to: 0, duration: 800, ease: 'inQuad' }], sq: [{ to: 0.1, duration: 400 }, { to: -0.25, duration: 700 }, { to: 0, duration: 800, ease }] });
    } else {
      tween({ kick: [{ to: 0.28, duration: 50 }, { to: -0.28, duration: 70 }, { to: 0.2, duration: 70 }, { to: -0.14, duration: 70 }, { to: 0, duration: 300 }] });
    }
  };

  const setMood = (mood: OrbMood, extra: Partial<Pose> = {}, ms: number = C.mood.ms): void => {
    const changed = rt.mood !== mood;
    rt.mood = mood;
    const goal = { ...PRESETS[mood], ...extra };
    if (still()) {
      Object.assign(st, goal);
      rt.sleep = mood === 'idle' ? 1 : 0;
      draw(performance.now(), 0);
      return;
    }
    tween({ ...goal, duration: ms, ease: EXPRESSIVE });
    if (changed) enter(mood);
  };

  const over = (): void => { if (!still()) tween({ hover: 1, duration: C.hover.in, ease: EXPRESSIVE }); };
  const out = (): void => { if (!still()) tween({ hover: 0, duration: C.hover.out, ease: EXPRESSIVE }); };
  const press = (): void => {
    hop();
    if (!still()) tween({ flash: [{ to: 1, duration: 120 }, { to: 0, duration: 900, ease: EXPRESSIVE }] });
  };
  const host = canvas.parentElement ?? canvas;
  host.addEventListener('pointerenter', over);
  host.addEventListener('pointerleave', out);
  host.addEventListener('pointerdown', press);

  return {
    setMood: (mood) => setMood(mood),
    setKind(kind) {
      rt.kind = kind;
      applyKind(rig, kind);
      if (still()) draw(performance.now(), 0);
    },
    hop,
    destroy() {
      alive = false;
      contexts--;
      stop();
      tweens.forEach((t) => t.cancel());
      tweens.clear();
      host.removeEventListener('pointerenter', over);
      host.removeEventListener('pointerleave', out);
      host.removeEventListener('pointerdown', press);
      disposeRig(rig);
    },
  };
}
