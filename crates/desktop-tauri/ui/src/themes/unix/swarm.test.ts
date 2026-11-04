import { describe, expect, it } from 'vitest';
import { entriesOf, signatureOfEntries, type SwarmEntry } from '../../lib/theme/swarm-state.svelte.ts';
import { swarmAgents, swarmWorking } from '../../mocks/fixtures.ts';
import { parsePanelData } from '../../features/panels/model.ts';
import { AGENT_COLS, EMPTY_ASSIGNMENT, MAX_AGENTS, MORE_SLOT, assignSlots, assignmentSignature, dotsOf, isLive, plazaRows, shownCount, slotOffset, stateOf, type SwarmDot } from './swarm.ts';

const entry = (i: number, done: string | null = null, tool = ''): SwarmEntry => ({ key: `k${i}`, label: `agente ${i}`, kind: 'Test', done, tool });
const entries = (n: number): SwarmEntry[] => Array.from({ length: n }, (_, i) => entry(i));

describe('estado de un subagente', () => {
  it('traduce cómo terminó', () => {
    expect(stateOf(null, 'running')).toBe('working');
    expect(stateOf(null, 'waiting')).toBe('waiting');
    expect(stateOf('completed', 'waiting')).toBe('done');
    expect(stateOf('failed', 'running')).toBe('failed');
    expect(stateOf('killed', 'running')).toBe('stopped');
    expect(stateOf('shutdown', 'idle')).toBe('stopped');
  });

  it('solo los que trabajan, esperan o fallan están «vivos»', () => {
    expect(['working', 'waiting', 'failed', 'done', 'stopped'].map((s) => isLive(s as never))).toEqual([true, true, true, false, false]);
  });
});

describe('dotsOf', () => {
  it('usa la lista de los paneles', () => {
    const dots = dotsOf([entry(1), entry(2, 'completed')], 'running', 9);
    expect(dots.map((d) => [d.key, d.state])).toEqual([['k1', 'working'], ['k2', 'done']]);
  });

  it('propaga la herramienta activa a los bloques', () => {
    const dots = dotsOf([entry(1, null, 'Edit src/a.ts'), entry(2, null, 'Bash cargo test')], 'running', 0);
    expect(dots.map((d) => d.tool)).toEqual(['Edit src/a.ts', 'Bash cargo test']);
  });

  it('sin lista pero con subagentes activos inventa uno anónimo por cada uno', () => {
    const dots = dotsOf([], 'waiting', 3);
    expect(dots).toHaveLength(3);
    expect(new Set(dots.map((d) => d.key)).size).toBe(3);
    expect(dots.every((d) => d.state === 'waiting')).toBe(true);
  });

  it('sin lista ni activos (o un número inválido) no hay nada', () => {
    expect(dotsOf([], 'idle', 0)).toEqual([]);
    expect(dotsOf([], 'idle', -4)).toEqual([]);
  });
});

describe('assignSlots', () => {
  it('sin subagentes devuelve el reparto vacío', () => {
    const a = assignSlots(new Map(), []);
    expect(shownCount(a)).toBe(0);
    expect(a.overflow).toBe(0);
    expect(a.newest).toBe(-1);
    expect(plazaRows(a)).toBe(0);
    expect(assignmentSignature(a)).toBe(assignmentSignature(EMPTY_ASSIGNMENT));
  });

  it('rellena las casillas en orden y marca el último activo como el más reciente', () => {
    const a = assignSlots(new Map(), dotsOf([entry(0), entry(1), entry(2, 'completed')], 'running', 0));
    expect(a.slots.slice(0, 4).map((d) => d?.key ?? null)).toEqual(['k0', 'k1', 'k2', null]);
    expect(a.newest).toBe(1);
    expect(plazaRows(a)).toBe(1);
  });

  it('conserva la casilla de cada uno cuando otro termina o llega', () => {
    const first = assignSlots(new Map(), dotsOf(entries(3), 'running', 0));
    const next = assignSlots(first.map, dotsOf([entry(0), entry(1, 'completed'), entry(2), entry(3)], 'running', 0));
    expect([0, 1, 2, 3].map((k) => next.map.get(`k${k}`))).toEqual([0, 1, 2, 3]);
    const fewer = assignSlots(next.map, dotsOf([entry(0), entry(3)], 'running', 0));
    expect(fewer.map.get('k3')).toBe(3);
    const refill = assignSlots(fewer.map, dotsOf([entry(0), entry(3), entry(9)], 'running', 0));
    expect(refill.map.get('k9')).toBe(1);
  });

  it('pasadas MAX_AGENTS el resto va al agregado y los activos desplazan a los terminados', () => {
    const many = [...Array.from({ length: MAX_AGENTS }, (_, i) => entry(i, 'completed')), entry(100), entry(101)];
    const a = assignSlots(new Map(), dotsOf(many, 'running', 0));
    expect(shownCount(a)).toBe(MAX_AGENTS);
    expect(a.overflow).toBe(2);
    expect(a.map.has('k100')).toBe(true);
    expect(a.map.has('k101')).toBe(true);
    expect(a.map.has('k0')).toBe(true);
    expect(a.map.has('k23')).toBe(false);
    expect(plazaRows(a)).toBe(MAX_AGENTS / AGENT_COLS + 1);
  });

  it('con 60 cuenta 24 y 36 agregados', () => {
    const a = assignSlots(new Map(), dotsOf(entries(60), 'running', 0));
    expect([shownCount(a), a.overflow]).toEqual([MAX_AGENTS, 36]);
  });

  it('ignora casillas previas fuera de rango o ya ocupadas', () => {
    const dots: SwarmDot[] = dotsOf(entries(2), 'running', 0);
    const a = assignSlots(new Map([['k0', 99], ['k1', 0]]), dots);
    expect(a.map.get('k1')).toBe(0);
    expect(a.map.get('k0')).toBe(1);
  });
});

describe('geometría de las casillas', () => {
  it('la primera fila queda centrada delante de la torre y el agregado en una fila propia', () => {
    const left = slotOffset(0);
    const right = slotOffset(AGENT_COLS - 1);
    expect(left.dx).toBeCloseTo(-right.dx);
    expect(left.dz).toBe(right.dz);
    expect(slotOffset(AGENT_COLS).dz).toBeGreaterThan(left.dz);
    expect(slotOffset(MORE_SLOT).dx).toBe(0);
    expect(slotOffset(MORE_SLOT).dz).toBeGreaterThan(slotOffset(MAX_AGENTS - 1).dz);
  });
});

describe('lista de los paneles', () => {
  it('la ronda simulada llega entera hasta las entradas de la piel', () => {
    const data = parsePanelData({ agents: swarmAgents(12) });
    const list = entriesOf(data.agents);
    expect(list).toHaveLength(12);
    expect(list.filter((e) => e.done === null)).toHaveLength(swarmWorking(12));
    expect(list.filter((e) => e.done === 'failed')).toHaveLength(2);
    expect(new Set(list.map((e) => e.key)).size).toBe(12);
  });

  it('la huella cambia con el estado o la herramienta de un subagente', () => {
    const a = entries(3);
    expect(signatureOfEntries(a)).toBe(signatureOfEntries(entries(3)));
    expect(signatureOfEntries(a)).not.toBe(signatureOfEntries([a[0], a[1], entry(2, 'failed')]));
    expect(signatureOfEntries(a)).not.toBe(signatureOfEntries([a[0], a[1], entry(2, null, 'Bash ls')]));
    expect(signatureOfEntries([])).toBe('');
  });
});
