/**
 * Estado de la interfaz que sobrevive a recargar la página: vista, panel/árbol, pestañas y su orden, sesión
 * visible y ancla de scroll por sesión. Se guarda en `localStorage` dentro de un sobre con versión de esquema.
 *
 * Los borradores del compositor (`atc.drafts`) y la piel y el movimiento (`atc.prefs`) ya tienen su propia clave;
 * este módulo no los duplica.
 */

/** Clave de `localStorage` del estado de la interfaz. */
export const UI_STATE_KEY = 'atc.ui';
/** Versión del esquema: si cambia la forma de `UiState`, se sube y los datos antiguos se descartan. */
export const UI_STATE_VERSION = 1;

/** Máximo de pestañas y de anclas que se conservan (acota el tamaño guardado). */
export const MAX_TABS = 64;
export const MAX_ANCHORS = 32;
export const MAX_ORDER = 512;
const MAX_ID_CHARS = 256;

/** Posición de lectura de una conversación: pegada al final, o anclada a un mensaje con un desplazamiento. */
export interface ScrollAnchor {
  /** Estaba al final (siguiendo el streaming). Si es `true`, `seq` y `offset` no cuentan. */
  bottom: boolean;
  /** Secuencia del primer mensaje visible. */
  seq: number | null;
  /** Píxeles de ese mensaje que quedan por encima del borde superior de la lista. */
  offset: number;
}

export interface UiState {
  view: string;
  sideOpen: boolean;
  treeOpen: boolean;
  openTabs: string[];
  activeId: string | null;
  scroll: Record<string, ScrollAnchor>;
  /** Orden de las sesiones en el árbol (ids); sobrevive a cerrar sesiones y a reiniciar. */
  order?: string[];
  /** Orden de los proyectos en el árbol (nombres). */
  projectOrder?: string[];
}

/** Lo que se recupera de `localStorage`: cada campo ausente o inválido simplemente no viene. */
export type StoredUiState = Partial<UiState>;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= MAX_ID_CHARS;

/**
 * Valida un ancla de scroll.
 *
 * @param raw valor sin procesar.
 * @returns el ancla normalizada o `null` si no tiene la forma esperada.
 */
export function parseAnchor(raw: unknown): ScrollAnchor | null {
  if (!isRecord(raw) || typeof raw.bottom !== 'boolean') return null;
  if (raw.bottom) return { bottom: true, seq: null, offset: 0 };
  const { seq, offset } = raw;
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0) return null;
  if (typeof offset !== 'number' || !Number.isFinite(offset)) return null;
  return { bottom: false, seq, offset: Math.round(offset) };
}

function parseScroll(raw: unknown): Record<string, ScrollAnchor> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, ScrollAnchor> = {};
  for (const [id, value] of Object.entries(raw)) {
    const anchor = isId(id) ? parseAnchor(value) : null;
    if (anchor) out[id] = anchor;
  }
  return Object.fromEntries(Object.entries(out).slice(-MAX_ANCHORS));
}

/**
 * Valida el contenido ya decodificado de un sobre `{ v, data }`.
 *
 * @param raw JSON decodificado.
 * @returns los campos válidos, o `null` si no es un sobre de la versión vigente.
 */
export function parseUiState(raw: unknown): StoredUiState | null {
  if (!isRecord(raw) || raw.v !== UI_STATE_VERSION || !isRecord(raw.data)) return null;
  const d = raw.data;
  const state: StoredUiState = {};
  if (isId(d.view)) state.view = d.view;
  if (typeof d.sideOpen === 'boolean') state.sideOpen = d.sideOpen;
  if (typeof d.treeOpen === 'boolean') state.treeOpen = d.treeOpen;
  if (Array.isArray(d.openTabs)) state.openTabs = [...new Set(d.openTabs.filter(isId))].slice(0, MAX_TABS);
  if (d.activeId === null || isId(d.activeId)) state.activeId = d.activeId;
  if (Array.isArray(d.order)) state.order = [...new Set(d.order.filter(isId))].slice(-MAX_ORDER);
  if (Array.isArray(d.projectOrder)) state.projectOrder = [...new Set(d.projectOrder.filter(isId))].slice(-MAX_ORDER);
  const scroll = parseScroll(d.scroll);
  if (scroll) state.scroll = scroll;
  return state;
}

/**
 * Lee el estado guardado. Un valor ausente, con JSON corrupto, de otra versión o sin almacenamiento da `null`.
 *
 * @param storage almacenamiento (por defecto `localStorage`).
 */
export function loadUiState(storage: Storage | null = defaultStorage()): StoredUiState | null {
  try {
    const text = storage?.getItem(UI_STATE_KEY);
    return text ? parseUiState(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}

/**
 * Guarda el estado (los campos que aún no se conocen se omiten). Sin cuota o sin almacenamiento el estado simplemente no persiste.
 *
 * @param state estado a guardar.
 * @param storage almacenamiento (por defecto `localStorage`).
 * @returns `true` si se escribió.
 */
export function saveUiState(state: StoredUiState, storage: Storage | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(UI_STATE_KEY, JSON.stringify({ v: UI_STATE_VERSION, data: state }));
    return true;
  } catch {
    return false;
  }
}

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
