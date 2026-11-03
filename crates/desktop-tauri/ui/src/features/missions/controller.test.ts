import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { IpcError, type IpcClient } from '../../lib/ipc/client.ts';
import { connection, startRuntime } from '../../lib/stores/index.ts';
import { MissionsController, failureText } from './controller.svelte.ts';
import { MissionsSim } from './mock-sim.ts';
import type { Agent } from './model.ts';
import { missionsOfProject } from './tree.svelte.ts';

const COORD: Agent = { backend: 'claude', model: 'opus' };

/** Cliente que delega las misiones en el simulador y registra las llamadas. */
function fakeIpc(sim: MissionsSim, calls: { cmd: string; args: Record<string, unknown> }[]): IpcClient & { fail: string | null } {
  const ipc = {
    kind: 'mock' as const,
    fail: null as string | null,
    async start() {
      return () => undefined;
    },
    async call(cmd: string, ...rest: unknown[]) {
      const args = (rest[0] ?? {}) as Record<string, unknown>;
      calls.push({ cmd, args });
      if (ipc.fail && cmd === ipc.fail) throw new IpcError('outcome_unknown', 'se cortó');
      const reply = sim.handle(cmd, args);
      if (reply !== undefined || cmd === 'sync_select_mission') return reply;
      return cmd === 'settings_get' ? { keys: {}, fields: [] } : [];
    },
  };
  return ipc as unknown as IpcClient & { fail: string | null };
}

