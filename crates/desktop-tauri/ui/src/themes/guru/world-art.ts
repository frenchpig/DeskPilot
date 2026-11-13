/**
 * Texturas de píxel del Mundo Gurú que se pintan una sola vez: la cara de un disquete (de torre o de la raíz), el
 * requester de «inserte volumen», el recuadro rojo del Guru Meditation, el frente de la disquetera y la cubierta de un
 * cajón del Workbench (borde blanco, barra de título con gadgets, barras de desplazamiento y gadget de tamaño).
 */
import type * as ThreeNs from 'three';
import { GURU, border, canvas, crisp, rand, rect, text, textW } from './world-tex.ts';

type Three = typeof ThreeNs;

/** Píxeles por unidad de mundo en la cubierta de un cajón. */
export const DECK_PX_PER_UNIT = 32;
/** Geometría en píxeles de la cubierta de un cajón (borde, barra de título, barras de desplazamiento). */
export const DECK_PX = { edge: 2, title: 8, bar: 7, arrow: 9 } as const;

/**
 * Cara superior de un disquete en una rejilla de 64 casillas: cuerpo negro, ventanilla metálica con ranura y etiqueta
 * blanca con franja naranja (roja y sin renglones si el disquete falla).
 *
 * @param seed semilla para repartir los renglones de la etiqueta.
 * @param broken pinta la etiqueta del fallo.
 * @param px lado del lienzo (múltiplo de 64).
 */
export function diskTexture(THREE: Three, seed: number, broken: boolean, px = 64): ThreeNs.CanvasTexture {
  const { c, g } = canvas(px, px);
  g.scale(px / 64, px / 64);
  rect(g, GURU.black, 0, 0, 64, 64);
  rect(g, GURU.white, 17, 0, 30, 21);
  rect(g, GURU.black, 36, 3, 7, 15);
  rect(g, GURU.black, 17, 21, 30, 1);
  rect(g, GURU.white, 7, 30, 50, 32);
  rect(g, broken ? GURU.red : GURU.orange, 7, 30, 50, 7);
  if (broken) {
    rect(g, GURU.black, 14, 43, 36, 3);
    rect(g, GURU.red, 14, 49, 24, 3);
  } else {
    for (let r = 0; r < 3; r += 1) rect(g, GURU.black, 12, 42 + r * 6, 14 + Math.floor(rand(seed * 7 + r) * 30), 2);
  }
  return crisp(THREE, c);
}

/**
 * Cara del disquete gigante de la raíz (128 casillas): etiqueta «WORKBENCH 1.3» sobre franja naranja.
 *
 * @param error pinta la etiqueta del fallo (franja roja).
 */
export function workbenchDiskTexture(THREE: Three, error: boolean): ThreeNs.CanvasTexture {
  const { c, g } = canvas(128, 128);
  rect(g, GURU.black, 0, 0, 128, 128);
  rect(g, GURU.white, 34, 0, 60, 42);
  rect(g, GURU.black, 72, 6, 14, 30);
  rect(g, GURU.black, 34, 42, 60, 2);
  rect(g, GURU.white, 14, 60, 100, 64);
  rect(g, error ? GURU.red : GURU.orange, 14, 60, 100, 14);
  text(g, 'WORKBENCH', 22, 64, GURU.black, 2);
  const big = '1.3';
  text(g, big, (128 - textW(big, 5)) / 2, 84, GURU.black, 5);
  rect(g, GURU.black, 22, 112, 84, 2);
  return crisp(THREE, c);
}

/**
 * Requester del sistema (96 x 48): barra de título, el aviso «inserte volumen» y dos botones; el resaltado va en el
 * de `hot` (0 = Retry, 1 = Cancel). Se alternan dos texturas para que el botón parpadee a pasos.
 *
 * @param hot botón resaltado en naranja.
 */
export function requesterTexture(THREE: Three, hot: 0 | 1): ThreeNs.CanvasTexture {
  const { c, g } = canvas(96, 48);
  rect(g, GURU.black, 0, 0, 96, 48);
  border(g, GURU.white, 0, 0, 96, 48, 2);
  rect(g, GURU.white, 2, 2, 92, 9);
  text(g, 'SYSTEM REQUEST', 6, 4, GURU.black);
  text(g, 'PLEASE INSERT VOLUME', 8, 16, GURU.white);
  text(g, 'DF0: IN ANY DRIVE', 14, 23, GURU.white);
  const labels = ['RETRY', 'CANCEL'] as const;
  labels.forEach((label, i) => {
    const x = 6 + i * 46;
    const on = hot === i;
    if (on) rect(g, GURU.orange, x, 31, 38, 12);
    border(g, GURU.white, x, 31, 38, 12, 1);
    text(g, label, x + (38 - textW(label)) / 2 + 1, 35, on ? GURU.black : GURU.white);
  });
  return crisp(THREE, c);
}

