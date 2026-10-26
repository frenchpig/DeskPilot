import { describe, expect, it } from 'vitest';
import { missionsFor, treeSources, type TreeMission } from './tree-extras.ts';

const m = (id: string, urgent: boolean): TreeMission => ({ id, title: id, glyph: '•', tone: 'ok', label: 'x', urgent });
const source = (rows: Record<string, TreeMission[]>) => ({ load: async () => undefined, forProject: (p: string) => rows[p] ?? [] });

describe('elementos del árbol aportados por features', () => {
  it('reúne solo las fuentes válidas', () => {
    const ok = source({});
    expect(treeSources({ '/b/tree.svelte.ts': { projectMissions: ok }, '/a/tree.svelte.ts': {}, '/c/tree.svelte.ts': { projectMissions: {} as never } })).toEqual([ok]);
    expect(treeSources({})).toEqual([]);
  });

  it('lo urgente va primero y las fuentes se suman', () => {
    const a = source({ '/p': [m('a1', false), m('a2', true)] });
    const b = source({ '/p': [m('b1', true)] });
    expect(missionsFor([a, b], '/p').map((x) => x.id)).toEqual(['a2', 'b1', 'a1']);
    expect(missionsFor([a, b], '/otro')).toEqual([]);
    expect(missionsFor([], '/p')).toEqual([]);
  });
});
