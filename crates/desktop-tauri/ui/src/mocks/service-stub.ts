/**
 * Servicio simulado de ajustes e instalación para pruebas (vitest y Playwright).
 *
 * `createServiceStub` es una función autocontenida: no usa nada de su módulo, de modo que Playwright
 * puede inyectarla en la página con `fn.toString()` y vitest la importa tal cual. Reproduce la semántica de
 * `src/desktop_settings.rs` (revisión por huella del archivo, riesgo con confirmación, validación por tipo) y de
 * `startup_check` (avance por sondeo; `apply:false` solo planifica).
 */

export interface StubField {
  section: string;
  key: string;
  value: string;
  help: string;
  apply: 'live' | 'new_sessions';
  kind: 'bool' | 'choice' | 'set' | 'integer' | 'float' | 'text' | 'list';
  choices: string[];
  /** Valor por defecto: la opción está «modificada» cuando difiere. */
  default: string;
}

export interface StubStartupStep {
  name: string;
  /** Cambios que aplicaría (`apply:false`) o aplicó (`apply:true`). */
  changes: number;
  foreign: string[];
  errors: string[];
}

export interface StubSeed {
  path: string;
  fields: StubField[];
  /** Sondeos que tarda la verificación en terminar. */
  startupPolls: number;
  startup: StubStartupStep[];
}

export interface StubService {
  handlers: Record<string, (args: Record<string, unknown>) => unknown>;
  /** Cambia un valor «desde fuera» (otra edición del archivo): la revisión cambia. */
  externalEdit(section: string, key: string, value: string): void;
  readonly state: { revision: string; saves: number; startupApplies: number };
}

/**
 * Crea el servicio simulado.
 *
 * @param seed opciones iniciales y plan de la verificación de instalación.
 * @returns manejadores por comando y utilidades para provocar cambios externos.
 */
export function createServiceStub(seed: StubSeed): StubService {
  const DANGEROUS = ['bypassPermissions', 'danger-full-access', 'never', 'force'];
  const fields = seed.fields.map((f) => ({ ...f }));
  let counter = 1;
  const state = { revision: 'rev-1', saves: 0, startupApplies: 0 };
  let run: { apply: boolean; polls: number } | null = null;

  const fail = (code: string, message: string): never => {
    throw { code, message };
  };
  const bump = (): void => {
    counter += 1;
    state.revision = `rev-${counter}`;
  };
  const find = (section: unknown, key: unknown) => {
    const field = fields.find((f) => f.section === section && f.key === key);
    return field ?? fail('remote', 'opción desconocida');
  };
  const applyLabel = (f: StubField): string => (f.apply === 'live' ? 'se aplica al momento' : 'vale para las sesiones nuevas');

  /** Valida y normaliza como `settings::parse_value`. */
  const parse = (f: StubField, raw: string): string => {
    const t = raw.trim();
    if (f.kind === 'integer' && !/^-?\d+$/.test(t)) return fail('remote', `«${t}» no es un número entero`);
    if (f.kind === 'float' && Number.isNaN(Number(t.replace(',', '.')))) return fail('remote', `«${t}» no es un número`);
    if (f.kind === 'bool' && !['true', 'false', 'sí', 'si', 'no', 'on', 'off'].includes(t)) return fail('remote', 'usa sí o no');
    if (f.kind === 'choice' && !f.choices.includes(t)) return fail('remote', `opciones: ${f.choices.join(', ')}`);
    if (f.kind === 'set') {
      const bad = t.split(',').map((s) => s.trim()).filter(Boolean).find((s) => !f.choices.includes(s));
      if (bad) return fail('remote', `«${bad}» no es una opción: ${f.choices.join(', ')}`);
    }
    return t;
  };
  const riskOf = (f: StubField, value: string): string | null => {
    const items = value.split(',').map((s) => s.trim());
    return items.some((v) => DANGEROUS.includes(v)) && (f.key === 'permission_mode' || f.key === 'sandbox' || f.key === 'mode_cycle')
      ? `${f.section}.${f.key} = ${value} quita las protecciones del agente`
      : null;
  };
  const target = (a: Record<string, unknown>) => {
    const f = find(a.section, a.key);
    const value = a.reset === true ? f.default : parse(f, String(a.text ?? ''));
    return { f, value };
  };

  const stepView = (step: StubStartupStep, index: number, polls: number, apply: boolean) => {
    const reached = polls > index;
    if (!reached) return { name: step.name, state: polls === index ? 'checking' : 'pending' };
    if (step.foreign.length > 0 || step.errors.length > 0) {
      return { name: step.name, state: 'issues', applied: apply ? step.changes : 0, foreign: step.foreign, errors: step.errors };
    }
    return { name: step.name, state: 'ok', applied: apply ? step.changes : 0 };
  };
  /** Avisos de las partes terminadas: en `apply:false` cada cambio pendiente es un «pendiente: …». */
  const notesView = (completed: number, apply: boolean): string[] =>
    apply ? [] : seed.startup.slice(0, completed).filter((s) => s.changes > 0).map((s) => `pendiente: sincronizar ${s.name} (${s.changes} cambios)`);

  const handlers: StubService['handlers'] = {
    settings_get: () => ({
      keys: Object.fromEntries(fields.filter((f) => f.section === 'keys').map((f) => [f.key, f.value])),
      path: seed.path,
      revision: state.revision,
      fields: fields.map((f) => ({
        id: `${f.section}.${f.key}`, section: f.section, key: f.key, value: f.value, help: f.help, apply: applyLabel(f),
        modified: f.value !== f.default, kind: f.kind, choices: f.choices,
      })),
    }),
    settings_preview: (a) => {
      const { f, value } = target(a);
      return { revision: state.revision, risk: riskOf(f, value), apply: applyLabel(f), path: seed.path };
    },
    settings_save: (a) => {
      const { f, value } = target(a);
      if (a.revision !== state.revision) return fail('conflict', 'el perfil cambió; recarga antes de guardar');
      if (riskOf(f, value) && a.confirm_risk !== true) return fail('remote', 'el cambio requiere confirmar el riesgo mostrado');
      f.value = value;
      state.saves += 1;
      bump();
      return { saved: true, path: seed.path, revision: state.revision };
    },
    startup_check: (a) => {
      const apply = a.apply === true;
      if (run && run.apply !== apply) return fail('conflict', 'hay una verificación en curso con otro modo; espera a que termine');
      run = run ?? { apply, polls: 0 };
      run.polls += 1;
      const polls = run.polls;
      const ready = polls > seed.startupPolls;
      const completed = ready ? seed.startup.length : polls - 1;
      const steps = seed.startup.map((s, i) => stepView(s, i, completed, apply));
      if (ready) {
        run = null;
        if (apply) state.startupApplies += 1;
      }
      return { ready, dry_run: !apply, steps, notes: notesView(completed, apply), failed: null, summary: null };
    },
  };

  return {
    handlers,
    externalEdit: (section, key, value) => {
      find(section, key).value = value;
      bump();
    },
    state,
  };
}

