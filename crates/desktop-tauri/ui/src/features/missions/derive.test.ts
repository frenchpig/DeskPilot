import { describe, expect, it } from 'vitest';
import {
  ago, attentionMark, attentionOf, bandOffersResume, blockedBy, blockedTasks, clip, describeBlocker, countsOf, dependenciesOf, dependentsOf, describeBlock, feedOf, lanesOf, laneName, longElapsed, progress,
  planMarkdown, segment, since, stuckTasks, summaryOrder, taskCause, taskGlyph, taskHint, taskLabel, taskStateLabel, urgent, waitingOn, windowOf,
} from './derive.ts';
import type { Mission, Row, Task } from './model.ts';

function task(id: string, member: string, partial: Partial<Task> = {}): Task {
  return {
    id, member_id: member, status: { state: 'submitted' }, stage: 'executing', instruction: `hacer ${id}`, dependencies: [], artifacts: [], messages: [],
    session_id: `s-${id}`, provider_session: null, error: null, input_tokens: null, output_tokens: null, cost_usd: null, started_at: null, finished_at: null,
    duration_ms: 0, turns: 0, block: null, blocked_at: null, resolution: null, ...partial,
  };
}

function mission(tasks: Task[], partial: Partial<Mission> = {}): Mission {
  return {
    id: 'm', team: { id: 't', name: 'Equipo', members: [{ id: 'a', label: 'api', path: '/a', agent: { backend: 'claude', model: 'x' } }, { id: 'b', label: 'web', path: '/b', agent: { backend: 'codex', model: 'y' } }] },
    coordinator: { backend: 'codex', model: 'test' }, objective: 'integrar', stage: 'executing', paused: false, canceled: false, version: 1, fingerprint: 'fp', plan: '',
    approval: null, tasks, messages: [], report: null, created_at: 100, events: [], stage_log: [{ stage: 'executing', at: 150 }], revision: 1, updated_at: 150, ...partial,
  };
}

