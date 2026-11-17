/**
 * Texturas del «golpe» del Ship it (piel Golpe): la tarjeta de aviso (anverso con la nota de rescate y reverso con la
 * máscara), las letras recortadas del rótulo del escenario y los estallidos de viñeta de éxito y de alarma. Sin DOM
 * (vitest en Node) no hay lienzo: `canPaint()` lo dice y quien llama monta los materiales sin mapa.
 */
import type * as ThreeNs from 'three';
import { rand } from './world-logic.ts';
import { C, cached, poly, ransomLine, ransomTile, toTex } from './world-tex.ts';

type Three = typeof ThreeNs;

/** Letras del rótulo del proscenio. */
export const MARQUEE_WORD = 'AVISO';

/** Hay lienzo 2D para pintar texturas (no lo hay en Node). */
export function canPaint(): boolean {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

/**
 * Estrella dentada de viñeta (polígono alterno de puntas largas y cortas) con jitter determinista.
 *
 * @param g contexto del lienzo.
 * @param cx centro x.
 * @param cy centro y.
 * @param r0 radio interior.
 * @param r1 radio de las puntas.
 * @param n número de puntas.
 * @param seed semilla del jitter.
 * @param fill color de relleno.
 */
function burstStar(g: CanvasRenderingContext2D, cx: number, cy: number, r0: number, r1: number, n: number, seed: number, fill: string): void {
  const pts: [number, number][] = [];
  for (let i = 0; i < n * 2; i += 1) {
    const a = (i / (n * 2)) * Math.PI * 2 + 0.1;
    const r = i % 2 ? r0 * (0.9 + 0.2 * rand(seed + i)) : r1 * (0.78 + 0.3 * rand(seed + i * 3.1));
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  poly(g, pts, fill);
}

/** Antifaz de gato en negro con ojos de papel, centrado en (cx, cy) con ancho `w`. */
function catMask(g: CanvasRenderingContext2D, cx: number, cy: number, w: number): void {
  const k = w / 100;
  const p = (pts: readonly (readonly [number, number])[], fill: string): void => poly(g, pts.map(([x, y]) => [cx + x * k, cy + y * k] as const), fill);
  p([[-50, -10], [-40, -38], [-24, -16], [24, -16], [40, -38], [50, -10], [40, 18], [10, 22], [0, 12], [-10, 22], [-40, 18]], C.ink0);
  p([[-36, -2], [-14, 2], [-18, 10], [-34, 8]], C.paper);
  p([[36, -2], [14, 2], [18, 10], [34, 8]], C.paper);
}

/**
 * Anverso de la tarjeta de aviso 256×160: papel con trama, franja roja en diagonal, antifaz de la banda y la nota de
 * rescate «TOMAREMOS / TU CORAZON» con letras recortadas, firmada abajo.
 */
export function callingCardTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('ship-card-front', 256, 160, (g) => {
    g.fillStyle = C.paper;
    g.fillRect(0, 0, 256, 160);
    g.fillStyle = 'rgba(221,0,17,0.22)';
    for (let y = 4; y < 160; y += 7) {
      for (let x = 170 + ((y / 7) % 2 ? 3 : 0); x < 256; x += 7) {
        g.beginPath();
        g.arc(x, y, Math.max(0.4, 2.4 * ((x - 170) / 86)), 0, Math.PI * 2);
        g.fill();
      }
    }
    poly(g, [[0, 160], [0, 112], [62, 0], [104, 0]], C.red);
    poly(g, [[110, 0], [118, 0], [30, 160], [22, 160]], C.ink0);
    catMask(g, 214, 34, 58);
    ransomLine(g, 'TOMAREMOS', 132, 74, 22, 30, 41);
    ransomLine(g, 'TU CORAZON', 142, 110, 20, 28, 77);
    g.fillStyle = C.ink0;
    g.font = "bold 11px 'Courier New', monospace";
    g.textAlign = 'right';
    g.fillText('— LA BANDA', 246, 148);
    g.lineWidth = 6;
    g.strokeStyle = C.ink0;
    g.strokeRect(3, 3, 250, 154);
  });
  return toTex(THREE, cv);
}

/** Reverso de la tarjeta 256×160: rojo con rayas negras oblicuas y el antifaz en un rombo de papel. */
export function cardBackTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('ship-card-back', 256, 160, (g) => {
    g.fillStyle = C.red;
    g.fillRect(0, 0, 256, 160);
    for (let x = -160; x < 256; x += 38) poly(g, [[x, 160], [x + 92, 0], [x + 104, 0], [x + 12, 160]], C.redDeep);
    poly(g, [[128, 16], [204, 80], [128, 144], [52, 80]], C.ink0);
    poly(g, [[128, 26], [192, 80], [128, 134], [64, 80]], C.paper);
    catMask(g, 128, 80, 92);
    g.lineWidth = 6;
    g.strokeStyle = C.ink0;
    g.strokeRect(3, 3, 250, 154);
  });
  return toTex(THREE, cv);
}

/** Atlas de letras recortadas (una celda de 64×80 por letra de `MARQUEE_WORD`), para repartir con `repeat`/`offset`. */
export function lettersTexture(THREE: Three): ThreeNs.CanvasTexture {
  const n = MARQUEE_WORD.length;
  const cv = cached('ship-letters', 64 * n, 80, (g) => {
    [...MARQUEE_WORD].forEach((ch, i) => ransomTile(g, i * 64 + 2, 2, 60, 76, ch, 13 + i * 5.3));
  });
  return toTex(THREE, cv);
}

/**
 * Estallido de viñeta 512×512: estrella negra dentada, roja y blanca encima, rayos de corte y el grito en recortes.
 *
 * @param kind `win` = «¡ROBADO!» en rojo y papel; `fail` = «ALARMA» con aspa negra sobre rojo.
 */
export function burstTexture(THREE: Three, kind: 'win' | 'fail'): ThreeNs.CanvasTexture {
  const cv = cached(`ship-burst-${kind}`, 512, 512, (g) => {
    g.clearRect(0, 0, 512, 512);
    const win = kind === 'win';
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      poly(g, [[256 + ca * 120 - sa * 10, 256 + sa * 120 + ca * 10], [256 + ca * 250, 256 + sa * 250], [256 + ca * 120 + sa * 10, 256 + sa * 120 - ca * 10]], i % 2 ? C.paper : C.red);
    }
    burstStar(g, 262, 262, 150, 236, 14, win ? 3 : 9, C.ink0);
    burstStar(g, 256, 256, 128, 206, 14, win ? 5 : 11, win ? C.red : C.paper);
    burstStar(g, 256, 256, 96, 150, 12, win ? 7 : 13, win ? C.paper : C.red);
    if (!win) {
      poly(g, [[150, 168], [178, 140], [362, 324], [334, 352]], C.ink0);
      poly(g, [[334, 140], [362, 168], [178, 352], [150, 324]], C.ink0);
    }
    g.save();
    g.translate(256, 256);
    g.rotate(-0.16);
    ransomLine(g, win ? '¡ROBADO!' : 'ALARMA', 0, 0, win ? 40 : 44, 66, win ? 91 : 57);
    g.restore();
  });
  return toTex(THREE, cv);
}
