/**
 * Paneles que el servicio lee de disco bajo demanda (`session_panel`): worktrees y workflows.
 * Con `panel_items_v1` llegan como `items` estructurados; sin él, como texto (`read_panel` en
 * `src/shared_sessions.rs`) que se interpreta aquí. `worktreesOf` y `flowsOf` prefieren los `items` si los hay.
 */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export interface FlowAgent { label: string; state: string; phase: string; summary: string }
export interface FlowRun { name: string; status: string; tools: number; tokens: number; agents: FlowAgent[] }
export interface FlowPhase { title: string; agents: FlowAgent[] }
export interface FlowsView { runs: FlowRun[]; notice: string | null }

const RUNNING_STATES = ['progress', 'running'];
/** Si el agente de un workflow sigue trabajando. */
export const isFlowLive = (a: FlowAgent): boolean => RUNNING_STATES.includes(a.state);
/** Si la ejecución sigue en curso. */
export const isRunLive = (r: FlowRun): boolean => r.status === 'running' || r.agents.some(isFlowLive);

function parseAgents(lines: string[]): FlowAgent[] {
  const agents: FlowAgent[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('  ') || lines[i].startsWith('   ')) continue;
    const parts = lines[i].trim().split(' · ');
    if (parts.length < 3) continue;
    const phase = parts.pop() as string;
    const state = parts.pop() as string;
    agents.push({ label: parts.join(' · '), state, phase, summary: (lines[i + 1] ?? '').trim() });
    i += 1;
  }
  return agents;
}

/**
 * Interpreta el texto del panel `flows`.
 *
 * Cada ejecución son: `nombre · estado`, `N herramientas · M tokens` y, por agente, `  etiqueta · estado · fase`
 * seguido de su último resumen sangrado. Una respuesta que no tiene esa forma (por ejemplo «Sin workflows todavía»)
 * se devuelve como aviso.
 *
 * @param text contenido del panel.
 */
export function parseFlows(text: string): FlowsView {
  const runs: FlowRun[] = [];
  const notes: string[] = [];
  for (const block of text.split('\n\n').map((b) => b.replace(/\s+$/, '')).filter(Boolean)) {
    const lines = block.split('\n');
    const head = lines[0].split(' · ');
    const totals = /^(\d+) herramientas · (\d+) tokens$/.exec(lines[1] ?? '');
    if (head.length >= 2 && totals) {
      runs.push({ name: head.slice(0, -1).join(' · '), status: head[head.length - 1], tools: Number(totals[1]), tokens: Number(totals[2]), agents: parseAgents(lines.slice(2)) });
    } else {
      notes.push(block);
    }
  }
  return { runs, notice: runs.length === 0 && notes.length > 0 ? notes.join('\n') : null };
}

/**
 * Agrupa los agentes de una ejecución por fase, en el orden en que aparecen.
 *
 * @param run ejecución.
 */
export function flowPhases(run: FlowRun): FlowPhase[] {
  const phases: FlowPhase[] = [];
  for (const a of run.agents) {
    const found = phases.find((p) => p.title === a.phase);
    if (found) found.agents.push(a);
    else phases.push({ title: a.phase, agents: [a] });
  }
  return phases;
}

export interface Worktree {
  branch: string;
  path: string;
  main: boolean;
  staged: number;
  modified: number;
  untracked: number;
  conflicts: number;
  ahead: number;
  behind: number;
  subject: string;
}
export interface WorktreesView { items: Worktree[]; error: string | null }

const DIRTY_KEYS = { '+': 'staged', '~': 'modified', '?': 'untracked', '!': 'conflicts' } as const;

function parseWorktree(lines: string[], main: boolean): Worktree {
  const wt: Worktree = { branch: lines[0], path: lines[1], main, staged: 0, modified: 0, untracked: 0, conflicts: 0, ahead: 0, behind: 0, subject: lines.slice(3).join(' ').trim() };
  for (const m of (lines[2] ?? '').matchAll(/([+~?!↑↓])(\d+)/g)) {
    const n = Number(m[2]);
    if (m[1] === '↑') wt.ahead = n;
    else if (m[1] === '↓') wt.behind = n;
    else wt[DIRTY_KEYS[m[1] as keyof typeof DIRTY_KEYS]] = n;
  }
  return wt;
}

