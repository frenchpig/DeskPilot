import { describe, expect, it } from 'vitest';
import { PANELS_EMPTY, PANELS_EXTENDED, PANELS_FULL } from './fixtures.ts';
import { parsePanelData, stepStatus } from './model.ts';

describe('parsePanelData con la forma real de panel_data', () => {
  const d = parsePanelData(PANELS_FULL);

  it('lee el texto, el contexto y los límites de la cuenta', () => {
    expect(d.origin).toMatch(/^Implementa el transporte/);
    expect(d.asked).toMatch(/^Añade backoff/);
    expect(d.contextTokens).toBe(138_240);
    expect(d.contextWindow).toBe(200_000);
    expect(d.costUsd).toBeCloseTo(0.4172);
    expect(d.rateLimit?.five_hour?.utilization).toBeCloseTo(0.472);
    expect(d.rateLimit?.seven_day?.resets_at).toBe(1_792_259_200);
  });

  it('convierte PlanStatus (Debug) y las fases con sus edades', () => {
    expect(d.plan.map((p) => p.status)).toEqual(['done', 'done', 'active', 'pending']);
    expect(d.phases).toHaveLength(4);
    expect(d.phases[2]).toMatchObject({ status: 'active', startedAgo: 700_000, endedAgo: null, tools: 9, kinds: { Edit: 3, Shell: 4, Spawn: 2 }, added: 36 });
    expect(d.phases[1].agents[0]).toEqual({ label: 'revisar sockets', model: 'haiku', done: true, said: expect.stringContaining('0600') });
  });

  it('el diff conserva los saltos entre tramos (null) y las líneas ocultas', () => {
    expect(d.diff?.file).toBe('src-tauri/src/transport/supervisor.rs');
    expect(d.diff?.lines.filter((l) => l === null)).toHaveLength(1);
    expect(d.diff?.lines[1]).toEqual({ op: 'Del', text: '        self.inner.request(m, p).await' });
    expect(d.diff).toMatchObject({ added: 18, removed: 3, hidden: 4 });
    expect(d.typing?.text.split('\n')).toHaveLength(10);
  });

  it('agentes actuales y rondas pasadas (Agent crudo) comparten modelo', () => {
    expect(d.agents.map((a) => [a.label, a.done, a.elapsedMs])).toEqual([['probar cortes', null, 94_000], ['revisar errores', null, 41_000], ['buscar usos', 'completed', 38_000]]);
    expect(d.agents[0].startedAgo).toBeNull();
    expect(d.pastRounds).toHaveLength(2);
    expect(d.pastRounds[1].map((a) => a.done)).toEqual(['completed', 'failed', 'killed']);
    expect(d.pastRounds[0][0]).toMatchObject({ id: 'a1', lastTool: 'Grep', startedAgo: 1_300_000, endedAgo: 1_240_000, elapsedMs: 60_000 });
  });

  it('estadísticas, archivos, log y recap; lo que el servicio aún no envía queda vacío', () => {
    expect(d.stats).toEqual({ Edit: 9, Shell: 14, Search: 11, Spawn: 3, Web: 1, Other: 2 });
    expect(Object.keys(d.files)).toHaveLength(4);
    expect(d.log).toHaveLength(9);
    expect(d.log.every((e) => e.ageMs === null)).toBe(true);
    expect(d.recap[2]).toMatchObject({ n: 3, failed: true, tokensIn: 0, costUsd: 0 });
    expect(d.team).toBeNull();
  });

  it('con los campos extendidos los usa', () => {
    const x = parsePanelData(PANELS_EXTENDED);
    expect(x.log[0].ageMs).toBe(4000);
    expect(x.recap[0]).toMatchObject({ tokensIn: 12_000, tokensOut: 1800 });
    expect(x.agents[0].startedAgo).toBe(94_000);
    expect(x.team?.members).toHaveLength(2);
    expect(x.team?.mission_id).toBe('m-42');
  });
});

