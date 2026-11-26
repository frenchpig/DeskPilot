/** Qué cajas se muestran y en qué orden (`side_boxes` y las condiciones de cada caja en `src/ui/boxes.rs`). */
import type { PanelData } from './model.ts';

/**
 * Cajas del panel lateral, en el orden en que se reparten por sección. El agente ya no tiene caja propia (vive en la
 * barra del agente y en el pie del árbol) y el texto del turno, el recap y el log se leen en `history`.
 */
export const BOX_ORDER = ['plan', 'activity', 'flows', 'swarm', 'diff', 'worktrees', 'code', 'history'] as const;
export type BoxId = (typeof BOX_ORDER)[number];

/** Secciones del panel lateral: lo que pasa ahora, lo que cambia en disco y el historial. */
export const SIDE_TABS = [
  { id: 'now', label: 'Ahora' },
  { id: 'changes', label: 'Cambios' },
  { id: 'history', label: 'Historial' },
] as const;
export type SideTab = (typeof SIDE_TABS)[number]['id'];

/** Sección de cada caja. */
const TAB_OF: Record<BoxId, SideTab> = {
  plan: 'now', activity: 'now', flows: 'now', swarm: 'now',
  diff: 'changes', worktrees: 'changes', code: 'changes',
  history: 'history',
};

/** Filtros del historial, en el orden en que se ofrecen; cada uno reutiliza una caja existente. */
export const HISTORY_FILTERS = [
  { id: 'origin', label: 'Origen' },
  { id: 'asked', label: 'Preguntado' },
  { id: 'said', label: 'Dicho' },
  { id: 'recap', label: 'Resumen' },
  { id: 'log', label: 'Log' },
] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number]['id'];

/** Filtro con el que abre el historial: lo último que dijo el agente. */
export const DEFAULT_HISTORY_FILTER: HistoryFilter = 'said';

/**
 * Reparte las cajas visibles entre las secciones conservando el orden de `visibleBoxes`.
 *
 * @param boxes cajas visibles, en orden.
 * @returns cajas por sección.
 */
export function groupBoxes(boxes: readonly BoxId[]): Record<SideTab, BoxId[]> {
  const groups: Record<SideTab, BoxId[]> = { now: [], changes: [], history: [] };
  for (const id of boxes) groups[TAB_OF[id]].push(id);
  return groups;
}

export interface LayoutInput {
  data: PanelData;
  /** Agente de la sesión (`claude`, `codex`, `cursor`). */
  agent: string | undefined;
  /** Último Assistant persistido (no el stream). */
  lastAssistant?: string;
  /** Worktrees leídos del proyecto; `null` mientras no se conocen. */
  worktrees: number | null;
  /** Ejecuciones de workflow encontradas. */
  flows: number;
}

/**
 * Filtros del historial con algo que mostrar: origen (si difiere del último mensaje), preguntado y dicho aparecen solo
 * con datos; resumen y log están siempre.
 *
 * @param i datos de la sesión.
 * @returns filtros en el orden de `HISTORY_FILTERS`.
 */
export function visibleHistory(i: LayoutInput): HistoryFilter[] {
  const { data } = i;
  const show: Record<HistoryFilter, boolean> = {
    origin: data.origin !== '' && data.origin !== data.asked,
    asked: data.asked !== '',
    said: data.said !== '' || (i.lastAssistant ?? '') !== '',
    recap: true,
    log: true,
  };
  return HISTORY_FILTERS.map((f) => f.id).filter((id) => show[id]);
}

/**
 * Cajas visibles para una sesión, en orden.
 *
 * Siempre están: actividad, swarm e historial. El resto aparece solo con datos: plan (o el aviso de Cursor), worktrees
 * (más de uno), diff, código y workflows. El orden no depende del turno (ninguna caja sube o baja mientras el agente
 * trabaja); la única excepción es el swarm con subagentes activos, que queda primero.
 *
 * @param i datos de la sesión.
 */
export function visibleBoxes(i: LayoutInput): BoxId[] {
  const { data } = i;
  const show: Record<BoxId, boolean> = {
    plan: data.plan.length > 0 || data.planMarkdown !== '' || i.agent === 'cursor',
    activity: true,
    flows: i.flows > 0,
    swarm: true,
    diff: data.diff !== null,
    worktrees: (i.worktrees ?? 0) >= 2,
    code: data.typing !== null,
    history: true,
  };
  const order = BOX_ORDER.filter((id) => show[id]);
  if (data.agents.some((a) => a.done === null)) {
    order.splice(order.indexOf('swarm'), 1);
    order.unshift('swarm');
  }
  return order;
}
