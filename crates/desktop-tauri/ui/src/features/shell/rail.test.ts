import { describe, expect, it } from 'vitest';
import { splitRailViews } from './rail.ts';
import type { ViewDef } from './registry.ts';

const view = (id: string): ViewDef => ({ id, title: id });

describe('splitRailViews', () => {
  it('manda ajustes y apariencia al pie y conserva el orden del resto', () => {
    const { main, foot } = splitRailViews(['chat', 'settings', 'missions', 'appearance', 'docs'].map(view));
    expect(main.map((v) => v.id)).toEqual(['chat', 'missions', 'docs']);
    expect(foot.map((v) => v.id)).toEqual(['settings', 'appearance']);
  });

  it('sin vistas devuelve dos listas vacías', () => {
    expect(splitRailViews([])).toEqual({ main: [], foot: [] });
  });
});
