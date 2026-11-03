import type { ThemeManifest } from './types.ts';

/** Identificador de piel: el `id` de un manifiesto registrado (validar con `isSkinId`). */
export type SkinId = string;

const modules = import.meta.glob<ThemeManifest>('../../themes/*/manifest.ts', { eager: true, import: 'default' });

/** Pieles registradas por manifiesto, ordenadas por `order` (desempate por `id`). */
export const THEMES: readonly ThemeManifest[] = Object.values(modules).sort(
  (a, b) => a.order - b.order || a.id.localeCompare(b.id),
);

/** Orden en que se ciclan las pieles, derivado de los manifiestos. */
export const SKIN_ORDER: readonly SkinId[] = THEMES.map((t) => t.id);

export const DEFAULT_SKIN: SkinId = 'crt';

/**
 * Indica si un valor es el identificador de una piel registrada.
 *
 * @param value valor desconocido (p. ej. de `localStorage`, de la URL o de un archivo importado).
 * @returns `true` si hay un manifiesto con ese `id`.
 */
export function isSkinId(value: unknown): value is SkinId {
  return typeof value === 'string' && SKIN_ORDER.includes(value);
}

/**
 * Valida un identificador de piel.
 *
 * @param value valor desconocido (p. ej. de `localStorage` o de la URL).
 * @param fallback piel si el valor no existe.
 * @returns identificador válido.
 */
export function parseSkin(value: unknown, fallback: SkinId = DEFAULT_SKIN): SkinId {
  return isSkinId(value) ? value : fallback;
}

/**
 * Busca el manifiesto de una piel.
 *
 * @param id identificador de piel.
 * @returns el manifiesto.
 * @throws Error si la piel no está registrada (manifiesto ausente).
 */
export function themeById(id: SkinId): ThemeManifest {
  const theme = THEMES.find((t) => t.id === id);
  if (!theme) throw new Error(`Piel sin manifiesto: ${id}`);
  return theme;
}
