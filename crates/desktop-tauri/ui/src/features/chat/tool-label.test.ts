import { describe, expect, it } from 'vitest';
import { isMcp, shortName, splitPath, toolGlyph } from './tool-label.ts';
import { linesText, thinkingSummary } from './thinking.ts';

describe('presentación de herramientas', () => {
  it('icono por nombre antes que por familia', () => {
    expect(toolGlyph('Skill', 'Other')).toBe('skill');
    expect(toolGlyph('AskUserQuestion', 'Other')).toBe('ask');
    expect(toolGlyph('mcp__context7__query', 'Other')).toBe('mcp');
    expect(toolGlyph('MCP', 'Other')).toBe('mcp');
    expect(toolGlyph('Bash', 'Shell')).toBe('shell');
    expect(toolGlyph('Algo', 'Other')).toBe('other');
  });

  it('abrevia los MCP largos', () => {
    expect(isMcp('mcp__a__b')).toBe(true);
    expect(shortName('mcp__a__b')).toBe('MCP');
    expect(shortName('Bash')).toBe('Bash');
  });

  it('parte las rutas en directorio y archivo', () => {
    expect(splitPath('Read', 'src/lib/x.ts:20-40')).toEqual({ dir: 'src/lib/', base: 'x.ts:20-40' });
    expect(splitPath('Edit', 'README.md')).toEqual({ dir: '', base: 'README.md' });
    expect(splitPath('Read', 'leyendo supervisor.rs')).toEqual({ dir: 'leyendo ', base: 'supervisor.rs' });
    expect(splitPath('Delete', 'borrando old.rs')).toEqual({ dir: 'borrando ', base: 'old.rs' });
    expect(splitPath('Bash', 'src/x')).toBeNull();
    expect(splitPath('Read', 'docs/mi plan.md')).toBeNull();
    expect(splitPath('Read', '')).toBeNull();
  });

  it('resume el razonamiento', () => {
    expect(thinkingSummary('Primero esto. Luego aquello.\n\nTercera línea')).toEqual({ lines: 2, first: 'Primero esto.' });
    expect(thinkingSummary('')).toEqual({ lines: 0, first: '' });
    expect(linesText(1)).toBe('1 línea');
    expect(linesText(3)).toBe('3 líneas');
  });
});
