/** Qué cajas se muestran y en qué orden (`side_boxes` y las condiciones de cada caja en `src/ui/boxes.rs`). */
import type { PanelData } from './model.ts';

/** Orden de `config::MODULES`. */
export const BOX_ORDER = ['header', 'plan', 'worktrees', 'diff', 'code', 'origin', 'asked', 'said', 'flows', 'swarm', 'activity', 'recap', 'log'] as const;
export type BoxId = (typeof BOX_ORDER)[number];

/** Pestañas del panel lateral: lo de este turno, lo que se mueve en disco y subagentes, y el historial. */
export const SIDE_TABS = [
  { id: 'now', label: 'Ahora' },
  { id: 'work', label: 'Trabajo' },
  { id: 'log', label: 'Registro' },
] as const;
export type SideTab = (typeof SIDE_TABS)[number]['id'];

/** Pestaña de cada caja; la del agente queda fija encima de las pestañas. */
const TAB_OF: Record<Exclude<BoxId, 'header'>, SideTab> = {
  said: 'now', plan: 'now', asked: 'now', origin: 'now',
  swarm: 'work', code: 'work', diff: 'work', worktrees: 'work', flows: 'work',
  activity: 'log', recap: 'log', log: 'log',
};

/**
 * Reparte las cajas visibles entre las pestañas conservando el orden de `visibleBoxes`.
 *
 * @param boxes cajas visibles, en orden.
 * @returns cajas por pestaña (la del agente no entra en ninguna).
 */
export function groupBoxes(boxes: readonly BoxId[]): Record<SideTab, BoxId[]> {
  const groups: Record<SideTab, BoxId[]> = { now: [], work: [], log: [] };
  for (const id of boxes) if (id !== 'header') groups[TAB_OF[id]].push(id);
  return groups;
}

export interface LayoutInput {
  data: PanelData;
  /** Agente de la sesión (`claude`, `codex`, `cursor`). */
  agent: string | undefined;
  /** La sesión está trabajando. */
  busy: boolean;
  /** Texto del turno que llega por streaming. */
  streaming: string;
  /** Último Assistant persistido (no el stream). */
  lastAssistant?: string;
  /** Worktrees leídos del proyecto; `null` mientras no se conocen. */
  worktrees: number | null;
  /** Ejecuciones de workflow encontradas. */
  flows: number;
}

/**
 * Cajas visibles para una sesión, en orden.
 *
 * Siempre están: agente, swarm, actividad, recap y log. El resto aparece solo con datos: plan (o el aviso de
 * Cursor), worktrees (más de uno), diff, código, origen (si difiere del último mensaje), usuario, orquestador y workflows.
 * Con el turno en curso la caja del orquestador sube justo debajo del agente; con subagentes activos, el swarm
 * sube aún más y queda como primera caja tras el agente.
 *
 * @param i datos de la sesión.
 */
export function visibleBoxes(i: LayoutInput): BoxId[] {
  const { data } = i;
  const show: Record<BoxId, boolean> = {
    header: true,
    plan: data.plan.length > 0 || data.planMarkdown !== '' || i.agent === 'cursor',
    worktrees: (i.worktrees ?? 0) >= 2,
    diff: data.diff !== null,
    code: data.typing !== null,
    origin: data.origin !== '' && data.origin !== data.asked,
    asked: data.asked !== '',
    said: data.said !== '' || (i.lastAssistant ?? '') !== '',
    flows: i.flows > 0,
    swarm: true,
    activity: true,
    recap: true,
    log: true,
  };
  const boxes = BOX_ORDER.filter((id) => show[id]);
  const order = (!i.busy || !show.said)
    ? [...boxes]
    : (['header', 'said', ...boxes.filter((id) => id !== 'header' && id !== 'said')] as BoxId[]);
  if (data.agents.some((a) => a.done === null)) {
    const swarmAt = order.indexOf('swarm');
    if (swarmAt >= 0) order.splice(swarmAt, 1);
    order.splice(1, 0, 'swarm');
  }
  return order;
}
