/**
 * Piel animada de la torre Manivela: cada sesión es una consola de bolsillo con marco de tinta, pantalla de 1 bit
 * tramada (Bayer, animada por pasos), cruceta, botones, altavoz, cartucho que entra y sale, antena con banderín y una
 * manivela lateral con engranaje conducido. Todo avanza a saltos y reacciona a trabajar, esperar, fallar y atenuarse.
 */
import type * as ThreeNs from 'three';
import type { TowerPulse } from '../unix/world-fsn.ts';
import type { TowerSkin, TowerSkinArgs } from '../unix/world-fx.ts';
import { cartGeometry, gearGeometry, part, type Three } from './world-bits.ts';
import { TOY_D, TOY_W } from './world-build.ts';
import { createScreen, type ScreenMode } from './world-screen.ts';

const FRONT = TOY_D / 2;
/** Pasos por segundo de las animaciones según el estado. */
const FPS = { work: 6, wait: 3, broken: 4, idle: 1.5 };
const GRILLE_COLS = 5;
const GRILLE_MAX_ROWS = 8;
const PUFFS = 3;

interface Shared {
  box: ThreeNs.BoxGeometry;
  knob: ThreeNs.CylinderGeometry;
  edges: ThreeNs.EdgesGeometry;
  cart: ThreeNs.BufferGeometry;
  gear: ThreeNs.BufferGeometry;
  plane: ThreeNs.PlaneGeometry;
}

/** Geometrías comunes a todas las torres (viven lo que la escena). */
let shared: Shared | null = null;

/** Crea o devuelve las geometrías compartidas de las torres. */
function sharedGeos(THREE: Three): Shared {
  if (shared) return shared;
  const knob = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
  knob.rotateX(Math.PI / 2);
  const box = new THREE.BoxGeometry(1, 1, 1);
  shared = {
    box,
    knob,
    edges: new THREE.EdgesGeometry(box),
    cart: cartGeometry(THREE),
    gear: gearGeometry(THREE, 8, 0.08),
    plane: new THREE.PlaneGeometry(1, 1),
  };
  return shared;
}

/** Modo de pantalla que corresponde al estado de la torre. */
function modeOf(p: TowerPulse): ScreenMode {
  if (p.broken) return 'broken';
  if (p.working) return 'work';
  if (p.waiting) return 'wait';
  return p.dim ? 'dim' : 'idle';
}

/** Pasos por segundo del estado. */
function rateOf(p: TowerPulse): number {
  if (p.broken) return FPS.broken;
  if (p.working) return FPS.work;
  return p.waiting ? FPS.wait : FPS.idle;
}

/**
 * Viste la torre de una sesión: añade al grupo el chasis detallado, que sigue al cuerpo, y devuelve su animador.
 *
 * @param args grupo de la torre, piezas montadas por `world-build`, materiales y paleta.
 * @returns animador por fotograma.
 */