/**
 * Interpreta el texto del panel `worktrees`: por worktree, rama, carpeta, `cambios · distancia` y asunto del último commit.
 * El primero es el principal. Un texto que no tiene esa forma es el mensaje de error del servicio.
 *
 * @param text contenido del panel.
 */
export function parseWorktrees(text: string): WorktreesView {
  const blocks = text.split('\n\n').map((b) => b.split('\n')).filter((b) => b.length >= 3 && b[1].startsWith('/'));
  if (blocks.length === 0) return { items: [], error: text.trim() || null };
  return { items: blocks.map((b, i) => parseWorktree(b, i === 0)), error: null };
}

/**
 * Worktrees a partir de los `items` estructurados (`panel_items_v1`).
 *
 * @param items `items` de `session_panel{worktrees}`.
 * @returns la lista (el primero es el principal), o `null` si no hay `items` utilizables.
 */
export function worktreesFromItems(items: unknown): Worktree[] | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  return items.filter(isObj).map((w) => ({
    branch: text(w.label) || text(w.branch), path: text(w.path), main: w.main === true,
    staged: count(w.staged), modified: count(w.modified), untracked: count(w.untracked), conflicts: count(w.conflicts),
    ahead: count(w.ahead), behind: count(w.behind), subject: text(w.subject),
  }));
}

/**
 * Ejecuciones de workflows a partir de los `items` estructurados (`panel_items_v1`).
 *
 * @param items `items` de `session_panel{flows}`.
 * @returns las ejecuciones, o `null` si no hay `items` utilizables.
 */
export function flowsFromItems(items: unknown): FlowRun[] | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  return items.filter(isObj).map((r) => ({
    name: text(r.name), status: text(r.status), tools: count(r.total_tool_calls), tokens: count(r.total_tokens),
    agents: (Array.isArray(r.agents) ? r.agents : []).filter(isObj).map((a) => ({
      label: text(a.label), state: text(a.state), phase: text(a.phase_title), summary: text(a.last_summary) || text(a.last_tool),
    })),
  }));
}

/** Lectura de un panel de disco: el texto y, si el servicio los trae, los `items` estructurados. */
export interface DiskContent { text: string; items?: unknown }

/**
 * Worktrees de una lectura: los `items` si existen y, si no, el texto interpretado (que también trae el mensaje de error).
 *
 * @param content lectura del panel `worktrees`.
 */
export function worktreesOf(content: DiskContent | null): WorktreesView {
  const items = worktreesFromItems(content?.items);
  return items ? { items, error: null } : parseWorktrees(content?.text ?? '');
}

/**
 * Ejecuciones de una lectura: los `items` si existen y, si no, el texto interpretado.
 *
 * @param content lectura del panel `flows`.
 */
export function flowsOf(content: DiskContent | null): FlowsView {
  const runs = flowsFromItems(content?.items);
  return runs ? { runs, notice: null } : parseFlows(content?.text ?? '');
}

/** Archivos con cualquier cambio pendiente. */
export const dirtyCount = (w: Worktree): number => w.staged + w.modified + w.untracked + w.conflicts;

/**
 * Resumen de cambios de archivos: `+2 ~3 ?1 !1`, vacío si está limpio.
 *
 * @param w worktree.
 */
export function dirtyLabel(w: Worktree): string {
  return ([['+', w.staged], ['~', w.modified], ['?', w.untracked], ['!', w.conflicts]] as const).filter(([, n]) => n > 0).map(([s, n]) => `${s}${n}`).join(' ');
}

/**
 * Distancia a la rama base: `↑2 ↓1`, vacío si está al día.
 *
 * @param w worktree.
 */
export function distanceLabel(w: Worktree): string {
  return ([['↑', w.ahead], ['↓', w.behind]] as const).filter(([, n]) => n > 0).map(([s, n]) => `${s}${n}`).join(' ');
}

/**
 * Si el worktree contiene la carpeta de la sesión.
 *
 * @param w worktree.
 * @param cwd carpeta de la sesión activa.
 */
export function isCurrent(w: Worktree, cwd: string): boolean {
  return cwd === w.path || cwd.startsWith(`${w.path}/`);
}