describe('MissionsController', () => {
  let sim: MissionsSim;
  let ctl: MissionsController;
  let ipc: ReturnType<typeof fakeIpc>;
  let calls: { cmd: string; args: Record<string, unknown> }[];

  beforeAll(() => {
    connection.set({ state: 'connected', transport: 'mock', attempt: 0, message: null, features: ['followup'], latency_ms: 1 });
  });

  beforeEach(async () => {
    sim = new MissionsSim();
    calls = [];
    ipc = fakeIpc(sim, calls);
    await startRuntime(ipc);
    calls.length = 0;
    ctl = new MissionsController();
    ctl.absorb(sim.board(null));
  });

  const firstId = (): string => [...sim.missions.values()][0].id;

  it('el resumen se carga del tablero y abrir una misión la sigue y pide su detalle', async () => {
    expect(ctl.rows).toHaveLength(5);
    expect(ctl.loaded).toBe(true);
    await ctl.open(firstId());
    expect(calls.map((c) => c.cmd)).toEqual(['sync_select_mission', 'mission_board']);
    expect(calls[0].args).toEqual({ mission: firstId() });
    expect(ctl.detail?.id).toBe(firstId());
    expect(ctl.pending).toHaveLength(1);
    await ctl.summary();
    expect(ctl.detail).toBeNull();
    expect(calls.at(-1)).toMatchObject({ cmd: 'sync_select_mission', args: { mission: null } });
  });

  it('un tablero idéntico no sustituye los datos ya guardados (no avisa a la vista)', async () => {
    await ctl.open(firstId());
    const kept = { rows: ctl.rows, detail: ctl.detail, pending: ctl.pending, active: ctl.active, live: ctl.live };
    ctl.absorb(sim.board(firstId()));
    expect(ctl.rows).toBe(kept.rows);
    expect(ctl.detail).toBe(kept.detail);
    expect(ctl.pending).toBe(kept.pending);
    expect(ctl.active).toBe(kept.active);
    expect(ctl.live).toBe(kept.live);
    await ctl.pause();
    expect(ctl.detail?.paused).toBe(true);
    expect(ctl.detail, 'un cambio real sí actualiza').not.toBe(kept.detail);
  });

  it('un tablero sin cambios en la misión conserva la que ya tenía', async () => {
    await ctl.open(firstId());
    const board = sim.board(firstId());
    delete board.mission;
    board.mission_unchanged = true;
    ctl.absorb(board);
    expect(ctl.detail?.id).toBe(firstId());
    const other = sim.board([...sim.missions.keys()][1]);
    ctl.absorb(other);
    expect(ctl.detail?.id, 'una misión de otra no sustituye a la abierta').toBe(firstId());
  });

  it('las órdenes van de una en una y un fallo queda como aviso sin romper la vista', async () => {
    await ctl.open(firstId());
    const slow = ctl.pause();
    expect(await ctl.resume(), 'una segunda orden mientras hay una en curso se ignora').toBe(false);
    expect(await slow).toBe(true);
    expect(ctl.detail?.paused).toBe(true);
    expect(await ctl.pause()).toBe(true);
    ipc.fail = 'mission_cancel';
    expect(await ctl.cancel()).toBe(false);
    expect(ctl.error).toContain('No se sabe si el servicio recibió la orden');
    expect(ctl.busy).toBe(false);
  });

  it('un rechazo del servicio muestra su motivo', async () => {
    await ctl.open(firstId());
    expect(await ctl.approve()).toBe(false);
    expect(calls.some((c) => c.cmd === 'mission_approve'), 'no se envía lo que la regla ya descarta').toBe(false);
    expect(await ctl.followup('x')).toBe(false);
    expect(ctl.error).toContain('no está en revisión');
    expect(failureText(new IpcError('remote', 'motivo'))).toBe('motivo');
  });

  it('aprobar envía la versión y la huella que la persona revisó', async () => {
    const id = [...sim.missions.values()].find((m) => m.stage === 'approval')!.id;
    await ctl.open(id);
    const m = ctl.detail!;
    expect(await ctl.approve()).toBe(true);
    expect(calls.find((c) => c.cmd === 'mission_approve')?.args).toEqual({ mission_id: id, version: m.version, fingerprint: m.fingerprint });
    expect(ctl.detail?.stage).toBe('executing');
  });

  it('permitir, denegar con motivo y responder preguntas arman la orden del servicio', async () => {
    await ctl.open(firstId());
    const p = ctl.pending[0];
    expect(await ctl.allow(p, true)).toBe(true);
    expect(calls.find((c) => c.cmd === 'mission_answer')?.args).toMatchObject({ allow: true, reason: null, answer: null, request_id: p.request_id });
    sim.askQuestion(firstId());
    await ctl.refresh();
    const q = ctl.pending.find((x) => x.question)!;
    expect(await ctl.answer(q, ['Exponencial', '3'])).toBe(true);
    expect(calls.filter((c) => c.cmd === 'mission_answer').at(-1)?.args.answer).toEqual({ answers: { '¿Qué política de reintentos usamos?': 'Exponencial', '¿Cuántos reintentos como máximo?': '3' } });
  });

  it('reintentar y cerrar a mano confirman con el id de la tarea', async () => {
    const id = [...sim.missions.values()].find((m) => m.tasks.some((t) => t.status.state === 'input-required'))!.id;
    await ctl.open(id);
    const task = ctl.detail!.tasks.find((t) => t.status.state === 'input-required')!;
    expect(await ctl.resolve(task, 'completed', '  ')).toBe(false);
    expect(await ctl.resolve(task, 'completed', 'revisé el diff')).toBe(true);
    expect(calls.find((c) => c.cmd === 'mission_resolve')?.args).toMatchObject({ confirm: task.id, outcome: 'completed', summary: 'revisé el diff' });
    expect(ctl.detail?.tasks.find((t) => t.id === task.id)?.status.state).toBe('completed');
  });

  it('iniciar una misión reutiliza el request_id tras un resultado desconocido y la abre al terminar', async () => {
    await ctl.newMission('team-pagos');
    ipc.fail = 'mission_start';
    expect(await ctl.start('team-pagos', COORD, 'Objetivo')).toBe(false);
    ipc.fail = null;
    expect(await ctl.start('team-pagos', COORD, 'Objetivo')).toBe(true);
    const ids = calls.filter((c) => c.cmd === 'mission_start').map((c) => c.args.request_id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    expect(ctl.page.kind).toBe('mission');
    expect(sim.missions.size).toBe(6);
  });

  it('guardar un equipo vuelve a la lista; uno inválido deja el editor y el motivo', async () => {
    await ctl.editTeam(null);
    expect(ctl.page.kind).toBe('team-edit');
    const team = (ctl.page as { team: Parameters<typeof ctl.saveTeam>[0] }).team;
    expect(await ctl.saveTeam(team)).toBe(false);
    expect(ctl.error).toBeTruthy();
    expect(ctl.page.kind).toBe('team-edit');
    team.members[0] = { ...team.members[0], path: '/tmp', agent: { backend: 'claude', model: 'x' } };
    expect(await ctl.saveTeam(team)).toBe(true);
    expect(ctl.page.kind).toBe('teams');
    expect(ctl.teams).toHaveLength(3);
  });

  it('abrir la sesión de una tarea pide crearla con su sesión del proveedor', async () => {
    const id = [...sim.missions.values()].find((m) => m.stage === 'done')!.id;
    await ctl.open(id);
    const task = ctl.detail!.tasks.find((t) => t.provider_session)!;
    const ok = await ctl.openSession(task);
    expect(ok).toBe(true);
    const create = calls.find((c) => c.cmd === 'session_command')?.args.command as { type: string; data: { resume: string } };
    expect(create.type).toBe('create');
    expect(create.data.resume).toBe(task.provider_session);
  });

  it('selectTask, openArtifact y showFeed gobiernan el panel lateral', async () => {
    await ctl.open(firstId());
    const t = ctl.detail!.tasks[0];
    ctl.selectTask(t.id);
    expect([ctl.side, ctl.selectedTask?.id]).toEqual(['task', t.id]);
    ctl.openArtifact('a1', 'r.md');
    expect([ctl.side, ctl.artifact?.name]).toEqual(['artifact', 'r.md']);
    ctl.showFeed();
    expect([ctl.side, ctl.artifact]).toEqual(['feed', null]);
    expect(ctl.followupSupported).toBe(true);
  });
});

describe('misiones bajo cada proyecto', () => {
  it('cruza el equipo de cada misión con las carpetas de sus miembros, lo urgente primero', () => {
    const sim = new MissionsSim();
    const rows = sim.board(null).overview as unknown as Parameters<typeof missionsOfProject>[0];
    const teams = sim.handle('team_list', {}) as Parameters<typeof missionsOfProject>[1];
    const pagos = missionsOfProject(rows, teams, '/home/wiwo/vacio/primeros-pueblos/');
    expect(pagos.map((m) => m.label)).toEqual(['pide permiso', 'tarea detenida', 'lista']);
    expect(pagos[0]).toMatchObject({ urgent: true, tone: 'warn' });
    expect(missionsOfProject(rows, teams, '/otra')).toEqual([]);
    const infra = missionsOfProject(rows, teams, '/home/wiwo/vacio/agent-team-claude');
    expect(infra).toHaveLength(5);
  });
});
