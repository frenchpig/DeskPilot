/**
 * Modelo de vista de las 14 cajas del panel lateral y adaptador de `snapshot.panels`.
 *
 * La forma real es la de `panel_data` en `src/shared_sessions.rs` (`origin`, `asked`, `said`, `diff`,
 * `phases`, `agents`, `past_rounds`, `recap`, `log`, `stats`, `rate_limit`...). Los campos que el servicio
 * aún no proyecta (`age_ms` del log, `tokens_in/out` y `cost_usd` del recap, `started`/`ended` de los agentes,
 * `team`) son opcionales: la UI los usa cuando llegan y se degrada sin ellos.
 * El adaptador es tolerante: lo que no tiene la forma esperada queda con su valor vacío, nunca lanza.
 */

export type ActionKind = 'Search' | 'Edit' | 'Shell' | 'Spawn' | 'Web' | 'Other';
export type StepStatus = 'done' | 'active' | 'pending';
export type DiffOp = 'Same' | 'Add' | 'Del';

/** Clases de acción en el orden en que las muestra el panel. */
export const KINDS: readonly ActionKind[] = ['Edit', 'Shell', 'Search', 'Spawn', 'Web', 'Other'];

/** Marca sobre una barra de medidor: posición 0..1 y clase (`pace` = ritmo parejo, `threshold` = umbral de aviso). */
export interface GaugeMark { at: number; kind: 'pace' | 'threshold'; label?: string }

export interface PlanItem { title: string; status: StepStatus }
export interface PhaseAgent { label: string; model: string; done: boolean; said: string }
export interface Phase {
  title: string;
  status: StepStatus;
  /** Edad (ms) en la que empezó y terminó respecto a la lectura; `null` si no empezó o sigue en curso. */
  startedAgo: number | null;
  endedAgo: number | null;
  tools: number;
  kinds: Partial<Record<ActionKind, number>>;
  files: Record<string, number>;
  added: number;
  removed: number;
  agents: PhaseAgent[];
}
export interface DiffLine { op: DiffOp; text: string }
/** `null` es un salto entre tramos. */
export interface DiffPreview { file: string; lines: (DiffLine | null)[]; added: number; removed: number; hidden: number }
export interface Typing { file: string; text: string }
export interface SwarmAgent {
  id: string;
  label: string;
  kind: string;
  /** `null` mientras trabaja; si no, cómo terminó (`completed`, `failed`, `killed`...). */
  done: string | null;
  tools: number;
  tokens: number;
  summary: string;
  lastTool: string;
  /** Duración en ms hasta la lectura. */
  elapsedMs: number;
  /** Edades (ms) de inicio y fin respecto a la lectura; permiten situar la barra en el Gantt. */
  startedAgo: number | null;
  endedAgo: number | null;
}
export interface Recap {
  n: number;
  asked: string;
  said: string;
  tools: number;
  ms: number;
  failed: boolean;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
}
export interface LogEntry { kind: ActionKind; label: string; sub: boolean; ageMs: number | null }
export interface LimitWindow { utilization: number; resets_at: number }
export interface RateLimit { five_hour: LimitWindow | null; seven_day: LimitWindow | null }
export interface TeamMember { label: string; tab_key: string; busy: boolean; phase: string | null }
export interface TeamPanel { team_id: string; team_name: string; mission_id: string | null; members: TeamMember[]; log: string[] }