/** Semilla de la maqueta: opciones de varias secciones, una con riesgo y otra de atajos. */
export const DEFAULT_STUB_SEED: StubSeed = {
  path: '/home/ada/.config/agent-team-claude/config.toml',
  startupPolls: 3,
  startup: [
    { name: 'skills', changes: 0, foreign: [], errors: [] },
    { name: 'reglas', changes: 2, foreign: [], errors: [] },
    { name: 'agentes', changes: 0, foreign: [], errors: [] },
    { name: 'hooks', changes: 1, foreign: ['escribir ~/.codex/AGENTS.md'], errors: [] },
    { name: 'MCP agent-team', changes: 0, foreign: [], errors: [] },
  ],
  fields: [
    { section: 'sessions', key: 'orchestrator', value: 'false', kind: 'bool', choices: [], default: 'false', apply: 'new_sessions', help: 'activa la skill orquestador en sesiones normales de Claude, Codex y Cursor' },
    { section: 'claude', key: 'model', value: '', kind: 'text', choices: [], default: '', apply: 'new_sessions', help: 'vacío = el predeterminado de claude; alias opus / sonnet / haiku o id completo' },
    { section: 'claude', key: 'permission_mode', value: 'default', kind: 'choice', choices: ['plan', 'default', 'acceptEdits', 'auto', 'dontAsk', 'bypassPermissions'], default: 'default', apply: 'new_sessions', help: 'modo con que arranca cada sesión nueva; solo entre los modos disponibles' },
    { section: 'claude', key: 'mode_cycle', value: 'plan, default', kind: 'set', choices: ['plan', 'default', 'acceptEdits', 'auto', 'dontAsk', 'bypassPermissions'], default: 'plan, default', apply: 'live', help: 'modos disponibles: el atajo de modo rota solo entre ellos' },
    { section: 'claude', key: 'max_sessions', value: '8', kind: 'integer', choices: [], default: '8', apply: 'live', help: 'máximo de pestañas abiertas a la vez (1-99)' },
    { section: 'codex', key: 'sandbox', value: 'workspace-write', kind: 'choice', choices: ['read-only', 'workspace-write', 'danger-full-access'], default: 'workspace-write', apply: 'new_sessions', help: 'qué puede tocar Codex: solo leer, escribir en el proyecto o todo' },
    { section: 'cursor', key: 'model', value: 'auto', kind: 'text', choices: [], default: '', apply: 'new_sessions', help: 'vacío = auto; lista con `cursor-agent models`' },
    { section: 'ui', key: 'busy_tick_ms', value: '120', kind: 'integer', choices: [], default: '120', apply: 'live', help: 'milisegundos entre cuadros mientras se trabaja (50-1000)' },
    { section: 'ui', key: 'notify', value: 'bell', kind: 'choice', choices: ['bell', 'osc9', 'off'], default: 'bell', apply: 'live', help: 'aviso cuando una pestaña de fondo termina o pide permiso' },
    { section: 'layout', key: 'side_width_pct', value: '0', kind: 'integer', choices: [], default: '0', apply: 'live', help: 'ancho del panel lateral, 10-70 %; 0 = el del tema' },
    { section: 'theme', key: 'accent', value: '', kind: 'text', choices: [], default: '', apply: 'live', help: 'color principal, #rrggbb; vacío = el del tema' },
    { section: 'keys', key: 'new_session', value: 'f2', kind: 'text', choices: [], default: 'f2', apply: 'live', help: 'abre una sesión nueva' },
    { section: 'keys', key: 'settings', value: 'alt+s', kind: 'text', choices: [], default: 'alt+s', apply: 'live', help: 'abre este panel CONFIG' },
  ],
};
