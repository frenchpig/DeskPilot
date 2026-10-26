import type { SkinId } from '../../lib/theme/registry.ts';
import type { MascotKind } from './mascot.ts';

/** Mascotas entre las que se elige en la piel Frutiger Aero: monitor CRT, pinza asistente y la gota original. */
export const AERO_MASCOTS = ['monitor', 'clip', 'drop'] as const;
export type AeroMascot = (typeof AERO_MASCOTS)[number];
export const DEFAULT_AERO_MASCOT: AeroMascot = 'drop';

/** Clave de `localStorage` de la mascota elegida para Aero. */
export const MASCOT_KEY = 'atc.mascot';

/** Nombre y descripción de cada opción para el selector de Apariencia. */
export const AERO_MASCOT_COPY: Readonly<Record<AeroMascot, { name: string; text: string }>> = {
  monitor: { name: 'Monitor CRT', text: 'Pantalla de cristal con cara, burbujas y estática.' },
  clip: { name: 'Pinza asistente', text: 'Ojos y cejas expresivas, con frases cortas.' },
  drop: { name: 'Gota', text: 'La gota de agua de siempre.' },
};

/**
 * Valida la mascota elegida.
 *
 * @param value valor desconocido (de `localStorage`, de la URL o de un archivo).
 * @param fallback mascota si el valor no existe.
 */
export function parseAeroMascot(value: unknown, fallback: AeroMascot = DEFAULT_AERO_MASCOT): AeroMascot {
  return AERO_MASCOTS.includes(value as AeroMascot) ? (value as AeroMascot) : fallback;
}

/**
 * Figuras que narran la herramienta en curso también en el pie del árbol (con una frase). Las demás se quedan con el
 * estado ahí: su pose solo se ve en la cabecera del panel y en el chat.
 */
const NARRATES: readonly MascotKind[] = ['clip'];

/** `true` si la figura cuenta en el pie del árbol qué herramienta usa el agente. */
export function narratesTool(kind: MascotKind): boolean {
  return NARRATES.includes(kind);
}

/**
 * Figura que dibuja la mascota: en Aero manda la elección de la persona; el resto de pieles trae la suya.
 *
 * @param skin piel activa.
 * @param own mascota que declara el manifiesto de la piel.
 * @param choice mascota elegida para Aero.
 */
export function mascotKind(skin: SkinId, own: MascotKind, choice: AeroMascot): MascotKind {
  return skin === 'aero' ? choice : own;
}