export interface PanelData {
  origin: string;
  asked: string;
  said: string;
  thought: string;
  plan: PlanItem[];
  phases: Phase[];
  diff: DiffPreview | null;
  typing: Typing | null;
  agents: SwarmAgent[];
  pastRounds: SwarmAgent[][];
  stats: Partial<Record<ActionKind, number>>;
  files: Record<string, number>;
  added: number;
  removed: number;
  log: LogEntry[];
  recap: Recap[];
  turns: number;
  costUsd: number;
  contextTokens: number;
  contextWindow: number;
  rateLimit: RateLimit | null;
  team: TeamPanel | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const optNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * Estado de un paso del plan a partir del `Debug` de `PlanStatus` (`Pending`, `InProgress`, `Completed`).
 *
 * @param raw valor del servicio.
 */
export function stepStatus(raw: unknown): StepStatus {
  const s = String(raw).toLowerCase();
  if (/done|complet/.test(s)) return 'done';
  if (/progress|active|doing/.test(s)) return 'active';
  return 'pending';
}

function kindOf(raw: unknown): ActionKind {
  return (KINDS as readonly string[]).includes(raw as string) ? (raw as ActionKind) : 'Other';
}

function counts<T extends string>(raw: unknown, keep: (k: string) => k is T): Partial<Record<T, number>> {
  const out: Partial<Record<T, number>> = {};
  if (isObj(raw)) for (const [k, v] of Object.entries(raw)) if (keep(k) && num(v) > 0) out[k] = num(v);
  return out;
}

const isKind = (k: string): k is ActionKind => (KINDS as readonly string[]).includes(k);

function fileCounts(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (isObj(raw)) for (const [k, v] of Object.entries(raw)) if (num(v) > 0) out[k] = num(v);
  return out;
}

function planOf(raw: unknown): PlanItem[] {
  if (isObj(raw) && Array.isArray(raw.steps)) {
    return raw.steps.filter(isObj).map((s) => ({ title: str(s.text), status: stepStatus(s.status) }));
  }
  return list(raw).filter(isObj).map((p) => ({ title: str(p.title ?? p.text), status: stepStatus(p.status) }));
}

function phaseOf(p: Obj): Phase {
  return {
    title: str(p.title),
    status: stepStatus(p.status),
    startedAgo: optNum(p.started),
    endedAgo: optNum(p.ended),
    tools: num(p.tools),
    kinds: counts(p.kinds, isKind),
    files: fileCounts(p.files),
    added: num(p.added),
    removed: num(p.removed),
    agents: list(p.agents).filter(isObj).map((a) => ({ label: str(a.label), model: str(a.model), done: a.done === true, said: str(a.said) })),
  };
}

function diffLine(raw: unknown): DiffLine | null {
  if (!isObj(raw)) return null;
  const op = raw.op === 'Add' || raw.op === 'Del' ? raw.op : 'Same';
  return { op, text: str(raw.text) };
}

const VIEW_OPS = { add: 'Add', del: 'Del', ctx: 'Same', hunk: 'Same' } as const;

/** Acepta el diff del servicio (`DiffPreview`) o la forma de vista de las maquetas (`files[]`). */
function diffOf(raw: unknown): DiffPreview | null {
  if (!isObj(raw)) return null;
  if (Array.isArray(raw.files)) {
    const f = raw.files.find(isObj);
    if (!f) return null;
    const lines = list(f.lines).filter(isObj).map((l): DiffLine => ({ op: VIEW_OPS[l.kind as keyof typeof VIEW_OPS] ?? 'Same', text: str(l.text) }));
    return { file: str(f.path), lines, added: num(f.add), removed: num(f.del), hidden: 0 };
  }
  if (typeof raw.file !== 'string') return null;
  return { file: raw.file, lines: list(raw.lines).map(diffLine), added: num(raw.added), removed: num(raw.removed), hidden: num(raw.hidden) };
}

function agentOf(a: Obj): SwarmAgent {
  const startedAgo = optNum(a.started);
  const endedAgo = optNum(a.ended);
  const span = startedAgo !== null ? Math.max(0, startedAgo - (endedAgo ?? 0)) : 0;
  return {
    id: str(a.id ?? a.task_id),
    label: str(a.label),
    kind: str(a.kind),
    done: typeof a.done === 'string' ? a.done : a.done === true ? 'completed' : null,
    tools: num(a.tools),
    tokens: num(a.tokens),
    summary: str(a.summary),
    lastTool: str(a.last_tool),
    elapsedMs: optNum(a.elapsed_ms) ?? span,
    startedAgo,
    endedAgo,
  };
}

function windowOf(raw: unknown): LimitWindow | null {
  return isObj(raw) && typeof raw.utilization === 'number' ? { utilization: raw.utilization, resets_at: num(raw.resets_at) } : null;
}

function rateLimitOf(raw: unknown): RateLimit | null {
  if (!isObj(raw)) return null;
  const limit = { five_hour: windowOf(raw.five_hour), seven_day: windowOf(raw.seven_day) };
  return limit.five_hour || limit.seven_day ? limit : null;
}

function teamOf(raw: unknown): TeamPanel | null {
  if (!isObj(raw) || typeof raw.team_name !== 'string') return null;
  return {
    team_id: str(raw.team_id),
    team_name: raw.team_name,
    mission_id: typeof raw.mission_id === 'string' ? raw.mission_id : null,
    members: list(raw.members).filter(isObj).map((m) => ({ label: str(m.label), tab_key: str(m.tab_key), busy: m.busy === true, phase: typeof m.phase === 'string' ? m.phase : null })),
    log: list(raw.log).filter((l): l is string => typeof l === 'string'),
  };
}

/**
 * Convierte `snapshot.panels` (JSON libre del servicio) en el modelo de las cajas.
 *
 * @param raw `panels` de `SnapshotDelta` o de `PanelsMsg`.
 * @returns datos listos para dibujar; todo en vacío si `raw` no es un objeto.
 */
export function parsePanelData(raw: unknown): PanelData {
  const p = isObj(raw) ? raw : {};
  const typing = isObj(p.code) && typeof p.code.file === 'string' ? { file: p.code.file, text: str(p.code.text) } : null;
  const usage = isObj(p.usage) ? p.usage : {};
  const ctx = isObj(usage.context) ? usage.context : {};
  return {
    origin: str(p.origin),
    asked: str(p.asked),
    said: str(p.said),
    thought: str(p.thought),
    plan: planOf(p.plan),
    phases: list(p.phases).filter(isObj).map(phaseOf),
    diff: diffOf(p.diff),
    typing,
    agents: list(p.agents).filter(isObj).map(agentOf),
    pastRounds: list(p.past_rounds).map((r) => list(r).filter(isObj).map(agentOf)),
    stats: counts(p.stats, isKind),
    files: fileCounts(p.files),
    added: num(p.added),
    removed: num(p.removed),
    log: list(p.log).filter(isObj).map((l) => ({ kind: kindOf(l.kind), label: str(l.label), sub: l.sub === true, ageMs: optNum(l.age_ms) })),
    recap: list(p.recap).filter(isObj).map((r) => ({
      n: num(r.n), asked: str(r.asked), said: str(r.said), tools: num(r.tools), ms: num(r.ms), failed: r.failed === true,
      tokensIn: num(r.tokens_in), tokensOut: num(r.tokens_out), costUsd: num(r.cost_usd),
    })),
    turns: num(p.turns),
    costUsd: num(p.cost_usd),
    contextTokens: num(p.context_tokens) || num(ctx.used),
    contextWindow: num(p.context_window) || num(ctx.window),
    rateLimit: rateLimitOf(p.rate_limit) ?? rateLimitOf(usage),
    team: teamOf(p.team),
  };
}