describe('carriles y tareas', () => {
  const api = task('api', 'a', { status: { state: 'completed' }, started_at: 100, finished_at: 150 });
  const web = task('web', 'b', { dependencies: ['api'] });
  const route = task('route', 'coordinator', { stage: 'routing', status: { state: 'completed' } });
  const old = task('old', 'a', { stage: 'done', status: { state: 'completed' } });
  const m = mission([route, api, web, old]);

  it('el coordinador va primero y la ronda vigente excluye las tareas de rondas cerradas', () => {
    const lanes = lanesOf(m);
    expect(lanes.map((l) => l.title)).toEqual(['coordinador', 'api', 'web']);
    expect(lanes[0].agent).toBe('codex · test');
    expect(lanes[1].tasks.map((t) => t.id)).toEqual(['api']);
    expect(progress(m)).toEqual([2, 3]);
  });

  it('etiqueta las tareas de coordinación por su etapa y las de ejecución por su encargo', () => {
    expect(taskLabel(route, 20)).toBe('reparto');
    expect(taskLabel(api, 20)).toBe('hacer api');
    expect(taskLabel(task('x', 'a', { instruction: 'una   instrucción   larguísima para recortar' }), 12)).toBe('una instruc…');
    expect(clip('a b', 10)).toBe('a b');
  });

  it('dependencias en ambos sentidos', () => {
    expect(dependentsOf(m, 'api')).toEqual(['web']);
    expect(dependenciesOf(m, 'web')).toEqual(['api']);
    expect(dependenciesOf(m, 'nada')).toEqual([]);
  });

  it('una tarea en cola tras una dependencia detenida queda bloqueada, no en cola', () => {
    const stuck = task('api', 'a', { status: { state: 'input-required' }, block: { kind: 'empty_output', stop_reason: null, last_tool: null } });
    const mm = mission([stuck, web]);
    expect(blockedBy(mm, web)?.task?.id).toBe('api');
    expect([taskStateLabel(mm, web), taskGlyph(mm, web)]).toEqual(['bloqueada', '◌']);
    expect(taskStateLabel(mm, stuck)).toBe('detenida · revisa y decide');
    expect(waitingOn(mm, 'api')).toBe(1);
    expect(stuckTasks(mm).map((t) => t.id)).toEqual(['api']);
    const lanes = lanesOf(mm);
    expect([countsOf(lanes[1], mm).stuck, countsOf(lanes[2], mm).blocked, countsOf(lanes[2], mm).queued]).toEqual([1, 1, 0]);
    expect(attentionOf(mm)).toBe('reconcile');
  });

  it('con task_blocker_v1 manda blocked_by: dependencia o carpeta compartida sin conciliar', () => {
    const stuck = task('api', 'a', { status: { state: 'input-required' }, block: { kind: 'empty_output', stop_reason: null, last_tool: null } });
    const byDep = task('web', 'b', { dependencies: ['api'], blocked_by: { kind: 'dependency', task_id: 'api', member_id: 'a', label: 'api', state: 'input-required' } });
    const byFolder = task('docs', 'b', { blocked_by: { kind: 'folder', task_id: 'api', member_id: 'a', label: 'api', state: 'input-required', folder: '/home/x/shared' } });
    const ghost = task('ghost', 'b', { blocked_by: { kind: 'folder', task_id: 'otra', label: 'miembro lejano', state: 'failed', folder: '/f' } });
    const mm = mission([stuck, byDep, byFolder, ghost]);
    expect(blockedBy(mm, byDep)).toMatchObject({ kind: 'dependency', task: { id: 'api' }, folder: null });
    expect(blockedBy(mm, byFolder)).toMatchObject({ kind: 'folder', folder: '/home/x/shared' });
    expect(describeBlocker(mm, blockedBy(mm, byDep) as never)).toBe('depende de «hacer api» (detenida · revisa y decide)');
    expect(describeBlocker(mm, blockedBy(mm, byFolder) as never)).toBe('comparte la carpeta /home/x/shared con «hacer api» (detenida · revisa y decide), que está sin conciliar');
    expect(describeBlocker(mm, blockedBy(mm, ghost) as never)).toBe('comparte la carpeta /f con «miembro lejano» (falló), que está sin conciliar');
    expect(blockedTasks(mm).map((b) => [b.task.id, b.blocker.kind])).toEqual([['web', 'dependency'], ['docs', 'folder'], ['ghost', 'folder']]);
    expect(blockedBy(mm, task('libre', 'b'))).toBeNull();
  });

  it('esperar a una tarea en cola es normal', () => {
    expect(blockedBy(mission([task('api', 'a'), web]), web)).toBeNull();
  });

  it('la pregunta y el permiso no son conciliación', () => {
    const asking = task('api', 'a', { status: { state: 'input-required' }, block: { kind: 'question' } });
    expect(taskStateLabel(mission([asking]), asking)).toBe('pregunta pendiente');
    expect(attentionOf(mission([asking]))).toBe('question');
    expect(attentionOf(mission([task('p', 'a', { status: { state: 'auth-required' } })]))).toBe('permission');
    expect(stuckTasks(mission([asking]))).toEqual([]);
  });

  it('causa y salida de una tarea detenida, con honestidad si no quedó registrada', () => {
    const t = task('x', 'a', { block: { kind: 'empty_output', stop_reason: 'end_turn', last_tool: 'Edit a.rs' } });
    expect(taskCause(t)).toContain('sin texto final');
    expect(taskCause(t)).toContain('end_turn');
    expect(taskHint(t)).toContain('reintenta');
    expect(taskCause(task('y', 'a'))).toContain('versión anterior');
    expect(taskCause(task('z', 'a', { error: 'falló feo' }))).toBe('falló feo');
    expect(taskHint(task('q', 'a', { block: { kind: 'start_failed', text: 'x' } }))).toContain('configuración');
    expect(describeBlock({ kind: 'restarted', prior: { kind: 'incomplete' } })).toContain('antes');
    expect(describeBlock({ kind: 'permission', tool: 'Bash' })).toBe('espera permiso para Bash');
  });

  it('un cierre manual cuenta como satisfecha si se saltó', () => {
    const skipped = task('s', 'a', { status: { state: 'input-required' }, resolution: { outcome: 'skipped', summary: 'no aplica', at: 1 } });
    expect(progress(mission([skipped]))).toEqual([1, 1]);
    expect(taskStateLabel(mission([skipped]), skipped)).toBe('saltada a mano');
  });
});

describe('resumen', () => {
  const row = (id: string, attention: Row['attention'], updated_at: number): Row => ({ id, team: '', objective: id, stage: 'executing', paused: false, canceled: false, version: 0, done: 0, total: 0, cost_usd: 0, updated_at, attention });

  it('lo que necesita a la persona va primero y, dentro del grupo, lo más reciente', () => {
    const order = summaryOrder([row('listo', 'done', 9), row('viejo', 'running', 1), row('permiso', 'permission', 0), row('nuevo', 'running', 5)]);
    expect(order.map((r) => r.id)).toEqual(['permiso', 'nuevo', 'viejo', 'listo']);
    expect(urgent('approval') && urgent('reconcile') && !urgent('running')).toBe(true);
    expect(attentionMark('reconcile').label).not.toBe(attentionMark('question').label);
  });
});

