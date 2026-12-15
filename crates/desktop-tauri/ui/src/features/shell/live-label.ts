/**
 * Nombre vivo de una sesión: el que puso la persona más un sufijo derivado del estado y de lo que hace. No se guarda
 * ni se envía al servicio: es solo presentación, así que un renombre manual nunca se pisa.
 */
import { chat, interactions, unseen } from '../../lib/stores/index.ts';
import type { SessionSummary } from '../../lib/types.ts';
import { sessionLine } from '../chat/activity.ts';
import type { Phase } from './session-end.ts';

/** Largo máximo del detalle en espacios estrechos (pestañas). */
export const TAB_DETAIL_MAX = 18;

const WORDS: Readonly<Partial<Record<Phase, string>>> = {
  starting: 'iniciando', busy: 'trabajando', waiting: 'espera respuesta', interrupted: 'error',
};
const ICONS: Readonly<Partial<Record<Phase, string>>> = { starting: '◌', busy: '▶', waiting: '⏸', interrupted: '✕' };

/** Acción actual de una sesión (también las que no están a la vista), con lo que se conozca de su conversación. */
export function sessionDetail(s: SessionSummary): string {
  const slice = chat.has(s.id) ? chat.slice(s.id) : null;
  return sessionLine({
    entries: slice?.entries ?? [], streaming: (slice?.streaming.length ?? 0) > 0, thinking: (slice?.thinking.length ?? 0) > 0,
    status: s.status, head: interactions.head(s.id), agents: s.active_agents, unseen: unseen.has(s.id), end: s,
  });
}

/**
 * Palabra de estado para el sufijo del nombre.
 *
 * @param phase fase mostrada de la sesión.
 * @param ready la sesión terminó y la persona aún no la ha visto.
 * @param silent el servicio no da señales desde hace un rato.
 * @returns `{ icon, word }`; `word` vacío si no hay nada que decir (ociosa, enlace caído).
 */
export function phaseTag(phase: Phase, ready: boolean, silent: boolean): { icon: string; word: string } {
  if (phase === 'busy' && silent) return { icon: '◌', word: 'sin señal' };
  if (ready && phase === 'idle') return { icon: '✓', word: 'listo' };
  return { icon: ICONS[phase] ?? '', word: WORDS[phase] ?? '' };
}

/**
 * Sufijo corto para pestañas: `▶ cargo test`, `⏸ permiso`, `✓ listo`.
 *
 * @param s sesión.
 * @param phase fase mostrada.
 * @param ready sesión lista sin ver.
 * @returns texto del sufijo, o `''` si no hay estado que mostrar.
 */
export function tabSuffix(s: SessionSummary, phase: Phase, ready: boolean): string {
  const tag = phaseTag(phase, ready, s.silent_since != null);
  if (!tag.word) return '';
  const detail = phase === 'busy' && !tag.word.startsWith('sin') ? sessionDetail(s) : '';
  const text = detail ? clip(detail, TAB_DETAIL_MAX) : tag.word;
  return `${tag.icon} ${text}`;
}

/**
 * Nombre completo `nombre · estado` para título, árbol y Mundo.
 *
 * @param label nombre de la sesión.
 * @param phase fase mostrada.
 * @param ready sesión lista sin ver.
 * @param silent sin señales del servicio.
 */
export function liveLabel(label: string, phase: Phase, ready: boolean, silent: boolean): string {
  const tag = phaseTag(phase, ready, silent);
  return tag.word ? `${label} · ${tag.word}` : label;
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
