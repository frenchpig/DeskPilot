import { describe, expect, it } from 'vitest';
import { itemKind, type PermissionPayload, type QuestionPayload } from '../lib/types.ts';
import { AGENT_USAGE, PROJECTS, STREAM_SCRIPT, makeHistory, makeSnapshot } from './fixtures.ts';
import { startStream } from './stream.ts';

describe('fixtures con la forma de SessionSnapshot', () => {
  const snap = makeSnapshot({ history: 40 });

  it('las secuencias del historial son estrictamente crecientes', () => {
    const seq = snap.history.entries.map((e) => e.sequence);
    expect(seq.every((s, i) => i === 0 || s > seq[i - 1])).toBe(true);
  });

  it('cubre todas las variantes de ChatItem', () => {
    const kinds = new Set(snap.history.entries.map((e) => itemKind(e.item)));
    expect([...kinds].sort()).toEqual(['Assistant', 'Error', 'Note', 'Tool', 'User']);
  });

  it('las herramientas cubren todos los estados y tipos usados por la UI', () => {
    const tools = snap.history.entries.flatMap((e) => ('Tool' in e.item ? [e.item.Tool] : []));
    expect(new Set(tools.map((t) => t.status))).toEqual(new Set(['Running', 'Done', 'Failed']));
    expect(tools.filter((t) => t.status === 'Failed').every((t) => t.detail.length > 0)).toBe(true);
  });

  it('interacciones: permiso y pregunta con la carga esperada', () => {
    const [perm, q] = snap.interactions;
    expect(perm.kind).toBe('permission');
    expect((perm.payload as PermissionPayload).request_id).toBeTruthy();
    expect(q.kind).toBe('question');
    expect((q.payload as QuestionPayload).questions.every((x) => x.options.length >= 2)).toBe(true);
    expect(makeSnapshot({ questionFirst: true }).interactions[0].kind).toBe('question');
  });

  it('paneles de plan, diff y uso presentes y coherentes', () => {
    const { plan, diff, usage } = snap.panels;
    expect(plan.steps.some((s) => s.status === 'active')).toBe(true);
    expect(diff.files[0].lines.some((l) => l.kind === 'add')).toBe(true);
    expect(usage.five_hour.utilization).toBeGreaterThan(0);
    expect(usage.context.used).toBeLessThan(usage.context.window);
  });

  it('proyectos y sesiones cubren los tres agentes', () => {
    const agents = new Set(PROJECTS.flatMap((p) => p.sessions.map((s) => s.agent)));
    expect(agents).toEqual(new Set(['claude', 'codex', 'cursor']));
    expect(AGENT_USAGE.map((a) => a.id)).toEqual(['claude', 'codex', 'cursor']);
  });

  it('makeHistory genera N entradas desde la secuencia pedida', () => {
    const h = makeHistory(10_000, 5);
    expect(h).toHaveLength(10_000);
    expect(h[0].sequence).toBe(5);
    expect(makeHistory(0)).toEqual([]);
  });

  it('el guion de streaming incluye código cerrado y tabla', () => {
    expect(STREAM_SCRIPT).toMatch(/```rust[\s\S]+```/);
    expect(STREAM_SCRIPT).toContain('| Caso |');
  });
});

describe('startStream', () => {
  it('emite deltas crecientes y termina con el guion completo', async () => {
    const seen: number[] = [];
    const done = await new Promise<string>((resolve) => {
      startStream({ script: 'x'.repeat(100), charsPerTick: 40, onDelta: (t) => seen.push(t.length), onDone: resolve });
    });
    expect(seen).toEqual([40, 80]);
    expect(done).toHaveLength(100);
  });

  it('se puede cancelar', async () => {
    let calls = 0;
    const stop = startStream({ script: 'abc', charsPerTick: 1, onDelta: () => calls++, onDone: () => calls++ });
    stop();
    await new Promise((r) => setTimeout(r, 120));
    expect(calls).toBe(0);
  });
});
