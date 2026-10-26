import type { ThemeManifest } from './types.ts';

/** Orden en que se ciclan las pieles. */
export const SKIN_ORDER = ['crt', 'tui', 'glass', 'aero'] as const;
export type SkinId = (typeof SKIN_ORDER)[number];

const modules = import.meta.glob<ThemeManifest>('../../themes/*/manifest.ts', { eager: true, import: 'default' });

/** Pieles registradas por manifiesto, en el orden de `SKIN_ORDER`. */
export const THEMES: readonly ThemeManifest[] = SKIN_ORDER.flatMap((id) => {
  const found = Object.values(modules).find((m) => m.id === id);
  return found ? [found] : [];
});

export const DEFAULT_SKIN: SkinId = 'crt';

/**
 * Valida un identificador de piel.
 *
 * @param value valor desconocido (p. ej. de `localStorage` o de la URL).
 * @param fallback piel si el valor no existe.
 * @returns identificador válido.
 */
export function parseSkin(value: unknown, fallback: SkinId = DEFAULT_SKIN): SkinId {
  return SKIN_ORDER.includes(value as SkinId) ? (value as SkinId) : fallback;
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
