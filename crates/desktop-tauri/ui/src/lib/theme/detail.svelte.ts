/**
 * Detalle lazy de las pieles (`themes/<id>/detail.ts`, ver `types.ts`): voz, tagline, textos de mascota, fondos de
 * contraste y metadatos documentales. Fuera del bundle inicial: `loadSkin(id)` lo carga junto al CSS de la piel y aquí
 * queda disponible de forma reactiva; `unloadSkin(id)` lo suelta al cambiar de piel (en memoria solo vive el activo).
 */
import { prefs } from '../stores/prefs.svelte.ts';
import type { SkinId } from './registry.ts';
import type { ThemeDetail, ThemeVoice } from './types.ts';

/** Voz de reserva mientras el detalle de la piel aún no ha llegado; no pertenece a ninguna piel. */
export const NEUTRAL_VOICE: ThemeVoice = {
  brand: 'Agent Team',
  prompt: '> ',
  assistant: 'Agente',
  user: '>',
  live: 'Activo',
  idle: 'Libre',
  waiting: 'En espera',
};

const loaders = import.meta.glob<ThemeDetail>('../../themes/*/detail.ts', { import: 'default' });
const pending = new Map<SkinId, Promise<ThemeDetail | undefined>>();
let loaded = $state.raw<Readonly<Record<SkinId, ThemeDetail>>>({});
/** Detalle de la última piel mostrada: evita el parpadeo neutro al cambiar de piel mientras llega el nuevo. */
let shown: ThemeDetail | undefined;

/**
 * Carga (una sola vez) el detalle de una piel y lo publica en el store.
 *
 * @param id identificador de la piel (nombre de su carpeta).
 * @param show `true` si es la piel que se va a mostrar: su voz sirve de reserva hasta que cambie la siguiente.
 * @returns el detalle, o `undefined` si la piel no tiene `detail.ts`; se rechaza si la importación falla (permite reintentar).
 */
export function loadDetail(id: SkinId, show = false): Promise<ThemeDetail | undefined> {
  let promise = pending.get(id);
  if (!promise) {
    const load = loaders[`../../themes/${id}/detail.ts`];
    const current: Promise<ThemeDetail | undefined> = (load ? load() : Promise.resolve(undefined)).then(
      (detail) => {
        // Si la piel se descargó mientras llegaba, no se publica.
        if (detail && pending.get(id) === current) loaded = { ...loaded, [id]: detail };
        return detail;
      },
      (error: unknown) => {
        pending.delete(id);
        throw error;
      },
    );
    pending.set(id, current);
    promise = current;
  }
  const settled = promise;
  return show ? settled.then((detail) => ((shown = pending.get(id) === settled ? (detail ?? shown) : shown), detail)) : settled;
}

/**
 * Suelta el detalle de una piel (al dejarla): lo quita del store y olvida su carga para que pueda recargarse.
 * Si era la voz de reserva, también se suelta.
 *
 * @param id identificador de la piel.
 */
export function unloadDetail(id: SkinId): void {
  pending.delete(id);
  if (shown && shown === loaded[id]) shown = undefined;
  const { [id]: _released, ...rest } = loaded;
  loaded = rest;
}

/**
 * Carga el detalle de varias pieles. Solo para pruebas y herramientas: en ejecución vive únicamente el de la piel activa.
 *
 * @param ids pieles a cargar.
 * @returns el detalle cargado, por piel; las que fallan o no tienen `detail.ts` se omiten.
 */
export async function loadDetails(ids: readonly SkinId[]): Promise<Readonly<Record<SkinId, ThemeDetail>>> {
  await Promise.allSettled(ids.map((id) => loadDetail(id)));
  return loaded;
}

/**
 * Detalle de una piel si ya está cargado. Reactivo: se vuelve a evaluar cuando llega.
 *
 * @param id identificador de la piel.
 * @returns el detalle o `undefined` mientras no se haya cargado.
 */
export function detailOf(id: SkinId): ThemeDetail | undefined {
  return loaded[id];
}

/**
 * Voz de la piel elegida. Reactiva: depende de `prefs.skin` y de la llegada del detalle. Mientras el detalle no está,
 * usa la voz de la última piel mostrada y, si no hay ninguna, `NEUTRAL_VOICE`.
 *
 * @returns los textos de marca vigentes (`toolPrefix`, `moodLabels` y `ticker` son opcionales por piel).
 */
export function activeVoice(): ThemeVoice {
  return (loaded[prefs.skin] ?? shown)?.voice ?? NEUTRAL_VOICE;
}
