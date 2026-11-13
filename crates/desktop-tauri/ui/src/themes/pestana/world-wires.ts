/**
 * Cables de Pestana: los «hilos» (threads) de BeOS. Cada camino del árbol es una cinta fina de hilo crema tendida sobre el
 * escritorio, con chinchetas amarillas en los vértices; por encima corren cuentas amarillas (los mensajes entre sesión y
 * proyecto). Al trabajar las cuentas aceleran; en fallo el hilo se vuelve rojo, las cuentas parpadean y se quedan quietas.
 */
import type { WiresArgs, WiresFx } from '../unix/world-fx.ts';
import { BE } from './world-palette.ts';
import { beadTexture, threadTexture } from './world-tex.ts';
import { rand } from './world-tone.ts';

/** Longitud de mundo que cubre una repetición de la textura del hilo. */
const PERIOD = 0.5;
const HALF_WIDTH = 0.065;
const THREAD_Y = 0.035;
const BEAD_Y = 0.045;
/** Periodos de textura por segundo en reposo y por cada tarea ocupada (tope de 4). */
const SPEED_BASE = 0.9;
const SPEED_PER_BUSY = 0.5;
const MAX_DT = 0.25;

interface RibbonData {
  pos: number[];
  uv: number[];
  idx: number[];
}

/**
 * Añade a la cinta un tramo recto entre dos puntos del suelo.
 *
 * @param r datos acumulados de la cinta.
 * @param a punto inicial [x, z].
 * @param b punto final [x, z].
 * @param u0 coordenada de textura al inicio (en periodos).
 * @returns coordenada de textura al final del tramo.
 */
function pushSegment(r: RibbonData, a: readonly [number, number], b: readonly [number, number], u0: number): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return u0;
  const nx = (-dz / len) * HALF_WIDTH;
  const nz = (dx / len) * HALF_WIDTH;
  const u1 = u0 + len / PERIOD;
  const base = r.pos.length / 3;
  r.pos.push(a[0] + nx, 0, a[1] + nz, a[0] - nx, 0, a[1] - nz, b[0] + nx, 0, b[1] + nz, b[0] - nx, 0, b[1] - nz);
  r.uv.push(u0, 1, u0, 0, u1, 1, u1, 0);
  r.idx.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
  return u1;
}

/**
 * Construye la cinta de todos los caminos con un desfase de textura distinto por camino.
 *
 * @param paths caminos del trazado en pares [x, z].
 * @returns posiciones, coordenadas de textura e índices.
 */
function buildRibbon(paths: WiresArgs['paths']): RibbonData {
  const r: RibbonData = { pos: [], uv: [], idx: [] };
  paths.forEach((pts, pi) => {
    let u = rand(pi * 3.7 + 1);
    for (let i = 0; i < pts.length - 1; i += 1) u = pushSegment(r, pts[i], pts[i + 1], u);
  });
  return r;
}

/**
 * Vértices únicos de todos los caminos (los troncos compartidos solo reciben una chincheta).
 *
 * @param paths caminos del trazado.
 * @returns lista de puntos [x, z].
 */
function uniqueVertices(paths: WiresArgs['paths']): [number, number][] {
  const seen = new Set<string>();
  const out: [number, number][] = [];
  for (const pts of paths) {
    for (const [x, z] of pts) {
      const key = `${Math.round(x * 20)},${Math.round(z * 20)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([x, z]);
    }
  }
  return out;
}

/**
 * @param args three, registro de recursos, grupo del árbol y caminos [x, z].
 * @returns animador de los hilos, o `null` si no hay trazado.
 */
export function createPestanaWires({ THREE, own, group, paths }: WiresArgs): WiresFx | null {
  const ribbon = buildRibbon(paths);
  if (ribbon.idx.length === 0) return null;

  const geo = own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(ribbon.pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(ribbon.uv, 2));
  geo.setIndex(ribbon.idx);

  const beadTex = own(beadTexture(THREE));
  const threadMat = own(new THREE.MeshBasicMaterial({ map: own(threadTexture(THREE)), transparent: true, depthWrite: false }));
  const beadMat = own(new THREE.MeshBasicMaterial({ map: beadTex, transparent: true, depthWrite: false }));
  const thread = new THREE.Mesh(geo, threadMat);
  thread.position.y = THREAD_Y;
  const beads = new THREE.Mesh(geo, beadMat);
  beads.position.y = BEAD_Y;
  group.add(thread, beads);

  const verts = uniqueVertices(paths);
  const pinGeo = own(new THREE.CylinderGeometry(0.085, 0.1, 0.05, 14));
  const holeGeo = own(new THREE.CylinderGeometry(0.04, 0.04, 0.056, 10));
  const pinMat = own(new THREE.MeshBasicMaterial({ color: BE.yellow }));
  const holeMat = own(new THREE.MeshBasicMaterial({ color: BE.blue }));
  const pins = own(new THREE.InstancedMesh(pinGeo, pinMat, verts.length));
  const holes = own(new THREE.InstancedMesh(holeGeo, holeMat, verts.length));
  const m4 = new THREE.Matrix4();
  verts.forEach(([x, z], i) => {
    pins.setMatrixAt(i, m4.makeTranslation(x, 0.03, z));
    holes.setMatrixAt(i, m4.makeTranslation(x, 0.032, z));
  });
  pins.frustumCulled = false;
  holes.frustumCulled = false;
  group.add(pins, holes);

  let phase = 0;
  let lastT = -1;
  let lastError = false;

  /** Cambia el tono del hilo, de las cuentas y de las chinchetas entre normal y fallo. */
  const tone = (error: boolean): void => {
    threadMat.color.setHex(error ? BE.redHi : 0xffffff);
    pinMat.color.setHex(error ? BE.redHi : BE.yellow);
    holeMat.color.setHex(error ? BE.black : BE.blue);
    beadMat.color.setHex(error ? BE.redHi : 0xffffff);
  };

  return {
    frame(t, error, busy, calm) {
      const dt = lastT < 0 ? 0 : Math.min(MAX_DT, Math.max(0, t - lastT));
      lastT = t;
      if (error !== lastError) {
        lastError = error;
        tone(error);
      }
      if (!calm && !error) phase += dt * (SPEED_BASE + Math.min(busy, 4) * SPEED_PER_BUSY);
      beadTex.offset.x = -(phase % 1);
      beadMat.opacity = error && !calm ? (Math.floor(t * 6) % 2 === 0 ? 0.9 : 0.25) : 1;
    },
  };
}