describe('tiempo', () => {
  it('ventana y segmentos de la línea de tiempo', () => {
    const a = task('a', 'a', { started_at: 100, finished_at: 150 });
    const b = task('b', 'a', { started_at: 150 });
    const c = task('c', 'a');
    const m = mission([a, b, c]);
    const w = windowOf(m, 200);
    expect(w).toEqual([100, 200]);
    expect(segment(a, w, 200)).toEqual({ left: 0, width: 50 });
    expect(segment(b, w, 200)).toEqual({ left: 50, width: 50 });
    expect(segment(c, w, 200)).toBeNull();
    expect(segment(task('d', 'a', { started_at: 100, finished_at: 100 }), w, 200)?.width).toBeGreaterThanOrEqual(1.5);
  });

  it('formatos relativos', () => {
    expect([ago(100, 70), ago(1000, 400), ago(8000, 0), ago(200_000, 0)]).toEqual(['ahora', '10m', '2h', '2d']);
    expect([since(100, 100), since(1000, 400)]).toEqual(['ahora', 'hace 10m']);
    expect([longElapsed(45_000), longElapsed(200_000), longElapsed(3_900_000)]).toEqual(['45 s', '3 min 20 s', '1 h 05 min']);
  });
});

describe('plan', () => {
  it('une plan, tareas de ejecución e informe; sin plan lo dice', () => {
    const m = mission([task('api', 'a', { instruction: 'implementar API' })], { plan: '# Plan', report: 'todo bien' });
    expect(planMarkdown(m)).toBe('# Plan\n\n## Tareas\n\n- **api**: implementar API\n\n## Informe\n\ntodo bien');
    expect(planMarkdown(mission([]))).toContain('aún no propuso');
  });
});

describe('registro de eventos', () => {
  it('filtra herramientas, ordena lo más reciente primero y añade lo vivo', () => {
    const t = task('api', 'a');
    const m = mission([t]);
    m.events = [
      { seq: 0, at: 10, task_id: 'api', kind: 'task_state', state: 'working' },
      { seq: 1, at: 11, task_id: 'api', kind: 'tool', label: 'leyendo a.rs' },
      { seq: 2, at: 12, task_id: null, kind: 'stage', stage: 'approval' },
    ];
    const live = { api: [{ at: 13, label: 'ejecutando ls' }] };
    const hitos = feedOf(m, false, live);
    expect(hitos.map((i) => i.text)).toEqual(['etapa: aprobación', 'hacer api: en marcha']);
    expect(hitos[1]).toMatchObject({ who: 'api', glyph: '▶' });
    const todo = feedOf(m, true, live);
    expect(todo[0]).toMatchObject({ text: 'ejecutando ls', glyph: '·' });
    expect(feedOf(m, true, live, 'api')).toHaveLength(3);
    expect(feedOf(m, true, live, 'otra')).toHaveLength(0);
    expect(laneName(m, 'api')).toBe('api');
  });

  it('cada línea tiene una clave estable: un evento nuevo no cambia la de los anteriores', () => {
    const m = mission([task('api', 'a')]);
    m.events = [
      { seq: 0, at: 10, task_id: 'api', kind: 'task_state', state: 'working' },
      { seq: 1, at: 10, task_id: 'api', kind: 'task_state', state: 'working' },
    ];
    const live = { api: [{ at: 13, label: 'ls' }, { at: 13, label: 'ls' }] };
    const before = feedOf(m, true, live);
    const keys = before.map((i) => i.key);
    expect(new Set(keys).size, 'incluso con eventos y herramientas idénticos').toBe(keys.length);
    m.events = [...m.events, { seq: 2, at: 20, task_id: null, kind: 'stage', stage: 'approval' }];
    const after = feedOf(m, true, live);
    expect(after.slice(1).map((i) => i.key)).toEqual(keys);
    expect(after[0].key).toBe('e2');
  });

  it('el registro se corta en las líneas más recientes', () => {
    const m = mission([task('api', 'a')]);
    m.events = Array.from({ length: 10 }, (_, seq) => ({ seq, at: seq, task_id: 'api', kind: 'task_state' as const, state: 'working' as const }));
    expect(feedOf(m, false, {}, null, 3).map((i) => i.at)).toEqual([9, 8, 7]);
    expect(feedOf(m, false, {})).toHaveLength(10);
  });
});

describe('franja de estado', () => {
  it('ofrece «Reanudar» solo en una misión pausada que sigue viva', () => {
    expect(bandOffersResume(mission([], { paused: true }))).toBe(true);
    expect(bandOffersResume(mission([], { paused: false }))).toBe(false);
    expect(bandOffersResume(mission([], { paused: true, canceled: true }))).toBe(false);
    expect(bandOffersResume(mission([], { paused: true, stage: 'done' }))).toBe(false);
  });
});
