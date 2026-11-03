import type { SkinId } from '../../lib/theme/registry.ts';
import { DEFAULT_SKIN, SKIN_ORDER, THEMES } from '../../lib/theme/registry.ts';
import type { ThemeMascot } from '../../lib/theme/types.ts';
import type { MascotKind } from './mascot.ts';

/** Elección persistida por piel. Las claves ausentes usan el default del manifiesto. */
export type SkinMascotPicks = Partial<Record<SkinId, MascotKind>>;

/** Clave de `localStorage` de las mascotas elegidas. */
export const MASCOT_KEY = 'atc.mascot';

/** Mascotas de la piel por defecto (la primera clásica con catálogo si esa no lo tiene): red de seguridad de las demás. */
function fallbackMascots(): readonly ThemeMascot[] {
  const own = THEMES.find((t) => t.id === DEFAULT_SKIN)?.mascots;
  return own?.length ? own : (THEMES.find((t) => t.mascots?.length)?.mascots ?? []);
}

/**
 * Catálogo de figuras de una piel, tal como lo declara su manifiesto. Una piel sin `mascots` (o no registrada) ofrece
 * las de la piel por defecto, así nunca queda sin figura.
 *
 * @param skin piel cuyo catálogo se pide.
 * @returns las mascotas elegibles, en el orden del manifiesto.
 */
export function mascotsOf(skin: SkinId): readonly ThemeMascot[] {
  const own = THEMES.find((t) => t.id === skin)?.mascots;
  return own?.length ? own : fallbackMascots();
}

/** Figuras que se pueden elegir en cada piel. El primero no es necesariamente el default del manifiesto. */
export const SKIN_MASCOTS: Readonly<Record<SkinId, readonly MascotKind[]>> = Object.fromEntries(
  SKIN_ORDER.map((skin) => [skin, mascotsOf(skin).map((m) => m.kind)]),
);

/** `true` si el valor es una figura declarada por alguna piel registrada. */
export function isMascotKind(value: unknown): value is MascotKind {
  return typeof value === 'string' && THEMES.some((t) => t.mascots?.some((m) => m.kind === value));
}

/**
 * Valida la mascota de una piel.
 *
 * @param skin piel cuyo catálogo admite el valor.
 * @param value valor desconocido (de `localStorage`, de la URL o de un archivo).
 * @param fallback mascota si el valor no existe en ese catálogo.
 */
export function parseSkinMascot(skin: SkinId, value: unknown, fallback: MascotKind): MascotKind {
  const catalog = mascotsOf(skin).map((m) => m.kind);
  if (typeof value === 'string' && catalog.includes(value)) return value;
  return catalog.includes(fallback) ? fallback : (catalog[0] as MascotKind);
}

/**
 * Descriptor de la figura de una piel.
 *
 * @param skin piel activa.
 * @param kind figura pedida.
 * @returns su entrada del manifiesto; si la piel no la ofrece, la de cualquier piel que la declare; si nadie, la primera
 *   del catálogo de la piel.
 */
export function mascotOf(skin: SkinId, kind: MascotKind): ThemeMascot {
  const catalog = mascotsOf(skin);
  const anywhere = THEMES.flatMap((t) => t.mascots ?? []);
  return catalog.find((m) => m.kind === kind) ?? anywhere.find((m) => m.kind === kind) ?? (catalog[0] as ThemeMascot);
}

/** `true` si la figura cuenta en el pie del árbol qué herramienta usa el agente (`ThemeMascot.narrates`). */
export function narratesTool(kind: MascotKind): boolean {
  return THEMES.some((t) => t.mascots?.some((m) => m.kind === kind && m.narrates === true));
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
    if (typeof kind === 'string' && SKIN_MASCOTS[skin]?.includes(kind)) picks[skin] = kind;
  }
  return picks;
}
