import { describe, expect, it } from 'vitest';
import { parsePanelData } from './model.ts';
import { poseOfKind, swarmMood } from './swarm-pose.ts';

describe('pose y ánimo del subagente', () => {
  it('la pose sigue a last_kind; sin herramienta piensa', () => {
    expect((['Search', 'Edit', 'Shell', 'Spawn', 'Web', 'Other'] as const).map((k) => poseOfKind(k))).toEqual(['search', 'edit', 'shell', 'spawn', 'web', 'edit']);
    expect(poseOfKind(null)).toBe('think');
  });

  it('el ánimo distingue en curso, listo, fallo y detenido', () => {
    const agents = parsePanelData({
      agents: [
        { id: 'a', label: 'vivo', done: null, last_kind: 'Shell' },
        { id: 'b', label: 'ok', done: 'completed', last_kind: 'Search' },
        { id: 'c', label: 'mal', done: 'failed' },
        { id: 'd', label: 'stop', done: 'killed' },
      ],
    }).agents;
    expect(agents.map((a) => [a.lastKind, swarmMood(a)])).toEqual([
      ['Shell', 'running'],
      ['Search', 'ok'],
      [null, 'error'],
      [null, 'killed'],
    ]);
  });
});
