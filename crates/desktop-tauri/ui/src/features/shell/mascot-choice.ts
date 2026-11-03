import type { SkinId } from '../../lib/theme/registry.ts';
import { SKIN_ORDER } from '../../lib/theme/registry.ts';
import type { MascotKind } from './mascot.ts';

/** Figuras que se pueden elegir en cada piel (al menos tres). El primero no es necesariamente el default del manifiesto. */
const BUILTIN_MASCOTS = {
  crt: ['terminal', 'owl', 'cassette'],
  tui: ['robot', 'owl', 'cassette'],
  glass: ['orb', 'prism', 'lens'],
  aero: ['monitor', 'clip', 'drop'],
} as const satisfies Record<SkinId, readonly MascotKind[]>;

/** Catálogo por piel; indexable por cualquier `SkinId` porque el registro de pieles es abierto. */
export const SKIN_MASCOTS: Readonly<Record<SkinId, readonly MascotKind[]>> = BUILTIN_MASCOTS;

/** Alias del catálogo Aero (pruebas y JSON antiguos). */
export const AERO_MASCOTS = BUILTIN_MASCOTS.aero;
export type AeroMascot = (typeof AERO_MASCOTS)[number];
export const DEFAULT_AERO_MASCOT: AeroMascot = 'drop';

/** Elección persistida por piel. Las claves ausentes usan el default del manifiesto. */
export type SkinMascotPicks = Partial<Record<SkinId, MascotKind>>;

/** Clave de `localStorage` de las mascotas elegidas. */
export const MASCOT_KEY = 'atc.mascot';

/** Nombre y descripción de cada figura para el selector de Apariencia. */
export const MASCOT_COPY: Readonly<Record<MascotKind, { name: string; text: string }>> = {
  terminal: { name: 'Terminal VT100', text: 'Pantalla ámbar que teclea comandos.' },
  owl: { name: 'Búho', text: 'Gira la cabeza y parpadea.' },
  cassette: { name: 'Casete', text: 'Las bobinas giran mientras trabaja.' },
  robot: { name: 'Robot', text: 'El robot de siempre, con teclado.' },
  orb: { name: 'Thinking Orb', text: 'La mascota de Neo Wiwo. El orbe del login de ops.' },
  prism: { name: 'Thinking Orb (marca)', text: 'El mismo orbe, a la presencia del acceso.' },
  lens: { name: 'Thinking Orb (compacto)', text: 'El mismo orbe, más chico en cabecera y chat.' },
  monitor: { name: 'Monitor CRT', text: 'Pantalla de cristal con cara, burbujas y estática.' },
  clip: { name: 'Pinza asistente', text: 'Ojos y cejas expresivas, con frases cortas.' },
  drop: { name: 'Gota', text: 'La gota de agua de siempre.' },
};

const ALL_KINDS: readonly MascotKind[] = ['terminal', 'robot', 'drop', 'orb', 'monitor', 'clip', 'owl', 'cassette', 'prism', 'lens'];

/** `true` si el valor es una figura conocida. */
export function isMascotKind(value: unknown): value is MascotKind {
  return typeof value === 'string' && (ALL_KINDS as readonly string[]).includes(value);
}

/**
 * Valida la mascota de una piel.
 *
 * @param skin piel cuyo catálogo admite el valor.
 * @param value valor desconocido (de `localStorage`, de la URL o de un archivo).
 * @param fallback mascota si el valor no existe en ese catálogo.
 */
export function parseSkinMascot(skin: SkinId, value: unknown, fallback: MascotKind): MascotKind {
  const catalog = SKIN_MASCOTS[skin] as readonly string[];
  if (typeof value === 'string' && catalog.includes(value)) return value as MascotKind;
  return catalog.includes(fallback) ? fallback : (catalog[0] as MascotKind);
}

/**
 * Valida la mascota elegida de Aero.
 *
 * @param value valor desconocido (de `localStorage`, de la URL o de un archivo).
 * @param fallback mascota si el valor no existe.
 */
export function parseAeroMascot(value: unknown, fallback: AeroMascot = DEFAULT_AERO_MASCOT): AeroMascot {
  return parseSkinMascot('aero', value, fallback) as AeroMascot;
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
 * Figura que dibuja la mascota: manda la elección de esa piel si está en su catálogo; si no, el default del manifiesto.
 *
 * @param skin piel activa.
 * @param own mascota que declara el manifiesto de la piel.
 * @param choices elecciones guardadas por piel.
 */
export function mascotKind(skin: SkinId, own: MascotKind, choices: SkinMascotPicks): MascotKind {
  return parseSkinMascot(skin, choices[skin], own);
}

/** Recorta un objeto desconocido a elecciones válidas por piel. */
export function parseMascotPicks(value: unknown): SkinMascotPicks {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const picks: SkinMascotPicks = {};
  for (const skin of SKIN_ORDER) {
    const kind = raw[skin];
    if (typeof kind === 'string' && (SKIN_MASCOTS[skin] as readonly string[]).includes(kind)) {
      picks[skin] = kind as MascotKind;
    }
  }
  return picks;
}
