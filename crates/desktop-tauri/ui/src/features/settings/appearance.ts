import { MOTION_LEVELS, type MotionLevel } from '../../lib/motion/engine.ts';
import { SKIN_ORDER, themeById, type SkinId } from '../../lib/theme/registry.ts';
import { isMascotKind, SKIN_MASCOTS } from '../shell/mascot-choice.ts';
import type { MascotKind } from '../shell/mascot.ts';

/** Tamaños de texto e interfaz, de más compacto a más grande. */
export const SIZES = ['sm', 'md', 'lg', 'xl'] as const;
export type SizeId = (typeof SIZES)[number];
export const DEFAULT_SIZE: SizeId = 'md';

/** Nombre y descripción de cada tamaño para el selector. */
export const SIZE_COPY: Record<SizeId, { name: string; text: string }> = {
  sm: { name: 'Compacto', text: 'Más contenido por pantalla.' },
  md: { name: 'Normal', text: 'El tamaño de diseño.' },
  lg: { name: 'Grande', text: 'Texto un 12 % mayor.' },
  xl: { name: 'Muy grande', text: 'Texto un 25 % mayor y controles más altos.' },
};

/** Clave de `localStorage` de las preferencias propias de esta vista (piel y movimiento viven en `atc.prefs`). */
export const APPEARANCE_KEY = 'atc.appearance';

/** Identifica el archivo exportado y su versión. */
export const APPEARANCE_FORMAT = 'agent-team-appearance';
export const APPEARANCE_VERSION = 1;

/** Tamaño máximo que se acepta importar. */
export const MAX_IMPORT_BYTES = 8 * 1024;

/** Preferencias de apariencia que se guardan, exportan e importan. */
export interface Appearance {
  skin: SkinId;
  motion: MotionLevel;
  size: SizeId;
  /** Mascota de la piel exportada (el JSON v1 sigue llevando un solo id). */
  mascot: MascotKind;
}

/** Valores de «Restaurar». */
export const APPEARANCE_DEFAULTS: Readonly<Appearance> = Object.freeze({ skin: 'crt', motion: 'full', size: DEFAULT_SIZE, mascot: 'terminal' });

export type ImportResult = { ok: true; value: Appearance; changed: (keyof Appearance)[] } | { ok: false; error: string };

/**
 * Valida un tamaño.
 *
 * @param value valor desconocido (de `localStorage`, de la URL o de un archivo).
 * @param fallback tamaño si no es válido.
 */
export function parseSize(value: unknown, fallback: SizeId = DEFAULT_SIZE): SizeId {
  return SIZES.includes(value as SizeId) ? (value as SizeId) : fallback;
}

/**
 * Default de mascota de una piel.
 *
 * @param skin piel registrada.
 * @returns la mascota declarada en su manifiesto.
 * @throws Error si la piel no tiene manifiesto.
 */
export function defaultMascotOf(skin: SkinId): MascotKind {
  return themeById(skin).mascot;
}

/**
 * Figuras elegibles en una piel.
 *
 * @param skin identificador de piel.
 * @returns el catálogo de `SKIN_MASCOTS`, o vacío si la piel aún no tiene catálogo.
 */
function mascotsOf(skin: SkinId): readonly string[] {
  return SKIN_MASCOTS[skin] ?? [];
}

/** Dos conjuntos de preferencias son iguales. */
export function sameAppearance(a: Appearance, b: Appearance): boolean {
  return a.skin === b.skin && a.motion === b.motion && a.size === b.size && a.mascot === b.mascot;
}

/**
 * Serializa las preferencias para guardarlas en un archivo.
 *
 * @param appearance preferencias vigentes.
 * @returns JSON con sangría y salto de línea final.
 */
export function exportAppearance(appearance: Appearance): string {
  return `${JSON.stringify({ format: APPEARANCE_FORMAT, version: APPEARANCE_VERSION, ...appearance }, null, 2)}\n`;
}

/**
 * Valida el texto de un archivo de apariencia. Los campos ausentes conservan el valor vigente; uno presente
 * pero inválido rechaza toda la importación para no aplicar a medias. Un `mascot` de otra piel (exportes v1
 * que siempre llevaban un id Aero) se ignora en vez de rechazar el archivo.
 *
 * @param text contenido del archivo.
 * @param current preferencias vigentes, base de los campos ausentes.
 * @returns las preferencias resultantes y qué campos cambian, o el motivo del rechazo.
 */
export function importAppearance(text: string, current: Appearance): ImportResult {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) return { ok: false, error: `El archivo supera ${MAX_IMPORT_BYTES / 1024} KiB.` };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'No es un JSON válido.' };
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { ok: false, error: 'El JSON debe ser un objeto.' };
  const raw = data as Record<string, unknown>;
  if (raw.format !== APPEARANCE_FORMAT) return { ok: false, error: `No es un archivo de apariencia (falta format: "${APPEARANCE_FORMAT}").` };
  if (raw.version !== APPEARANCE_VERSION) return { ok: false, error: `Versión no compatible: ${String(raw.version)}.` };
  const next: Appearance = { ...current };
  const checks: [keyof Appearance, readonly string[]][] = [['skin', SKIN_ORDER], ['motion', MOTION_LEVELS], ['size', SIZES]];
  for (const [field, allowed] of checks) {
    const value = raw[field];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !allowed.includes(value)) return { ok: false, error: `Valor no válido en «${field}»: ${JSON.stringify(value)}. Admite: ${allowed.join(', ')}.` };
    (next as unknown as Record<string, string>)[field] = value;
  }
  if (next.skin !== current.skin && !mascotsOf(next.skin).includes(next.mascot)) {
    next.mascot = defaultMascotOf(next.skin);
  }
  if (raw.mascot !== undefined) {
    if (typeof raw.mascot !== 'string' || !isMascotKind(raw.mascot)) {
      return { ok: false, error: `Valor no válido en «mascot»: ${JSON.stringify(raw.mascot)}. Admite: ${mascotsOf(next.skin).join(', ')}.` };
    }
    if (mascotsOf(next.skin).includes(raw.mascot)) next.mascot = raw.mascot;
  }
  const changed = (Object.keys(next) as (keyof Appearance)[]).filter((k) => next[k] !== current[k]);
  return { ok: true, value: next, changed };
}
