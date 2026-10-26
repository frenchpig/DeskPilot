import { describe, expect, it } from 'vitest';
import { IpcError } from '../../lib/ipc/client.ts';
import { attentionOf, stuckTasks } from './derive.ts';
import { MissionsSim } from './mock-sim.ts';
import { parseMission, parsePending, parseRows, type Agent } from './model.ts';

const COORD: Agent = { backend: 'claude', model: 'claude-opus-5-5' };

function fresh(): MissionsSim {
  return new MissionsSim();
}

describe('maqueta de misiones', () => {
  it('arranca con una misión en cada situación visible', () => {
    const sim = fresh();
    const attention = [...sim.missions.values()].map((m) => attentionOf(m));
    expect(attention).toEqual(['permission', 'approval', 'reconcile', 'done', 'paused']);
    const board = sim.board(null);
    expect(parseRows(board.overview)).toHaveLength(5);
    expect(board.mission).toBeUndefined();
  });

  it('el tablero con una misión abierta trae su detalle, pendientes y tareas en marcha', () => {
    const sim = fresh();
    const first = [...sim.missions.values()][0];
    const board = sim.board(first.id);
    expect(parseMission(board.mission)?.id).toBe(first.id);
    expect(parsePending(board.pending)).toHaveLength(1);
  });

  it('flujo completo: reparto, planes, aprobación, permiso, bloqueo, reintento y cierre', () => {
    const sim = fresh();
    const { mission_id: id } = sim.handle('mission_start', { team_id: 'team-pagos', coordinator: COORD, objective: 'Unificar [permiso] [bloqueo]', request_id: 'r1' }) as { mission_id: string };
    const m = sim.missions.get(id)!;
    expect(m.stage).toBe('routing');
    for (let i = 0; i < 3; i++) sim.advance(id);
    expect(m.stage).toBe('approval');
    expect(() => sim.handle('mission_approve', { mission_id: id, version: 9, fingerprint: m.fingerprint })).toThrow(/cambió/);
    sim.handle('mission_approve', { mission_id: id, version: m.version, fingerprint: m.fingerprint });
    expect(m.stage).toBe('executing');
    sim.advance(id);
    const p = sim.pending(id)[0];
    expect(p.tool).toBe('Bash');
    sim.handle('mission_answer', { mission_id: id, task_id: p.task_id, request_id: p.request_id, allow: true, reason: null, answer: null });
    expect(sim.pending(id)).toHaveLength(0);
    sim.advance(id);
    const [api, web] = m.tasks.filter((t) => t.stage === 'executing');
    expect(api.status.state).toBe('input-required');
    expect(stuckTasks(m).map((t) => t.id)).toEqual([api.id]);
    expect(web.status.state).toBe('submitted');
    // `task_blocker_v1`: la tarea en cola que espera a la detenida lo informa el tablero, y la detenida no.
    const tasks = parseMission(sim.board(id).mission)!.tasks;
    expect(tasks.find((t) => t.id === web.id)?.blocked_by).toMatchObject({ kind: 'dependency', task_id: api.id, state: 'input-required' });
    expect(tasks.find((t) => t.id === api.id)?.blocked_by ?? null).toBeNull();
    expect(() => sim.handle('mission_retry', { mission_id: id, task_id: api.id, reconciled: false })).toThrow(/revisaste/);
    sim.handle('mission_retry', { mission_id: id, task_id: api.id, reconciled: true, text: 'termina con un resumen', fresh: false, agent: null });
    expect(api.status.state).toBe('submitted');
    for (let i = 0; i < 12 && m.stage !== 'done'; i++) sim.advance(id);
    expect(m.stage).toBe('done');
    expect(m.report).toContain('Informe conjunto');
    expect(sim.handle('mission_artifact', { mission_id: id, artifact_id: `a-${api.id}` })).toMatchObject({ name: 'resultado.md' });
  });

  it('una misión nueva con el mismo request_id no se duplica', () => {
    const sim = fresh();
    const args = { team_id: 'team-pagos', coordinator: COORD, objective: 'Una', request_id: 'same' };
    const a = sim.handle('mission_start', args) as { mission_id: string };
    const b = sim.handle('mission_start', args) as { mission_id: string };
    expect(a.mission_id).toBe(b.mission_id);
    expect(() => sim.handle('mission_start', { ...args, request_id: 'x', objective: ' ' })).toThrow(/objective/);
    expect(() => sim.handle('mission_start', { ...args, request_id: 'y', team_id: 'nada' })).toThrow(IpcError);
  });

  it('pausar, reanudar y cancelar siguen las reglas de acciones', () => {
    const sim = fresh();
    const id = [...sim.missions.values()][0].id;
    sim.handle('mission_pause', { mission_id: id });
    expect(sim.missions.get(id)!.paused).toBe(true);
    sim.handle('mission_pause', { mission_id: id });
    sim.handle('mission_resume', { mission_id: id });
    sim.handle('mission_cancel', { mission_id: id });
    expect(sim.missions.get(id)!.canceled).toBe(true);
    expect(() => sim.handle('mission_pause', { mission_id: id })).toThrow(/cancelada/);
    expect(sim.pending(id)).toHaveLength(0);
  });

  it('el informe incompleto se acepta o se continúa sin replanificar', () => {
    const sim = fresh();
    const review = [...sim.missions.values()].find((m) => m.stage === 'reviewing')!;
    expect(review.paused).toBe(true);
    sim.handle('mission_followup', { mission_id: review.id, text: 'cubre Windows' });
    expect(review.paused).toBe(false);
    expect(review.tasks.filter((t) => t.status.state === 'canceled')).toHaveLength(0);
    const again = fresh();
    const r2 = [...again.missions.values()].find((m) => m.stage === 'reviewing')!;
    again.handle('mission_accept', { mission_id: r2.id });
    expect(r2.stage).toBe('done');
  });

  it('pedir cambios replanifica y cancela lo pendiente; resolver exige confirmar con el id', () => {
    const sim = fresh();
    const stuckMission = [...sim.missions.values()].find((m) => attentionOf(m) === 'reconcile')!;
    const [stuck] = stuckTasks(stuckMission);
    expect(() => sim.handle('mission_resolve', { mission_id: stuckMission.id, task_id: stuck.id, outcome: 'completed', summary: 'a mano', confirm: 'no' })).toThrow(/confirma/);
    sim.handle('mission_resolve', { mission_id: stuckMission.id, task_id: stuck.id, outcome: 'skipped', summary: 'no aplica', confirm: stuck.id });
    expect([stuck.resolution?.outcome, stuck.status.state]).toEqual(['skipped', 'canceled']);
    expect(stuckTasks(stuckMission)).toEqual([]);
    const pays = [...sim.missions.values()].find((m) => m.stage === 'approval')!;
    sim.handle('mission_message', { mission_id: pays.id, text: 'añade rollback' });
    expect(pays.stage).toBe('routing');
    expect(pays.messages).toHaveLength(1);
  });

  it('un equipo inválido se rechaza con el motivo del servicio y uno válido se guarda', () => {
    const sim = fresh();
    expect(() => sim.handle('team_put', { team: { id: 'x', name: 'X', members: [] } })).toThrow(/al menos un miembro/);
    const team = { id: 'x', name: 'X', members: [{ id: 'm', label: 'm', path: 'relativa', agent: { backend: 'claude', model: 'x' } }] };
    expect(() => sim.handle('team_put', { team })).toThrow(/ruta absoluta/);
    team.members[0].path = '/tmp';
    sim.handle('team_put', { team });
    expect((sim.handle('team_list', {}) as unknown[]).length).toBe(3);
  });

  it('las preguntas exigen todas las respuestas', () => {
    const sim = fresh();
    const { mission_id: id } = sim.handle('mission_start', { team_id: 'team-infra', coordinator: COORD, objective: 'Preguntar', request_id: 'q' }) as { mission_id: string };
    const m = sim.missions.get(id)!;
    for (let i = 0; i < 3; i++) sim.advance(id);
    sim.handle('mission_approve', { mission_id: id, version: m.version, fingerprint: m.fingerprint });
    sim.advance(id);
    sim.askQuestion(id);
    const p = sim.pending(id).find((x) => x.question)!;
    const partial = { answers: { '¿Qué política de reintentos usamos?': 'Fija' } };
    expect(() => sim.handle('mission_answer', { mission_id: id, task_id: p.task_id, request_id: p.request_id, allow: true, answer: partial })).toThrow(/todas las preguntas/);
    const full = { answers: { ...partial.answers, '¿Cuántos reintentos como máximo?': '3' } };
    sim.handle('mission_answer', { mission_id: id, task_id: p.task_id, request_id: p.request_id, allow: true, answer: full });
    expect(sim.pending(id)).toHaveLength(0);
    expect(m.tasks.find((t) => t.id === p.task_id)?.status.state).toBe('working');
  });
});
