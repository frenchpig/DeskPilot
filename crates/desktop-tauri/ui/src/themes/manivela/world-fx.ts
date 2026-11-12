/**
 * Atmósfera del Mundo Manivela (Playdate, 1 bit): suelo tramado que avanza a saltos, engranajes con dientes que engranan,
 * sol de píxeles con rayos, nubes de bloques, pájaros de dos fotogramas, lluvia de píxeles, cintas con cartuchos, pulsos
 * cuadrados y sierra de montañas escalonadas. Solo tinta y papel (sin degradados ni grises) y todo avanza por pasos
 * discretos. Mallas instanciadas, determinista y sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import type { TowerSkin, TowerSkinArgs, WiresFx, WiresArgs, WorldFx, WorldFxArgs } from '../unix/world-fx.ts';

type Three = typeof ThreeNs;
type Own = WorldFxArgs['own'];
/** Animador parcial: `tick` es el paso discreto actual y `on` vale 0 en reposo (calm) y 1 en movimiento. */
type Step = (tick: number, on: number, error: boolean) => void;

const TAU = Math.PI * 2;
const FPS = 3;
const CLOUDS = 7;
const BIRDS = 8;
const PIPS = 64;
const CARTS = 14;
const TICKS = 30;
const PULSES = 3;
const PEAKS = 10;
const GEARS: readonly { x: number; y: number; z: number; teeth: number; r: number; dir: number; up: boolean }[] = [
  { x: -22, y: 0.03, z: -9, teeth: 14, r: 2.8, dir: 1, up: false },
  { x: -22 + 2.4 + 1.7, y: 0.03, z: -9, teeth: 10, r: 2, dir: -1, up: false },
  { x: 21, y: 0.03, z: 8, teeth: 16, r: 3.2, dir: -1, up: false },
  { x: -10, y: 5, z: -27, teeth: 18, r: 4.2, dir: 1, up: true },
  { x: -10 + 4.2 + 2.5, y: 5, z: -27, teeth: 11, r: 2.6, dir: -1, up: true },
  { x: 14, y: 6.5, z: -29, teeth: 14, r: 3.4, dir: 1, up: true },
];

/** Pseudoaleatorio determinista en [0,1). */
function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Crea una malla instanciada sin recorte por frustum, registrada para liberarse con la escena. */
function instanced(THREE: Three, root: ThreeNs.Object3D, own: Own, geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, n: number): ThreeNs.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  mesh.frustumCulled = false;
  root.add(mesh);
  return own(mesh);
}

/**
 * Escribe la matriz de una instancia de caja (posición y escala).
 *
 * @param o objeto auxiliar reutilizado.
 */
function put(o: ThreeNs.Object3D, mesh: ThreeNs.InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number): void {
  o.position.set(x, y, z);
  o.scale.set(sx, sy, sz);
  o.updateMatrix();
  mesh.setMatrixAt(i, o.matrix);
}

/** Geometría de engranaje de radio 1: dientes trapezoidales y agujero central. */
function gearGeometry(THREE: Three, teeth: number): ThreeNs.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const d = TAU / teeth;
  const pts: readonly [number, number][] = [[0, 0.8], [0.15, 1], [0.45, 1], [0.6, 0.8]];
  for (let i = 0; i < teeth; i += 1) {
    pts.forEach(([f, r], k) => {
      const a = (i + f) * d;
      if (i === 0 && k === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    });
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.3, 0, TAU, true);
  shape.holes.push(hole);
  return new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false });
}

/** Trama de píxeles de tinta (patrón ralo, transparente en el resto) que se desplaza a saltos. */
function createDitherGround(THREE: Three, root: ThreeNs.Object3D, own: Own, ink: number): Step {
  const size = 16;
  const data = new Uint8Array(size * size * 4).fill(255);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const hit = (x % 8 === 1 && y % 8 === 1) || (x % 8 === 5 && y % 8 === 5);
      data[(y * size + x) * 4 + 3] = hit ? 255 : 0;
    }
  }
  const tex = own(new THREE.DataTexture(data, size, size, THREE.RGBAFormat));
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(30, 30);
  tex.needsUpdate = true;
  const mat = own(new THREE.MeshBasicMaterial({ color: ink, map: tex, alphaTest: 0.5, fog: false }));
  const plane = new THREE.Mesh(own(new THREE.PlaneGeometry(60, 60)), mat);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = 0.006;
  root.add(plane);
  return (tick, on) => {
    tex.offset.set(0, ((tick % size) / size) * on);
  };
}

