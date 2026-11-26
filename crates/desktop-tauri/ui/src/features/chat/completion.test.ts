import { describe, expect, it } from 'vitest';
import { applySuggestion, compactCommand, LOCAL_COMMANDS, localCommand, MAX_ITEMS, mention, mergeCommands, suggest, wordBeforeCursor } from './completion.ts';

const cmd = (name: string, description = '') => ({ name, description });

/** Espejo de los tests de `src/complete.rs`. */
describe('autocompletado del compositor', () => {
  it('la palabra termina en el cursor y empieza tras el último espacio de la línea', () => {
    expect(wordBeforeCursor('hola @src/ma', 12)).toEqual({ start: 5, end: 12, word: '@src/ma', row: 0 });
    expect(wordBeforeCursor('uno\ndos @a', 10)).toEqual({ start: 8, end: 10, word: '@a', row: 1 });
    expect(wordBeforeCursor('hola ', 5).word).toBe('');
    expect(wordBeforeCursor('abc', 99).end).toBe(3);
    expect(wordBeforeCursor('abc', -3).word).toBe('');
  });

  it('sugiere comandos solo al principio del mensaje', () => {
    const commands = [cmd('compact', 'Compacta'), cmd('commit', 'Commitea'), cmd('clear')];
    const p = suggest('/com', 4, commands, [])!;
    expect(p.kind).toBe('command');
    expect(p.items.map((i) => i.label)).toEqual(['/compact', '/commit']);
    expect(p.items[0]).toMatchObject({ insert: '/compact ', detail: 'Compacta' });
    expect(suggest('hola /com', 9, commands, [])).toBeNull();
    expect(suggest('x\n/com', 6, commands, [])).toBeNull();
    expect(suggest('/zzz', 4, commands, [])).toBeNull();
    expect(suggest('hola', 4, commands, [])).toBeNull();
  });

  it('añade los comandos locales sin pisar los del agente', () => {
    const merged = mergeCommands([cmd('export', 'del agente')]);
    expect(merged.filter((c) => c.name === 'export')).toEqual([cmd('export', 'del agente')]);
    expect(merged.map((c) => c.name)).toEqual(expect.arrayContaining(LOCAL_COMMANDS.map((c) => c.name)));
    expect(suggest('/wor', 4, [], [])?.items[0].label).toBe('/worktrees');
  });

  it('sugiere archivos con @ en cualquier parte y entrecomilla los espacios', () => {
    const files = ['src/', 'src/main.rs', 'docs/mi plan.md'];
    const p = suggest('mira @main', 10, [], files)!;
    expect(p.kind).toBe('file');
    expect(p.items[0].insert).toBe('@src/main.rs ');
    expect(suggest('@plan', 5, [], files)!.items[0].insert).toBe('@"docs/mi plan.md" ');
    expect(suggest('@', 1, [], files)!.items).toHaveLength(3);
    expect(suggest('@zzz', 4, [], files)).toBeNull();
    expect(mention('a b')).toBe('@"a b" ');
    expect(mention('ab')).toBe('@ab ');
  });

  it('limita la lista a MAX_ITEMS', () => {
    const many = Array.from({ length: 30 }, (_, i) => `f${i}.ts`);
    expect(suggest('@f', 2, [], many)!.items).toHaveLength(MAX_ITEMS);
  });

  it('aplicar una sugerencia reemplaza la palabra y deja el cursor al final', () => {
    const text = 'mira @ma y más';
    const s = suggest(text, 8, [], ['src/main.rs'])!;
    expect(applySuggestion(text, s, s.items[0])).toEqual({ text: 'mira @src/main.rs  y más', cursor: 18 });
  });

  it('reconoce los comandos locales y su argumento', () => {
    expect(localCommand('/export notas.md')).toEqual({ name: 'export', arg: 'notas.md' });
    expect(localCommand('  /export ')).toEqual({ name: 'export', arg: '' });
    expect(localCommand('/worktrees')).toEqual({ name: 'worktrees', arg: '' });
    expect(localCommand('/compact')).toBeNull();
    expect(localCommand('hola /export')).toBeNull();
    expect(localCommand('')).toBeNull();
  });

  it('compactCommand extrae las instrucciones de /compact y no confunde otros comandos', () => {
    expect(compactCommand('/compact')).toEqual({ instructions: '' });
    expect(compactCommand('  /compact  ')).toEqual({ instructions: '' });
    expect(compactCommand('/compact conserva los tests')).toEqual({ instructions: 'conserva los tests' });
    expect(compactCommand('/compact línea uno\nlínea dos')).toEqual({ instructions: 'línea uno\nlínea dos' });
    expect(compactCommand('/compactar')).toBeNull();
    expect(compactCommand('hola /compact')).toBeNull();
    expect(compactCommand('')).toBeNull();
  });
});
