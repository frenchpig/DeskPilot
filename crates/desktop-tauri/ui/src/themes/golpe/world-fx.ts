/**
 * Mundo 3D de la piel Golpe («Golpe de Teatro»). La metáfora es un teatro del que se hace un robo con aviso: la raíz
 * es el Telón (máscara bajo el foco), cada proyecto un escenario con candilejas y telón, cada sesión un cartel de
 * paneles recortados con titulares de nota de rescate, y por los cables viajan tarjetas de aviso. Este módulo monta la
 * atmósfera (suelo, cúpula, focos, confeti, público de máscaras) y reexporta las piezas por gancho.
 */
import type { WorldFx, WorldFxArgs, WorldFxCtx } from '../unix/world-fx.ts';
import { createConfetti, createCrowd } from './world-life.ts';
import { createStage } from './world-stage.ts';

/** Parte animable de la atmósfera; `err` es el fallo suavizado (0–1). */
export interface FxPart {
  frame(dt: number, t: number, ctx: WorldFxCtx, err: number): void;
}

/**
 * Atmósfera de la piel (se crea una vez por escena).
 *
 * @param args contexto de escena (three, escena, grupo, own, paleta, suelo y rejilla).
 * @returns animador por fotograma que respeta `calm` (reposo) y `error` (alarma roja).
 */
export function createGolpeFx(args: WorldFxArgs): WorldFx {
  const parts: FxPart[] = [createStage(args), createConfetti(args), createCrowd(args)];
  let err = 0;
  return {
    frame(dt, t, ctx) {
      err += ((ctx.error ? 1 : 0) - err) * (1 - Math.exp(-dt * 4));
      for (const p of parts) p.frame(dt, t, ctx, err);
    },
  };
}

export { createGolpeDeck } from './world-deck.ts';
export { createGolpeRoot } from './world-root.ts';
export { createGolpeTowerSkin } from './world-tower.ts';
export { createGolpeWires } from './world-wires.ts';
