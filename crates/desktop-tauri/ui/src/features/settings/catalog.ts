import { fold } from '../library/docs.ts';

/** Cómo se edita una opción (`settings::Kind` en `src/settings/mod.rs`). */
export type FieldKind = 'bool' | 'choice' | 'set' | 'integer' | 'float' | 'text' | 'list';

/** Cuándo tiene efecto un cambio, según el texto de `Apply::label` del servicio. */
export type ApplyWhen = 'live' | 'new_sessions';

/** Opción editable tal como la describe `settings_get`. */
export interface SettingField {
  /** `seccion.clave`. */
  id: string;
  section: string;
  key: string;
  /** Valor efectivo como texto editable (las listas, separadas por comas). */
  value: string;
  help: string;
  apply: ApplyWhen;
  /** El valor difiere del de por defecto. */
  modified: boolean;
  /** `null` con un servicio que aún no informa el tipo: se edita como texto. */
  kind: FieldKind | null;
  /** Valores cerrados (vacío si son libres). */
  choices: string[];
}

/** Sección del catálogo con sus opciones. */
export interface SettingSection {
  id: string;
  label: string;
  fields: SettingField[];
}

/** Respuesta de `settings_preview`. */
export interface SettingPreview {
  revision: string;
  /** Motivo por el que el cambio quita protecciones al agente y hay que confirmarlo; `null` si no hay riesgo. */
  risk: string | null;
  apply: ApplyWhen;
}

/** Respuesta de `settings_save`. */
export interface SettingSaved {
  revision: string;
}

/** Secciones en el orden y con los nombres de `SECTIONS` en `src/settings/catalog.rs` (una prueba las compara). */
export const SECTIONS: readonly (readonly [string, string])[] = [
  ['sessions', 'Sesiones'],
  ['claude', 'Claude'],
  ['codex', 'Codex'],
  ['cursor', 'Cursor'],
  ['ui', 'Interfaz'],
  ['layout', 'Panel'],
  ['theme', 'Colores'],
  ['keys', 'Atajos'],
  ['obsidian', 'Obsidian'],
];

const KINDS: readonly FieldKind[] = ['bool', 'choice', 'set', 'integer', 'float', 'text', 'list'];
const NEW_SESSIONS_LABEL = 'vale para las sesiones nuevas';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Traduce el texto de `Apply::label` del servicio.
 *
 * @param label «se aplica al momento» o «vale para las sesiones nuevas».
 * @returns el momento en que tiene efecto; ante un texto desconocido, `live`.
 */
export function parseApply(label: unknown): ApplyWhen {
  return label === NEW_SESSIONS_LABEL ? 'new_sessions' : 'live';
}

/**
 * Texto para el usuario de cuándo tiene efecto un cambio.
 *
 * @param when momento de aplicación.
 */
export function applyLabel(when: ApplyWhen): string {
  return when === 'live' ? 'Se aplica al momento' : 'Vale para las sesiones nuevas';
}

/**
 * Convierte los campos de `settings_get` (JSON libre) en opciones tipadas; descarta los mal formados.
 *
 * @param raw `SettingsDoc.fields`.
 * @returns opciones válidas, en el orden recibido.
 */
export function parseSettingFields(raw: readonly unknown[]): SettingField[] {
  return raw.flatMap((item) => {
    if (!isObj(item) || typeof item.section !== 'string' || typeof item.key !== 'string') return [];
    const kind = KINDS.find((k) => k === item.kind) ?? null;
    return [{
      id: typeof item.id === 'string' ? item.id : `${item.section}.${item.key}`,
      section: item.section,
      key: item.key,
      value: typeof item.value === 'string' ? item.value : String(item.value ?? ''),
      help: typeof item.help === 'string' ? item.help : '',
      apply: parseApply(item.apply),
      modified: item.modified === true,
      kind,
      choices: Array.isArray(item.choices) ? item.choices.filter((c): c is string => typeof c === 'string') : [],
    }];
  });
}

/**
 * Valida la respuesta de `settings_preview`.
 *
 * @param raw respuesta sin tipar.
 * @throws Error si falta la revisión.
 */
export function parsePreview(raw: unknown): SettingPreview {
  if (!isObj(raw) || typeof raw.revision !== 'string') throw new Error('respuesta de vista previa inválida');
  return { revision: raw.revision, risk: typeof raw.risk === 'string' && raw.risk !== '' ? raw.risk : null, apply: parseApply(raw.apply) };
}

/**
 * Valida la respuesta de `settings_save`.
 *
 * @param raw respuesta sin tipar.
 * @throws Error si no confirma el guardado o falta la revisión.
 */
export function parseSaved(raw: unknown): SettingSaved {
  if (!isObj(raw) || raw.saved !== true || typeof raw.revision !== 'string') throw new Error('respuesta de guardado inválida');
  return { revision: raw.revision };
}

/**
 * Agrupa las opciones por sección en el orden del catálogo; las secciones que el catálogo no conoce van al final.
 *
 * @param fields opciones.
 * @returns las secciones que tienen alguna opción.
 */
export function groupBySection(fields: readonly SettingField[]): SettingSection[] {
  const known = SECTIONS.map(([id, label]) => ({ id, label, fields: fields.filter((f) => f.section === id) }));
  const knownIds = new Set(SECTIONS.map(([id]) => id));
  const extra = [...new Set(fields.filter((f) => !knownIds.has(f.section)).map((f) => f.section))].map((id) => ({ id, label: id, fields: fields.filter((f) => f.section === id) }));
  return [...known, ...extra].filter((s) => s.fields.length > 0);
}

/**
 * Filtra por nombre y ayuda sin distinguir mayúsculas ni tildes; cada palabra debe aparecer.
 *
 * @param fields opciones.
 * @param query texto escrito; vacío devuelve todo.
 */
export function searchFields(fields: readonly SettingField[], query: string): SettingField[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...fields];
  return fields.filter((f) => {
    const hay = fold(`${f.id} ${f.key.replaceAll('_', ' ')} ${f.help}`);
    return words.every((w) => hay.includes(w));
  });
}

/**
 * Valores marcados de una opción de conjunto.
 *
 * @param text valor editable, separado por comas.
 */
export function splitSet(text: string): string[] {
  return text.split(',').map((s) => s.trim()).filter(Boolean);
}