export function createManivelaTowerSkin(args: TowerSkinArgs): TowerSkin | null {
  const { THREE, own, pal, group, segs, bodyMat } = args;
  const g = sharedGeos(THREE);
  const ink = pal.wire;
  const paper = pal.plaza;
  const trim = own(new THREE.MeshBasicMaterial({ color: ink }));
  const inv = own(new THREE.MeshBasicMaterial({ color: paper }));
  const solid = own(new THREE.MeshBasicMaterial({ color: ink }));
  const line = own(new THREE.LineBasicMaterial({ color: ink }));
  const screen = createScreen(THREE, own, ink, paper);
  const screenMat = own(new THREE.MeshBasicMaterial({ map: screen.texture }));

  const toy = new THREE.Group();
  group.add(toy);
  const edges = new THREE.LineSegments(g.edges, line);
  toy.add(edges);
  const postL = part(THREE, toy, g.box, trim, [0.07, 1, 0.07], [-TOY_W / 2, 0, FRONT]);
  const postR = part(THREE, toy, g.box, trim, [0.07, 1, 0.07], [TOY_W / 2, 0, FRONT]);
  const railT = part(THREE, toy, g.box, trim, [TOY_W + 0.07, 0.07, 0.07], [0, 0, FRONT]);
  const railB = part(THREE, toy, g.box, trim, [TOY_W + 0.07, 0.07, 0.07], [0, 0, FRONT]);

  const bezel = part(THREE, toy, g.box, trim, [0.74, 0.46, 0.04], [0, 0, FRONT + 0.01]);
  const face = part(THREE, toy, g.plane, screenMat, [0.62, 0.362, 1], [0, 0, FRONT + 0.034]);
  const pad = new THREE.Group();
  toy.add(pad);
  part(THREE, pad, g.box, trim, [0.27, 0.08, 0.05], [0, 0, 0]);
  part(THREE, pad, g.box, trim, [0.08, 0.27, 0.05], [0, 0, 0]);
  part(THREE, pad, g.knob, inv, [0.04, 0.04, 0.06], [0, 0, 0.005]);
  const btnA = part(THREE, toy, g.knob, trim, [0.13, 0.13, 0.05], [0.22, 0, FRONT]);
  const btnB = part(THREE, toy, g.knob, trim, [0.13, 0.13, 0.05], [0.34, 0, FRONT]);
  const dotA = part(THREE, btnA, g.knob, inv, [0.45, 0.45, 1.2], [0, 0, 0.1]);
  const dotB = part(THREE, btnB, g.knob, inv, [0.45, 0.45, 1.2], [0, 0, 0.1]);
  const led = part(THREE, toy, g.box, trim, [0.07, 0.07, 0.05], [-0.33, 0, FRONT]);

  const grille = new THREE.InstancedMesh(g.box, trim, GRILLE_COLS * GRILLE_MAX_ROWS);
  grille.frustumCulled = false;
  toy.add(own(grille));
  const o = new THREE.Object3D();

  const axle = part(THREE, toy, g.box, trim, [0.16, 0.07, 0.07], [TOY_W / 2 + 0.06, 0, 0]);
  const driven = part(THREE, toy, g.gear, trim, [0.12, 0.12, 1], [TOY_W / 2 + 0.12, 0, 0]);
  driven.rotation.y = Math.PI / 2;

  const cart = part(THREE, toy, g.cart, trim, [0.34, 0.3, 0.08], [-0.15, 0, 0]);
  part(THREE, cart, g.box, inv, [0.62, 0.36, 1.1], [0, 0.04, 0.5]);
  part(THREE, cart, g.box, trim, [0.4, 0.07, 1.2], [0, 0.05, 0.5]);
  const pole = part(THREE, toy, g.box, trim, [0.035, 0.34, 0.035], [0.3, 0, -0.1]);
  const flag = part(THREE, toy, g.box, trim, [0.12, 0.07, 0.03], [0.3, 0, -0.1]);
  const puffs = Array.from({ length: PUFFS }, () => part(THREE, toy, g.box, trim, [0.05, 0.05, 0.05], [0, 0, 0]));

  const brackets = Array.from({ length: 8 }, (_, i) => {
    const horizontal = i % 2 === 0;
    return part(THREE, group, g.box, solid, horizontal ? [0.22, 0.03, 0.045] : [0.045, 0.03, 0.22], [0, 0.02, 0]);
  });
  const corners: readonly (readonly [number, number])[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

  let lastH = -1;
  let lastInk: boolean | null = null;
  let lastMode: ScreenMode | null = null;
  let lastTick = -1;
  let rows = 1;

  /** Reasigna las piezas ancladas a la parte alta o baja cuando cambia la altura del cuerpo. */
  const relayout = (bodyH: number): void => {
    const top = bodyH / 2;
    edges.scale.set(TOY_W, bodyH, TOY_D);
    postL.scale.y = bodyH;
    postR.scale.y = bodyH;
    railT.position.y = top;
    railB.position.y = -top;
    bezel.position.y = top - 0.3;
    face.position.y = top - 0.3;
    pad.position.set(-0.25, top - 0.78, FRONT);
    btnA.position.y = top - 0.88;
    btnB.position.y = top - 0.72;
    led.position.y = -top + 0.1;
    axle.position.y = bodyH * 0.05;
    driven.position.y = bodyH * 0.05 - 0.27;
    pole.position.y = top + 0.17;
    rows = Math.max(1, Math.min(GRILLE_MAX_ROWS, Math.floor((bodyH - 1.0) / 0.09)));
    grille.count = rows * GRILLE_COLS;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < GRILLE_COLS; c += 1) {
        o.position.set(-0.02 + c * 0.07, -top + 0.1 + r * 0.09, FRONT);
        o.scale.set(0.035, 0.035, 0.05);
        o.updateMatrix();
        grille.setMatrixAt(r * GRILLE_COLS + c, o.matrix);
      }
    }
    grille.instanceMatrix.needsUpdate = true;
  };

  /** Intercambia tinta y papel cuando el cuerpo se pinta de tinta (activa o con fallo). */
  const recolor = (inked: boolean): void => {
    const a = inked ? paper : ink;
    const b = inked ? ink : paper;
    trim.color.setHex(a);
    inv.color.setHex(b);
    line.color.setHex(a);
  };

  return {
    update(p: TowerPulse): void {
      const body = segs[1];
      const bodyH = body.scale.y;
      toy.position.copy(body.position);
      toy.rotation.z = body.rotation.z;
      if (Math.abs(bodyH - lastH) > 0.001) {
        lastH = bodyH;
        relayout(bodyH);
      }
      const inked = (bodyMat as ThreeNs.MeshBasicMaterial).color.getHex() === ink;
      if (inked !== lastInk) {
        lastInk = inked;
        recolor(inked);
      }
      const top = bodyH / 2;
      const rate = rateOf(p);
      const step = Math.floor(p.t * rate + p.seed);
      const mode = modeOf(p);
      if (mode !== lastMode || step !== lastTick) {
        lastMode = mode;
        lastTick = step;
        screen.paint(mode, step, p.seed);
      }
      const on = step % 2 === 0;
      const press = p.working && step % 4 < 2;

      pad.rotation.z = p.working ? (step % 4 < 1 ? 0.14 : step % 4 === 2 ? -0.14 : 0) : 0;
      btnA.position.z = FRONT - (press ? 0.025 : 0);
      btnB.position.z = FRONT - (p.working && !press ? 0.025 : 0);
      dotA.visible = !press;
      dotB.visible = press || !p.working;
      led.visible = p.broken || p.waiting ? on : !p.dim;

      const vis = p.broken ? 0.3 : p.working ? 0.1 + (step % 3 === 0 ? 0.04 : 0) : p.waiting ? 0.3 - (on ? 0 : 0.05) : 0.22;
      cart.position.set(-0.15, top - 0.15 + vis, p.broken ? 0.05 : 0);
      cart.rotation.z = p.broken ? 0.38 : 0;

      const crank = segs[2].rotation.z;
      driven.rotation.z = -crank * 1.25 + (Math.PI / 8) * 0.5;

      flag.position.set(p.broken ? 0.38 : p.working ? (on ? 0.37 : 0.23) : 0.37, top + (p.broken ? 0.24 : p.waiting ? 0.36 : 0.33), -0.1);
      flag.rotation.z = p.broken ? -0.9 : 0;
      flag.material = (p.working ? on : p.waiting ? !on : true) ? trim : inv;
      flag.scale.y = p.waiting ? 0.14 : 0.07;

      for (let i = 0; i < PUFFS; i += 1) {
        const m = puffs[i];
        m.visible = p.working;
        if (p.working) m.position.set(-0.15 + ((i + step) % 3 - 1) * 0.07, top + 0.2 + ((step + i * 2) % 6) * 0.07, 0);
      }

      for (let i = 0; i < brackets.length; i += 1) {
        const m = brackets[i];
        m.visible = p.active;
        if (!p.active) continue;
        const [cx, cz] = corners[i >> 1];
        const out = on ? 0.04 : 0;
        const horizontal = i % 2 === 0;
        m.position.set(
          cx * (0.66 + out) - (horizontal ? cx * 0.09 : 0),
          0.02,
          cz * (0.5 + out) - (horizontal ? 0 : cz * 0.09),
        );
      }
    },
  };
}
