import type { JsonValue, Panels, PlanPanel, PlanStepStatus } from '../types.ts';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function stepStatus(raw: unknown): PlanStepStatus {
  const s = String(raw).toLowerCase();
  if (/done|complet/.test(s)) return 'done';
  if (/progress|active|doing/.test(s)) return 'active';
  return 'pending';
}

function planOf(raw: unknown): PlanPanel {
  if (isObj(raw) && Array.isArray(raw.steps)) return raw as unknown as PlanPanel;
  const items = Array.isArray(raw) ? raw : [];
  return {
    title: items.length > 0 ? 'Plan de la sesión' : 'Sin plan',
    steps: items.filter(isObj).map((p) => ({ text: String(p.title ?? ''), status: stepStatus(p.status) })),
  };
}

/**
 * Convierte los `panels` que emite el servicio (JSON libre) en el modelo de vista de los paneles laterales.
 *
 * El servicio envía `plan` como lista de `{title, status}`, `context_tokens` y `context_window`; el resto
 * (`diff`, `files`, `phases`, `queue`...) se interpretará en la fase de paneles. Un valor ya en forma de
 * vista (`plan.steps`) se acepta tal cual, que es lo que emite el servidor simulado.
 *
 * @param raw `snapshot.panels` o `PanelsMsg.panels`.
 * @returns paneles para la UI, o `null` si no hay datos.
 */
export function toPanels(raw: JsonValue | undefined): Panels | null {
  if (!isObj(raw)) return null;
  const view = raw as unknown as Partial<Panels>;
  return {
    plan: planOf(raw.plan),
    diff: view.diff && Array.isArray(view.diff.files) ? view.diff : { files: [] },
    usage: view.usage ?? { context: { used: num(raw.context_tokens), window: num(raw.context_window) } },
  };
}