/** Engranajes planos y verticales que engranan y giran un diente por paso. */
function createGears(THREE: Three, root: ThreeNs.Object3D, own: Own, ink: number): Step {
  const mat = own(new THREE.MeshBasicMaterial({ color: ink, fog: false }));
  const geos = new Map<number, ThreeNs.ExtrudeGeometry>();
  const meshes = GEARS.map((g) => {
    const geo = geos.get(g.teeth) ?? own(gearGeometry(THREE, g.teeth));
    geos.set(g.teeth, geo);
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(g.r, g.r, g.r);
    m.position.set(g.x, g.y, g.z);
    if (!g.up) m.rotation.x = -Math.PI / 2;
    root.add(m);
    return m;
  });
  return (tick, on) => {
    GEARS.forEach((g, i) => {
      meshes[i].rotation.z = (g.dir * tick * on * TAU) / g.teeth + (i % 2) * (Math.PI / g.teeth);
    });
  };
}

/** Sol de píxeles: disco con anillo y ocho rayos que giran a saltos, siempre de cara a la cámara. */
function createSun(THREE: Three, root: ThreeNs.Object3D, own: Own, camera: ThreeNs.Camera, ink: number): Step {
  const mat = own(new THREE.MeshBasicMaterial({ color: ink, fog: false, side: THREE.DoubleSide }));
  const sun = new THREE.Group();
  sun.position.set(-22, 15, -34);
  sun.scale.setScalar(2.2);
  sun.add(new THREE.Mesh(own(new THREE.RingGeometry(0.75, 1, 14)), mat), new THREE.Mesh(own(new THREE.CircleGeometry(0.4, 10)), mat));
  const rays = new THREE.Group();
  const rayGeo = own(new THREE.BoxGeometry(0.28, 0.5, 0.05));
  for (let i = 0; i < 8; i += 1) {
    const ray = new THREE.Mesh(rayGeo, mat);
    ray.position.set(Math.cos((i * TAU) / 8) * 1.45, Math.sin((i * TAU) / 8) * 1.45, 0);
    ray.rotation.z = (i * TAU) / 8 - Math.PI / 2;
    rays.add(ray);
  }
  sun.add(rays);
  root.add(sun);
  return (tick, on) => {
    sun.quaternion.copy(camera.quaternion);
    rays.rotation.z = Math.floor(tick / 2) * on * (TAU / 16);
  };
}

/** Nubes de bloques con borde de tinta y relleno de papel que derivan a saltos y reaparecen al otro lado. */
function createClouds(THREE: Three, root: ThreeNs.Object3D, own: Own, ink: number, paper: number): Step {
  const geo = own(new THREE.BoxGeometry(1, 1, 1));
  const inkMesh = instanced(THREE, root, own, geo, own(new THREE.MeshBasicMaterial({ color: ink, fog: false })), CLOUDS * 3);
  const paperMesh = instanced(THREE, root, own, geo, own(new THREE.MeshBasicMaterial({ color: paper, fog: false })), CLOUDS * 3);
  const o = new THREE.Object3D();
  const cl = Array.from({ length: CLOUDS }, (_, i) => ({ x: (rand(i + 5) - 0.5) * 64, y: 9 + rand(i + 6) * 4, z: -26 + rand(i + 7) * 40, v: 0.4 + rand(i + 8) * 0.4, w: 2 + rand(i + 9) * 2 }));
  return (tick, on) => {
    cl.forEach((c, i) => {
      const x = ((((c.x + tick * c.v * on + 32) % 64) + 64) % 64) - 32;
      for (let k = 0; k < 3; k += 1) {
        const w = c.w * (k === 1 ? 0.6 : 1);
        const dx = (k - 1) * c.w * 0.55;
        const dy = k === 1 ? 0.45 : 0;
        put(o, inkMesh, i * 3 + k, x + dx, c.y + dy, c.z, w, 0.7, 0.9);
        put(o, paperMesh, i * 3 + k, x + dx, c.y + dy + 0.03, c.z, w - 0.18, 0.7, 0.72);
      }
    });
    inkMesh.instanceMatrix.needsUpdate = true;
    paperMesh.instanceMatrix.needsUpdate = true;
  };
}

