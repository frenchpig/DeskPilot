import { describe, expect, it } from 'vitest';
import { actionEffect, actionLabel, blockedNotes, missionAction, TASK_ACTIONS, taskAction } from './actions.ts';
import type { Mission, Task } from './model.ts';

function task(partial: Partial<Task> = {}): Task {
  return {
    id: 't', member_id: 'a', status: { state: 'submitted' }, stage: 'executing', instruction: 'x', dependencies: [], artifacts: [], messages: [], session_id: 's',
    provider_session: 'p', error: null, input_tokens: null, output_tokens: null, cost_usd: null, started_at: null, finished_at: null, duration_ms: 0, turns: 0, ...partial,
  };
}

function mission(partial: Partial<Mission> = {}): Mission {
  return {
    id: 'm', team: { id: 't', name: 'E', members: [] }, coordinator: { backend: 'claude', model: 'x' }, objective: 'o', stage: 'executing', paused: false, canceled: false,
    version: 1, fingerprint: 'f', plan: '', approval: null, tasks: [], messages: [], report: null, created_at: 0, events: [], stage_log: [], revision: 0, updated_at: 0, ...partial,
  };
}

describe('acciones de misión', () => {
  it('aprobar exige etapa de aprobación y misión sin pausa', () => {
    expect(missionAction(mission({ stage: 'approval' }), 'approve', false).allowed).toBe(true);
    expect(missionAction(mission(), 'approve', false).why).toContain('no espera aprobación');
    expect(missionAction(mission({ stage: 'approval', paused: true }), 'approve', false).why).toContain('reanuda');
  });

  it('pausar, reanudar y cancelar respetan el estado', () => {
    expect(missionAction(mission({ paused: true }), 'pause', false).why).toBe('ya está en pausa');
    expect(missionAction(mission({ stage: 'done' }), 'cancel', false).why).toBe('la misión ya terminó');
    expect(missionAction(mission(), 'resume', false).why).toBe('no está en pausa');
    expect(missionAction(mission({ paused: true }), 'resume', false).allowed).toBe(true);
    expect(missionAction(mission({ canceled: true }), 'pause', false).why).toContain('cancelada');
  });

  it('replanificar no se ofrece con turnos en marcha', () => {
    expect(missionAction(mission(), 'message', true).allowed).toBe(false);
    expect(missionAction(mission(), 'message', false).allowed).toBe(true);
  });

  it('aceptar la revisión exige informe, pausa y nada en marcha; indicar solo la etapa', () => {
    const reviewing = mission({ stage: 'reviewing', paused: true, report: 'listo' });
    expect(missionAction(reviewing, 'accept', false).allowed).toBe(true);
    expect(missionAction(reviewing, 'accept', true).why).toContain('terminen');
    expect(missionAction(mission({ stage: 'reviewing', paused: true }), 'accept', false).why).toContain('informe');
    expect(missionAction(mission({ stage: 'reviewing' }), 'accept', false).why).toContain('pausa');
    expect(missionAction(mission(), 'accept', false).why).toContain('revisión');
    expect(missionAction(reviewing, 'followup', true).allowed).toBe(true);
    expect(missionAction(mission(), 'followup', false).allowed).toBe(false);
    expect(missionAction(mission(), 'retry', false).why).toContain('no es una acción de misión');
  });
});

describe('acciones de tarea', () => {
  const stuck = task({ status: { state: 'input-required' }, block: { kind: 'incomplete' } });

  it('una tarea detenida admite todas las acciones de tarea', () => {
    for (const a of TASK_ACTIONS) expect(taskAction(mission(), stuck, a, false).allowed, a).toBe(true);
    expect(taskAction(mission(), task(), 'retry', false).why).toContain('detenidas o fallidas');
  });

  it('una tarea en marcha no admite acciones ni abrir su sesión', () => {
    expect(taskAction(mission(), stuck, 'retry', true).why).toContain('sigue en marcha');
    expect(taskAction(mission(), stuck, 'open', true).why).toContain('en marcha');
    expect(taskAction(mission(), task({ provider_session: null }), 'open', false).why).toContain('aún no hay sesión');
  });

  it('una tarjeta pendiente se responde antes', () => {
    const asking = task({ status: { state: 'input-required' }, block: { kind: 'question' } });
    expect(taskAction(mission(), asking, 'retry', false).why).toContain('tarjeta');
  });

  it('de rondas anteriores o del coordinador no se cierran a mano', () => {
    expect(taskAction(mission({ stage: 'reviewing' }), stuck, 'retry', false).why).toContain('etapa anterior');
    const coord = task({ member_id: 'coordinator', stage: 'executing', status: { state: 'failed' } });
    expect(taskAction(mission(), coord, 'resolve', false).why).toContain('de ejecución');
    expect(taskAction(mission(), coord, 'retry', false).allowed).toBe(true);
    expect(taskAction(mission({ canceled: true }), stuck, 'retry', false).why).toContain('cancelada');
    expect(taskAction(mission(), stuck, 'approve', false).why).toContain('no es una acción de tarea');
  });

  it('etiquetas y efectos descriptivos para todas', () => {
    for (const a of [...TASK_ACTIONS, 'approve', 'pause', 'resume', 'cancel', 'message', 'accept', 'followup'] as const) {
      expect(actionLabel(a).length).toBeGreaterThan(2);
      expect(actionEffect(a).length).toBeGreaterThan(5);
    }
  });

  it('los motivos visibles omiten lo permitido y agrupan los botones con el mismo motivo', () => {
    const no = { allowed: false, why: 'la misión ya terminó' };
    const ok = { allowed: true, why: '' };
    expect(blockedNotes([['Pausar', no], ['Cancelar', no], ['Reanudar', ok], ['Aprobar', { allowed: false, why: '' }]])).toEqual(['Pausar y Cancelar: la misión ya terminó']);
    expect(blockedNotes([['Reanudar', ok]])).toEqual([]);
  });
});