/** Recuadro del Guru Meditation (288 x 40): borde rojo y dos líneas de texto rojo sobre negro. */
export function guruTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = canvas(288, 40);
  rect(g, GURU.black, 0, 0, 288, 40);
  border(g, GURU.red, 0, 0, 288, 40, 3);
  text(g, 'SOFTWARE FAILURE.', 8, 8, GURU.red, 2);
  text(g, 'GURU MEDITATION #00000004.0000AAC0', 8, 22, GURU.red, 2);
  return crisp(THREE, c);
}

/** Frente de la disquetera de la raíz (64 x 22): ranura, rótulo DF0: y botón de expulsión. */
export function driveFrontTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = canvas(64, 22);
  rect(g, GURU.black, 0, 0, 64, 22);
  rect(g, GURU.white, 5, 8, 34, 3);
  rect(g, GURU.black, 5, 9, 34, 1);
  text(g, 'DF0:', 43, 7, GURU.white);
  rect(g, GURU.white, 50, 14, 8, 3);
  return crisp(THREE, c);
}

/** Posición y tamaño (en píxeles) de la pista de la barra de desplazamiento inferior de un cajón. */
export function deckTrack(widthPx: number, heightPx: number): { x: number; y: number; w: number; h: number } {
  const { edge, bar, arrow } = DECK_PX;
  return { x: edge + arrow, y: heightPx - edge - bar, w: Math.max(8, widthPx - edge * 2 - bar - arrow * 2), h: bar };
}

/**
 * Cubierta de un cajón del Workbench vista desde arriba: borde blanco, barra de título con el gadget de cierre a la
 * izquierda y los de profundidad a la derecha, interior azul, barras de desplazamiento con flechas y gadget de tamaño.
 * La pista inferior queda vacía: la perilla es una malla que se mueve a pasos.
 *
 * @param w ancho del cajón en unidades de mundo.
 * @param d fondo del cajón en unidades de mundo.
 */
export function deckTexture(THREE: Three, w: number, d: number): ThreeNs.CanvasTexture {
  const W = Math.max(48, Math.round(w * DECK_PX_PER_UNIT));
  const H = Math.max(32, Math.round(d * DECK_PX_PER_UNIT));
  const { edge, title, bar, arrow } = DECK_PX;
  const { c, g } = canvas(W, H);
  rect(g, GURU.white, 0, 0, W, H);
  rect(g, GURU.blue, edge, edge + title, W - edge * 2, H - edge * 2 - title);
  rect(g, GURU.black, edge, edge + title - 1, W - edge * 2, 1);
  rect(g, GURU.black, edge + 2, edge + 1, 6, 6);
  rect(g, GURU.white, edge + 3, edge + 2, 4, 4);
  rect(g, GURU.black, edge + 4, edge + 3, 2, 2);
  for (let i = 0; i < 2; i += 1) {
    const x = W - edge - 16 + i * 5;
    rect(g, GURU.black, x, edge + 1, 8, 6);
    rect(g, GURU.white, x + 1, edge + 2, 6, 4);
  }
  const track = deckTrack(W, H);
  const rightX = W - edge - bar;
  rect(g, GURU.black, track.x, track.y, track.w, track.h);
  border(g, GURU.white, track.x, track.y, track.w, track.h, 1);
  rect(g, GURU.black, rightX, edge + title, bar, H - edge * 2 - title - bar);
  border(g, GURU.white, rightX, edge + title, bar, H - edge * 2 - title - bar, 1);
  rect(g, GURU.orange, rightX + 1, edge + title + 3, bar - 2, 12);
  for (const x of [edge, track.x + track.w]) {
    rect(g, GURU.white, x, track.y, arrow, bar);
    rect(g, GURU.black, x + 3, track.y + 2, 3, 3);
  }
  rect(g, GURU.white, rightX, track.y, bar + edge, bar + edge);
  rect(g, GURU.black, rightX + 2, track.y + 2, 3, 3);
  return crisp(THREE, c);
}
