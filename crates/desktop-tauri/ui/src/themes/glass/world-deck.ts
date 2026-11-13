/**
 * Cubierta de proyecto del Mundo Glass: una bandeja de cerámica beige con panel de cristal lila, marco azul de
 * «firma», pestaña lima de dock y tres LED de actividad. Por el marco corren luces de seguimiento (lentas y azules en
 * reposo, rápidas y lima al trabajar, rojas y paradas en fallo). Es el «espacio de trabajo» que agrupa sus sesiones.
 */
import type * as ThreeNs from 'three';
import type { DeckArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import { G, MOOD_COLOR, glowTexture, moodOf, roundedShape, slabGeometry, type Mood } from './world-core.ts';
import { pointOnTrail, trailOf, wrap01, type Path, type TrailPoint } from './world-path.ts';
import { deckTexture } from './world-tex.ts';

type Three = typeof ThreeNs;

const TOP_Y = 0.12;
const CHASERS = 10;
const CORNER_STEPS = 5;

/**
 * Polilínea cerrada de un rectángulo redondeado centrado en el origen.
 *
 * @param w ancho (X).
 * @param d fondo (Z).
 * @param r radio de esquina.
 * @returns vértices [x, z] con el primero repetido al final.
 */
function loopPath(w: number, d: number, r: number): Path {
  const hw = w / 2 - r;
  const hd = d / 2 - r;
  const pts: [number, number][] = [];
  const centers: [number, number, number][] = [[hw, hd, 0], [-hw, hd, Math.PI / 2], [-hw, -hd, Math.PI], [hw, -hd, Math.PI * 1.5]];
  for (const [cx, cz, a0] of centers) {
    for (let s = 0; s <= CORNER_STEPS; s += 1) {
      const a = a0 + (s / CORNER_STEPS) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
  }
  pts.push(pts[0]);
  return pts;
}

/** Marco plano (anillo rectangular redondeado) entre dos contornos, tumbado en XZ. */
function frameGeometry(THREE: Three, w: number, d: number, r: number, thick: number): ThreeNs.ShapeGeometry {
  const shape = roundedShape(THREE, w, d, r);
  shape.holes.push(roundedShape(THREE, w - thick * 2, d - thick * 2, Math.max(0.02, r - thick)));
  const geo = new THREE.ShapeGeometry(shape, 5);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/** Velocidad de las luces del marco en unidades de mundo por segundo. */
const LOOP_SPEED: Readonly<Record<Mood, number>> = { idle: 0.12, busy: 0.9, waiting: 0.05, error: 0 };

/**
 * Construye el decorado de la cubierta de un proyecto.
 *
 * @param args grupo del árbol, centro y huella `w` × `d`.
 * @returns animador por fotograma.
 */
export function createGlassDeck({ THREE, own, group, x, z, w, d }: DeckArgs): SkinAnimator {
  const holder = new THREE.Group();
  holder.position.set(x, 0, z);
  group.add(holder);

  const slabGeo = own(slabGeometry(THREE, w, d, 0.24, TOP_Y, 0.02));
  const tray = new THREE.Mesh(slabGeo, own(new THREE.MeshLambertMaterial({ color: G.paper })));
  tray.position.y = TOP_Y / 2;
  const edges = new THREE.LineSegments(own(new THREE.EdgesGeometry(slabGeo, 30)), own(new THREE.LineBasicMaterial({ color: G.blue, transparent: true, opacity: 0.28 })));
  edges.position.y = TOP_Y / 2;

  const tex = own(deckTexture(THREE));
  const panelGeo = own(new THREE.ShapeGeometry(roundedShape(THREE, w - 0.26, d - 0.26, 0.16), 5));
  panelGeo.rotateX(-Math.PI / 2);
  const panel = new THREE.Mesh(panelGeo, own(new THREE.MeshBasicMaterial({ map: tex })));
  panel.position.y = TOP_Y + 0.002;
  const frameMat = own(new THREE.MeshBasicMaterial({ color: G.blue }));
  const frame = new THREE.Mesh(own(frameGeometry(THREE, w - 0.16, d - 0.16, 0.2, 0.035)), frameMat);
  frame.position.y = TOP_Y + 0.004;

  const shadowMat = own(new THREE.MeshBasicMaterial({ map: own(glowTexture(THREE)), color: G.ink, transparent: true, opacity: 0.14, depthWrite: false }));
  const shadow = new THREE.Mesh(own(new THREE.PlaneGeometry(w + 0.9, d + 0.9)), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.002;

  const tabMat = own(new THREE.MeshBasicMaterial({ color: G.lime }));
  const tab = new THREE.Mesh(own(slabGeometry(THREE, 0.56, 0.13, 0.065, 0.03, 0.008)), tabMat);
  tab.position.set(-w / 2 + 0.55, TOP_Y + 0.02, d / 2 - 0.32);
  const dotGeo = own(new THREE.CylinderGeometry(0.035, 0.035, 0.02, 14));
  const ledMats = [0, 1, 2].map(() => own(new THREE.MeshBasicMaterial({ color: G.blue300 })));
  ledMats.forEach((mat, i) => {
    const led = new THREE.Mesh(dotGeo, mat);
    led.position.set(-w / 2 + 1.0 + i * 0.13, TOP_Y + 0.016, d / 2 - 0.32);
    holder.add(led);
  });
  holder.add(shadow, tray, edges, panel, frame, tab);

  const trail = trailOf(loopPath(w - 0.16, d - 0.16, 0.2));
  const lamps = new THREE.InstancedMesh(own(new THREE.SphereGeometry(1, 10, 8)), own(new THREE.MeshBasicMaterial({ color: 0xffffff })), CHASERS);
  lamps.frustumCulled = false;
  own(lamps);
  holder.add(lamps);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  const pt: TrailPoint = { x: 0, z: 0, heading: 0 };

  let last = -1;
  let travel = 0;
  let shown: Mood | null = null;

  /** Reparte las luces por el marco con una cola que se afina hacia atrás. */
  const place = (mood: Mood, t: number, calm: boolean): void => {
    const blink = mood === 'error' && !calm ? (Math.floor(t * 3) % 2 === 0 ? 1 : 0.4) : 1;
    for (let i = 0; i < CHASERS; i += 1) {
      const u = wrap01(travel + i / CHASERS);
      pointOnTrail(trail, u, pt);
      const head = (i % 5) / 4;
      const size = (0.018 + 0.016 * (1 - head)) * blink;
      m4.compose(pos.set(pt.x, TOP_Y + 0.012, pt.z), quat, scl.setScalar(size));
      lamps.setMatrixAt(i, m4);
    }
    lamps.instanceMatrix.needsUpdate = true;
  };

  /** Pinta las luces del color del estado (solo cuando cambia). */
  const tint = (mood: Mood): void => {
    for (let i = 0; i < CHASERS; i += 1) lamps.setColorAt(i, col.setHex(i % 5 === 0 ? G.white : MOOD_COLOR[mood]));
    if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
    frameMat.color.setHex(mood === 'error' ? G.red : G.blue);
    tabMat.color.setHex(mood === 'error' ? G.red : G.lime);
  };

  return {
    frame(t: number, ctx: WorldFxCtx): void {
      const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, t - last));
      last = t;
      const mood = moodOf(ctx.error, ctx.busy > 0, false);
      if (mood !== shown) {
        shown = mood;
        tint(mood);
      }
      travel = wrap01(travel + (ctx.calm ? 0 : (dt * LOOP_SPEED[mood] * (1 + Math.min(ctx.busy, 4) * 0.2)) / trail.len));
      place(mood, t, ctx.calm);
      const lit = mood === 'busy' ? Math.min(3, ctx.busy) : 0;
      ledMats.forEach((m, i) => m.color.setHex(mood === 'error' ? G.red : i < lit ? G.lime : G.blue300));
      const swell = mood === 'busy' && !ctx.calm ? 1 + 0.06 * Math.sin(t * 6) : 1;
      tab.scale.set(swell, 1, swell);
    },
  };
}