/** Pájaros en V de dos fotogramas que cruzan el cielo a saltos. */
function createBirds(THREE: Three, root: ThreeNs.Object3D, own: Own, ink: number): Step {
  const mesh = instanced(THREE, root, own, own(new THREE.BoxGeometry(1, 0.1, 0.1)), own(new THREE.MeshBasicMaterial({ color: ink, fog: false })), BIRDS * 2);
  const o = new THREE.Object3D();
  const bs = Array.from({ length: BIRDS }, (_, i) => ({ x: rand(i + 15) * 60, y: 6 + rand(i + 16) * 5, z: -22 + rand(i + 17) * 44, v: 0.8 + rand(i + 18) * 0.8 }));
  return (tick, on) => {
    bs.forEach((b, i) => {
      const x = ((b.x + tick * b.v * on) % 64) - 32;
      const up = on === 0 || (tick + i) % 2 === 0 ? 0.55 : -0.35;
      for (let s = 0; s < 2; s += 1) {
        const side = s === 0 ? -1 : 1;
        o.position.set(x + side * 0.28, b.y + Math.abs(up) * 0.3, b.z);
        o.rotation.set(0, 0, side * up);
        o.scale.set(0.7, 1, 1);
        o.updateMatrix();
        mesh.setMatrixAt(i * 2 + s, o.matrix);
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
}

/** Lluvia de píxeles de tinta que cae por pasos enteros; en fallo los píxeles se agrandan. */
function createPips(THREE: Three, root: ThreeNs.Object3D, own: Own, ink: number): Step {
  const mesh = instanced(THREE, root, own, own(new THREE.BoxGeometry(1, 1, 1)), own(new THREE.MeshBasicMaterial({ color: ink, fog: false })), PIPS);
  const o = new THREE.Object3D();
  const ps = Array.from({ length: PIPS }, (_, i) => ({ x: Math.round((rand(i + 25) - 0.5) * 40), z: Math.round((rand(i + 26) - 0.5) * 40), ph: Math.floor(rand(i + 27) * 20) }));
  return (tick, on, error) => {
    const s = error ? 0.22 : 0.11;
    ps.forEach((p, i) => {
      const y = on === 0 ? 0.1 : 10 - ((tick * 2 + p.ph) % 20) * 0.5;
      put(o, mesh, i, p.x * 0.5 + 0.25, y, p.z * 0.5 + 0.25, s, s, s);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
}

/** Dos cintas con marcas y cartuchos que avanzan un paso por marca. */
function createConveyors(THREE: Three, root: ThreeNs.Object3D, own: Own, ink: number, paper: number): Step {
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const inkMat = own(new THREE.MeshBasicMaterial({ color: ink, fog: false }));
  const rails = instanced(THREE, root, own, box, inkMat, 4);
  const ticks = instanced(THREE, root, own, box, inkMat, TICKS * 2);
  const carts = instanced(THREE, root, own, box, inkMat, CARTS * 2);
  const notches = instanced(THREE, root, own, box, own(new THREE.MeshBasicMaterial({ color: paper, fog: false })), CARTS * 2);
  const o = new THREE.Object3D();
  const lanes = [-24, 24];
  lanes.forEach((z, l) => {
    put(o, rails, l * 2, 0, 0.05, z - 0.6, 60, 0.08, 0.08);
    put(o, rails, l * 2 + 1, 0, 0.05, z + 0.6, 60, 0.08, 0.08);
  });
  rails.instanceMatrix.needsUpdate = true;
  return (tick, on) => {
    lanes.forEach((z, l) => {
      const dir = l === 0 ? 1 : -1;
      for (let i = 0; i < TICKS; i += 1) {
        const x = ((((i * 2 + dir * tick * on) % 60) + 60) % 60) - 30;
        put(o, ticks, l * TICKS + i, x, 0.06, z, 0.12, 0.05, 0.9);
      }
      for (let i = 0; i < CARTS; i += 1) {
        const x = ((((i * 4.2 + dir * tick * on * 0.7) % 60) + 60) % 60) - 30;
        put(o, carts, l * CARTS + i, x, 0.3, z, 0.9, 0.5, 0.7);
        put(o, notches, l * CARTS + i, x + 0.15, 0.58, z, 0.4, 0.08, 0.4);
      }
    });
    ticks.instanceMatrix.needsUpdate = true;
    carts.instanceMatrix.needsUpdate = true;
    notches.instanceMatrix.needsUpdate = true;
  };
}

/** Marcos cuadrados que se expanden desde el centro por pasos, como un pulso de sonar 1 bit. */
function createPulses(THREE: Three, root: ThreeNs.Object3D, own: Own, ink: number): Step {
  const mesh = instanced(THREE, root, own, own(new THREE.BoxGeometry(1, 1, 1)), own(new THREE.MeshBasicMaterial({ color: ink, fog: false })), PULSES * 4);
  const o = new THREE.Object3D();
  const steps = 9;
  return (tick, on) => {
    for (let p = 0; p < PULSES; p += 1) {
      const u = ((Math.floor(tick / 2) + p * 3) % steps) / steps;
      const half = on === 0 ? 0 : 4 + u * 18;
      const len = half * 2;
      put(o, mesh, p * 4, 0, 0.04, -half, len, 0.04, 0.1);
      put(o, mesh, p * 4 + 1, 0, 0.04, half, len, 0.04, 0.1);
      put(o, mesh, p * 4 + 2, -half, 0.04, 0, 0.1, 0.04, len);
      put(o, mesh, p * 4 + 3, half, 0.04, 0, 0.1, 0.04, len);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
}

/** Montañas de pirámides escalonadas con cima de papel en el horizonte (estáticas). */
function createPeaks(THREE: Three, root: ThreeNs.Object3D, own: Own, ink: number, paper: number): void {
  const geo = own(new THREE.BoxGeometry(1, 1, 1));
  const inkMesh = instanced(THREE, root, own, geo, own(new THREE.MeshBasicMaterial({ color: ink, fog: false })), PEAKS * 3);
  const capMesh = instanced(THREE, root, own, geo, own(new THREE.MeshBasicMaterial({ color: paper, fog: false })), PEAKS);
  const o = new THREE.Object3D();
  for (let i = 0; i < PEAKS; i += 1) {
    const a = (i / PEAKS) * TAU + rand(i + 35) * 0.3;
    const r = 40 + rand(i + 36) * 8;
    const w = 5 + rand(i + 37) * 4;
    for (let k = 0; k < 3; k += 1) put(o, inkMesh, i * 3 + k, Math.cos(a) * r, 0.9 + k * 1.8, Math.sin(a) * r, w * (1 - k * 0.3), 1.8, w * (1 - k * 0.3));
    put(o, capMesh, i, Math.cos(a) * r, 5.45, Math.sin(a) * r, w * 0.3, 0.5, w * 0.3);
  }
  inkMesh.instanceMatrix.needsUpdate = true;
  capMesh.instanceMatrix.needsUpdate = true;
}

/**
 * @param args contexto de escena (three, escena, grupo, own, paleta, suelo y rejilla).
 * @returns animador por fotograma.
 */
export function createManivelaFx(args: WorldFxArgs): WorldFx {
  const { THREE, camera, parent, own, pal } = args;
  const ink = pal.wire;
  const paper = pal.clear;
  const root = new THREE.Group();
  parent.add(root);
  createPeaks(THREE, root, own, ink, paper);
  const steps: Step[] = [
    createDitherGround(THREE, root, own, ink),
    createGears(THREE, root, own, ink),
    createSun(THREE, root, own, camera, ink),
    createClouds(THREE, root, own, ink, paper),
    createBirds(THREE, root, own, ink),
    createPips(THREE, root, own, ink),
    createConveyors(THREE, root, own, ink, paper),
    createPulses(THREE, root, own, ink),
  ];
  let clock = 0;
  let last = -1;
  steps.forEach((s) => s(0, 0, false));
  return {
    frame(dt, _t, ctx) {
      if (ctx.calm) return;
      clock += dt * (ctx.error ? 0.3 : 1 + Math.min(ctx.busy, 4) * 0.4);
      const tick = Math.floor(clock * FPS);
      if (tick === last) return;
      last = tick;
      for (let i = 0; i < steps.length; i += 1) steps[i](tick, 1, ctx.error);
    },
  };
}

/**
 * Viste la torre de una sesión (anima sus piezas y añade extras al grupo); `null` deja la torre como la monta `world-build`.
 *
 * @param _args grupo de la torre, materiales y paleta.
 */
export function createManivelaTowerSkin(_args: TowerSkinArgs): TowerSkin | null {
  return null;
}

/**
 * Dibuja los cables del trazado a la manera de la piel; `null` conserva las líneas por defecto de `world-build`.
 *
 * @param _args grupo del árbol y caminos [x, z].
 */
export function createManivelaWires(_args: WiresArgs): WiresFx | null {
  return null;
}
