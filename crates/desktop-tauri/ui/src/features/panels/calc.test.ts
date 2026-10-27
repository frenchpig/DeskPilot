import { describe, expect, it } from 'vitest';
import {
  CONTEXT_HOT_PCT, CONTEXT_WARN_PCT, FIVE_HOURS_SECS, WEEK_SECS, ago, baseName, contextTone, elapsed, elapsedPct, foldLines, ganttRows, longElapsed,
  pace, phaseMs, shortPath, shortTokens, sparkLevels, timeline, topFiles, until, usd, windowRow,
} from './calc.ts';
import type { LogEntry, Phase, SwarmAgent } from './model.ts';

describe('formatos', () => {
  it('shortTokens como insights::short_tokens', () => {
    expect([950, 1234, 12_300, 138_240, 999_999, 1_250_000].map(shortTokens)).toEqual(['950', '1,2k', '12,3k', '138k', '1000k', '1,3M']);
    expect(shortTokens(-5)).toBe('0');
  });

  it('elapsed, longElapsed, ago y until', () => {
    expect([0, 45, 192, -3].map(elapsed)).toEqual(['0s', '45s', '3m12s', '0s']);
    expect([30_000, 12 * 60_000, 125 * 60_000].map(longElapsed)).toEqual(['30s', '12m', '2h05m']);
    expect([10, 720, 10_800, 400_000].map(ago)).toEqual(['ahora', '12m', '3h', '4d']);
    expect([10, 720, 11_400, 190_000].map(until)).toEqual(['ya', '12 min', '3 h 10 min', '2 d 4 h']);
  });

  it('shortPath cambia el home por ~ y deja los últimos segmentos', () => {
    expect(shortPath('/home/wiwo/vacio/agent-team-claude')).toBe('~/vacio/agent-team-claude');
    expect(shortPath('/home/wiwo/a/b/c/d')).toBe('…/b/c/d');
    expect(shortPath('/srv/app')).toBe('/srv/app');
    expect(baseName('src/a/b.rs')).toBe('b.rs');
    expect(baseName('C:\\x\\y.txt')).toBe('y.txt');
    expect(baseName('')).toBe('');
  });

  it('topFiles ordena por veces y nombre', () => {
    expect(topFiles({ b: 2, a: 2, c: 5, d: 1 }, 3)).toEqual([['c', 5], ['a', 2], ['b', 2]]);
  });

  it('foldLines recorta por filas estimadas', () => {
    expect(foldLines('a\nb\nc', 10, 40)).toEqual({ visible: ['a', 'b', 'c'], hidden: 0 });
    expect(foldLines('a\nb\nc\nd', 2, 40)).toEqual({ visible: ['a', 'b'], hidden: 2 });
    expect(foldLines('x'.repeat(100), 1, 10).hidden).toBe(0);
    expect(foldLines(`${'y'.repeat(100)}\nz`, 3, 10)).toEqual({ visible: [`${'y'.repeat(100)}`], hidden: 1 });
  });
});

describe('ritmo de las ventanas', () => {
  it('elapsedPct y pace como gauge.rs', () => {
    expect(elapsedPct(WEEK_SECS, 0, 100)).toBeNull();
    expect(elapsedPct(WEEK_SECS, 100, 200)).toBeNull();
    expect(elapsedPct(0, 500, 100)).toBeNull();
    expect(elapsedPct(WEEK_SECS, 1000 + WEEK_SECS / 2, 1000)).toBeCloseTo(50);
    expect(elapsedPct(FIVE_HOURS_SECS, 1000 + FIVE_HOURS_SECS * 2, 1000)).toBe(0);
    expect(pace(62, 50)).toMatchObject({ tone: 'over', text: '+12 % sobre ritmo' });
    expect(pace(30, 50)).toMatchObject({ tone: 'under', text: '−20 % bajo ritmo' });
    expect(pace(52, 50)).toMatchObject({ tone: 'even', text: 'a ritmo' });
  });

  it('windowRow lleva marca de ritmo y texto de reinicio; pasado el reinicio no hay dato', () => {
    const now = 1_000_000;
    const row = windowRow('week', { utilization: 0.81, resets_at: now + WEEK_SECS / 2 }, now);
    expect(row?.label).toBe('Semana');
    expect(row?.marks).toEqual([{ at: expect.closeTo(0.5), kind: 'pace', label: expect.stringContaining('50 %') }]);
    expect(row?.detail).toBe('Se renueva en 3 d 12 h · +31 % sobre ritmo');
    expect(windowRow('five', { utilization: 0.1, resets_at: now - 1 }, now)).toBeNull();
    const open = windowRow('five', { utilization: 0.1, resets_at: 0 }, now);
    expect(open).toMatchObject({ marks: [], detail: '' });
    expect(windowRow('five', { utilization: 0.1, resets_at: now + 30 }, now)?.detail).toMatch(/^Se renueva en menos de 1 min/);
  });

  it('usd usa coma decimal', () => {
    expect([usd(0.4172, 4), usd(0.03), usd(2)]).toEqual(['$0,4172', '$0,030', '$2,000']);
  });

  it('contextTone usa los umbrales 70 y 85', () => {
    expect([CONTEXT_WARN_PCT - 1, CONTEXT_WARN_PCT, CONTEXT_HOT_PCT - 1, CONTEXT_HOT_PCT].map(contextTone)).toEqual(['ok', 'warn', 'warn', 'danger']);
  });
});