describe('parsePanelData tolerante', () => {
  it('lo que no es un objeto queda vacío y no lanza', () => {
    for (const raw of [undefined, null, [], 'x', 3]) {
      const d = parsePanelData(raw);
      expect(d.plan).toEqual([]);
      expect(d.diff).toBeNull();
      expect(d.rateLimit).toBeNull();
      expect(d.contextWindow).toBe(0);
    }
  });

  it('una sesión recién abierta', () => {
    const d = parsePanelData(PANELS_EMPTY);
    expect(d.diff).toBeNull();
    expect(d.typing).toBeNull();
    expect(d.agents).toEqual([]);
    expect(d.contextWindow).toBe(200_000);
  });

  it('descarta valores de tipo equivocado', () => {
    const d = parsePanelData({
      stats: { Edit: 'x', Raro: 3, Shell: 2 }, files: { a: -1, b: 2 }, log: [{ kind: 'Inventado', label: 5 }, 'x'], recap: [null, { n: 'x' }],
      diff: { file: 3 }, code: { file: 1 }, rate_limit: { five_hour: { utilization: 'x' } }, team: { team_name: 3 }, agents: [7], past_rounds: [3, [{ label: 'a' }]],
      plan: [{ title: 1 }, 5], phases: [{ kinds: { Edit: 1, Nada: 2 }, agents: [{ done: 'si' }] }],
    });
    expect(d.stats).toEqual({ Shell: 2 });
    expect(d.files).toEqual({ b: 2 });
    expect(d.log).toEqual([{ kind: 'Other', label: '', sub: false, ageMs: null }]);
    expect(d.recap).toHaveLength(1);
    expect(d.diff).toBeNull();
    expect(d.typing).toBeNull();
    expect(d.rateLimit).toBeNull();
    expect(d.team).toBeNull();
    expect(d.agents).toEqual([]);
    expect(d.pastRounds).toEqual([[], [expect.objectContaining({ label: 'a', done: null })]]);
    expect(d.plan).toEqual([{ title: '', status: 'pending' }]);
    expect(d.phases[0].kinds).toEqual({ Edit: 1 });
    expect(d.phases[0].agents[0].done).toBe(false);
  });

  it('acepta la forma de vista de las maquetas (plan.steps, diff.files, usage)', () => {
    const d = parsePanelData({
      plan: { title: 't', steps: [{ text: 'a', status: 'done' }, { text: 'b', status: 'active' }] },
      diff: { files: [{ path: 'x.rs', add: 2, del: 1, lines: [{ kind: 'hunk', text: '@@' }, { kind: 'add', text: '+a' }, { kind: 'del', text: '-b' }, { kind: 'ctx', text: 'c' }] }] },
      usage: { five_hour: { utilization: 0.5, resets_at: 10 }, context: { used: 5, window: 10 } },
    });
    expect(d.plan.map((p) => [p.title, p.status])).toEqual([['a', 'done'], ['b', 'active']]);
    expect(d.diff).toMatchObject({ file: 'x.rs', added: 2, removed: 1 });
    expect(d.diff?.lines.map((l) => l?.op)).toEqual(['Same', 'Add', 'Del', 'Same']);
    expect(d.rateLimit?.five_hour?.utilization).toBe(0.5);
    expect(d.contextWindow).toBe(10);
    expect(parsePanelData({ diff: { files: [] } }).diff).toBeNull();
  });

  it('el agente con done:true se toma como completado y el equipo sin miembros válidos', () => {
    expect(parsePanelData({ agents: [{ done: true }] }).agents[0].done).toBe('completed');
    const t = parsePanelData({ team: { team_name: 'x', members: [null, { label: 'a', busy: true }], log: ['l', 4] } }).team;
    expect(t).toMatchObject({ team_name: 'x', mission_id: null, members: [{ label: 'a', busy: true, phase: null }], log: ['l'] });
  });

  it('stepStatus', () => {
    expect(['Completed', 'InProgress', 'Pending', 'done', 'x'].map(stepStatus)).toEqual(['done', 'active', 'pending', 'done', 'pending']);
  });
});
