/**
 * Cubierta de un proyecto de Gurú: un cajón (drawer) del Workbench puesto en el suelo, con borde blanco, barra de
 * título con gadgets, interior azul, barras de desplazamiento y gadget de tamaño, sobre un cuerpo negro con sombra
 * dura. La perilla naranja de la barra inferior recorre la pista a pasos mientras hay sesiones trabajando y, con el
 * mundo en fallo, un marco rojo parpadea sobre el borde (0,55 Hz, como el Guru Meditation).
 */
import type * as ThreeNs from 'three';
import type { DeckArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import { DECK_PX, DECK_PX_PER_UNIT, deckTexture, deckTrack } from './world-art.ts';
import { GURU, border, canvas, crisp, rand, stepOf, tri } from './world-tex.ts';

const BODY_H = 0.1;
const TOP_Y = BODY_H + 0.001;
/** Pasos que tarda la perilla en recorrer la pista en un sentido. */
const KNOB_STEPS = 14;

/**
 * Perilla de la pista: posición del centro y tamaño en unidades de mundo.
 *
 * @param w ancho del cajón.
 * @param d fondo del cajón.
 * @returns rango de x del centro de la perilla, z de la pista, ancho y fondo de la perilla.
 */
export function knobSpan(w: number, d: number): { x0: number; x1: number; z: number; kw: number; kd: number } {
  const W = Math.max(48, Math.round(w * DECK_PX_PER_UNIT));
  const H = Math.max(32, Math.round(d * DECK_PX_PER_UNIT));
  const tr = deckTrack(W, H);
  const kwPx = Math.max(10, tr.w * 0.28);
  const fx = w / W;
  const fz = d / H;
  return {
    x0: (tr.x + 1 + kwPx / 2) * fx - w / 2,
    x1: (tr.x + tr.w - 1 - kwPx / 2) * fx - w / 2,
    z: (tr.y + tr.h / 2) * fz - d / 2,
    kw: kwPx * fx,
    kd: (tr.h - 2) * fz,
  };
}

/**
 * Cubierta de cajón del Workbench para un proyecto.
 *
 * @param args grupo del árbol, posición y huella `w` × `d`.
 * @returns animador por fotograma.
 */
export function createGuruDeck({ THREE, own, group, x, z, w, d }: DeckArgs): SkinAnimator {
  const holder = new THREE.Group();
  holder.position.set(x, 0, z);
  group.add(holder);
  const basic = (opts: ThreeNs.MeshBasicMaterialParameters): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({ fog: false, ...opts }));
  const plane = own(new THREE.PlaneGeometry(1, 1));
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const black = basic({ color: GURU.black });

  const shadow = new THREE.Mesh(plane, black);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(w, d, 1);
  shadow.position.set(0.1, 0.004, 0.1);
  const body = new THREE.Mesh(box, black);
  body.scale.set(w, BODY_H, d);
  body.position.y = BODY_H / 2;
  const top = new THREE.Mesh(plane, basic({ map: own(deckTexture(THREE, w, d)) }));
  top.rotation.x = -Math.PI / 2;
  top.scale.set(w, d, 1);
  top.position.y = TOP_Y;

  const span = knobSpan(w, d);
  const knob = new THREE.Mesh(box, basic({ color: GURU.orange }));
  knob.scale.set(span.kw, 0.016, span.kd);
  knob.position.set(span.x0, TOP_Y + 0.009, span.z);

  const alertCanvas = canvas(Math.max(48, Math.round(w * DECK_PX_PER_UNIT)), Math.max(32, Math.round(d * DECK_PX_PER_UNIT)));
  border(alertCanvas.g, GURU.red, 0, 0, alertCanvas.c.width, alertCanvas.c.height, DECK_PX.edge + 1);
  const alertMark = new THREE.Mesh(plane, basic({ map: own(crisp(THREE, alertCanvas.c)), transparent: true, alphaTest: 0.5 }));
  alertMark.rotation.x = -Math.PI / 2;
  alertMark.scale.set(w, d, 1);
  alertMark.position.y = TOP_Y + 0.004;
  alertMark.visible = false;

  holder.add(shadow, body, top, knob, alertMark);
  const phase = Math.floor(rand(x * 3.1 + w) * KNOB_STEPS);

  return {
    frame(t: number, ctx: WorldFxCtx): void {
      const step = stepOf(t, ctx.calm);
      const moving = ctx.busy > 0 && !ctx.error;
      const u = moving ? tri((step + phase) / KNOB_STEPS) : 0;
      knob.position.x = span.x0 + (span.x1 - span.x0) * u;
      alertMark.visible = ctx.error && (ctx.calm || Math.floor(t * 1.1) % 2 === 0);
    },
  };
}