describe('sparklines y franja', () => {
  it('sparkLevels escala al máximo', () => {
    expect(sparkLevels([0, 0])).toEqual([0, 0]);
    expect(sparkLevels([])).toEqual([]);
    expect(sparkLevels([1, 2, 4])).toEqual([2, 4, 7]);
  });

  const entry = (kind: LogEntry['kind'], ageMs: number | null, atMs: number | null = null): LogEntry => ({ kind, label: '', sub: false, ageMs, atMs });

  it('con marcas absolutas la franja envejece con el reloj que se le pasa', () => {
    const log = [entry('Edit', 0, 100_000), entry('Edit', 0, 100_000)];
    expect(timeline(log, 6, 60_000, 105_000).cells.map((c) => c.count)).toEqual([0, 0, 0, 0, 0, 2]);
    expect(timeline(log, 6, 60_000, 135_000).cells.map((c) => c.count)).toEqual([0, 0, 2, 0, 0, 0]);
    expect(timeline(log, 6, 60_000, 400_000).cells.every((c) => c.count === 0)).toBe(true);
    expect(timeline(log, 6, 60_000, 50_000).cells[5].count).toBe(2);
  });

  it('timeline con edades reparte el último minuto y descarta lo antiguo', () => {
    const t = timeline([entry('Search', 200_000), entry('Edit', 50_000), entry('Shell', 5000), entry('Shell', 4000)], 6);
    expect(t.timed).toBe(true);
    expect(t.cells.map((c) => c.kind)).toEqual(['Edit', null, null, null, null, 'Shell']);
    expect(t.cells[5]).toMatchObject({ count: 2, level: 7 });
    expect(t.cells[0].level).toBeGreaterThanOrEqual(1);
  });

  it('sin edades cada celda es un evento (los más recientes a la derecha)', () => {
    const t = timeline([entry('Edit', null), entry('Shell', null)], 4);
    expect(t.timed).toBe(false);
    expect(t.cells.map((c) => c.kind)).toEqual([null, null, 'Edit', 'Shell']);
    expect(timeline([], 3)).toEqual({ timed: false, cells: [{ level: 0, kind: null, count: 0 }, { level: 0, kind: null, count: 0 }, { level: 0, kind: null, count: 0 }] });
  });
});

describe('gantt', () => {
  const agent = (over: Partial<SwarmAgent>): SwarmAgent => ({
    id: 'x', label: 'x', kind: 'k', done: null, tools: 0, tokens: 0, summary: '', lastTool: '', lastKind: null, streaming: '', trace: [], elapsedMs: 0, startedAgo: null, endedAgo: null, ...over,
  });

  it('sin edades de inicio compara duraciones desde cero', () => {
    const g = ganttRows([agent({ id: 'a', done: 'completed', elapsedMs: 10_000 }), agent({ id: 'b', elapsedMs: 5000 })]);
    expect(g.placed).toBe(false);
    expect(g.totalMs).toBe(10_000);
    expect(g.rows.map((r) => [r.start, r.end, r.running])).toEqual([[0, 1, false], [0, 0.5, true]]);
  });

  it('con edades de inicio sitúa cada barra y el que trabaja crece con el tiempo', () => {
    const agents = [
      agent({ id: 'a', done: 'completed', elapsedMs: 4000, startedAgo: 10_000, endedAgo: 6000 }),
      agent({ id: 'b', elapsedMs: 5000, startedAgo: 5000 }),
    ];
    const g = ganttRows(agents);
    expect(g.placed).toBe(true);
    expect(g.rows[0]).toMatchObject({ start: 0, end: 0.4 });
    expect(g.rows[1].start).toBeCloseTo(0.5);
    const later = ganttRows(agents, 5000);
    expect(later.totalMs).toBe(15_000);
    expect(later.rows[1].durationMs).toBe(10_000);
    expect(ganttRows([]).rows).toEqual([]);
    expect(ganttRows([]).totalMs).toBe(1000);
  });

  it('phaseMs: duración fija o creciente según siga en curso', () => {
    const p = (over: Partial<Phase>): Phase => ({ title: '', status: 'active', startedAgo: null, endedAgo: null, tools: 0, kinds: {}, files: {}, added: 0, removed: 0, agents: [], ...over });
    expect(phaseMs(p({}))).toBeNull();
    expect(phaseMs(p({ startedAgo: 10_000, endedAgo: 4000 }), 99_999)).toBe(6000);
    expect(phaseMs(p({ startedAgo: 10_000 }), 3000)).toBe(13_000);
  });
});
