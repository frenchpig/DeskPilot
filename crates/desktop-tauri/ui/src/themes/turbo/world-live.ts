/**
 * Registro de pantallas vivas del Mundo Turbo (IDE y paneles de proyecto). `buildTurboIde`/`buildTurboPanel` no tienen
 * ganchos por fotograma, así que registran aquí sus lienzos y la atmósfera (`createTurboFx`) los repinta a pasos.
 * `resetLive` libera texturas y materiales al reconstruir el árbol o al cerrar la escena.
 */
import type * as ThreeNs from 'three';
import { STEPS_PER_SEC, canvas, crisp } from './world-pix.ts';

type Three = typeof ThreeNs;

/** Estado del mundo que modula las pantallas. */
export interface LiveCtx {
  error: boolean;
  busy: number;
  calm: boolean;
}

/** Función que pinta una pantalla en un paso dado. */
export type LiveDraw = (g: CanvasRenderingContext2D, step: number, ctx: LiveCtx) => void;

interface Live {
  g: CanvasRenderingContext2D;
  tex: ThreeNs.CanvasTexture;
  draw: LiveDraw;
  period: number;
  key: number;
}

const lives: Live[] = [];
const owned: { dispose(): void }[] = [];
const IDLE: LiveCtx = { error: false, busy: 0, calm: false };

/** Libera texturas y materiales registrados y vacía el registro. */
export function resetLive(): void {
  for (const o of owned) o.dispose();
  owned.length = 0;
  lives.length = 0;
}

/**
 * Crea un material con una pantalla que se repinta a pasos y la registra.
 *
 * @param THREE módulo three.
 * @param w ancho del lienzo en píxeles.
 * @param h alto del lienzo en píxeles.
 * @param period pasos entre repintados (8 pasos = 1 s).
 * @param draw pintor de la pantalla.
 * @returns material básico con la textura viva.
 */
export function liveMaterial(THREE: Three, w: number, h: number, period: number, draw: LiveDraw): ThreeNs.MeshBasicMaterial {
  const { c, g } = canvas(w, h);
  const tex = crisp(THREE, c);
  const mat = new THREE.MeshBasicMaterial({ map: tex, fog: false });
  owned.push(tex, mat);
  draw(g, 0, IDLE);
  tex.needsUpdate = true;
  lives.push({ g, tex, draw, period, key: 0 });
  return mat;
}

/**
 * Repinta las pantallas cuyo paso o estado ha cambiado.
 *
 * @param t reloj en segundos.
 * @param ctx estado del mundo (fallo, ocupación, reposo).
 */
export function tickLive(t: number, ctx: LiveCtx): void {
  const step = ctx.calm ? 0 : Math.floor(t * STEPS_PER_SEC);
  const flags = (ctx.error ? 1 : 0) + (ctx.busy > 0 ? 2 : 0);
  for (const l of lives) {
    const key = Math.floor(step / l.period) * 4 + flags;
    if (key === l.key) continue;
    l.key = key;
    l.draw(l.g, step, ctx);
    l.tex.needsUpdate = true;
  }
}
