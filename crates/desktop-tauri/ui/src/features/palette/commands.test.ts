import { describe, expect, it } from 'vitest';
import { app, parseDemo } from '../../lib/app.svelte.ts';
import { buildCommands, filterCommands } from './commands.ts';

describe('paleta', () => {
  const commands = buildCommands();

  it('reúne vistas, pieles, movimiento y sesión', () => {
    expect(new Set(commands.map((c) => c.group))).toEqual(new Set(['Vista', 'Piel', 'Movimiento', 'Sesión']));
    expect(commands.filter((c) => c.group === 'Piel')).toHaveLength(4);
    expect(new Set(commands.map((c) => c.id)).size).toBe(commands.length);
  });

  it('filtra sin distinguir tildes ni mayúsculas', () => {
    expect(filterCommands(commands, 'SESION').length).toBeGreaterThan(0);
    expect(filterCommands(commands, 'piel aero').map((c) => c.id)).toEqual(['skin.aero']);
    expect(filterCommands(commands, '')).toHaveLength(commands.length);
    expect(filterCommands(commands, 'zzzz')).toEqual([]);
  });
});

describe('estado de la maqueta', () => {
  it('parseDemo valida parámetros', () => {
    expect(parseDemo('')).toMatchObject({ stream: 'live', history: 120, view: 'chat', questionFirst: false });
    expect(parseDemo('?stream=frozen&history=10000&view=usage&q=1')).toMatchObject({ stream: 'frozen', history: 10000, view: 'usage', questionFirst: true });
    expect(parseDemo('?history=-4&view=otra&stream=x')).toMatchObject({ history: 120, view: 'chat', stream: 'live' });
  });

  it('enviar añade el mensaje, ignora vacíos y resolver quita la interacción', () => {
    app.init('?stream=off&history=3');
    const before = app.entries.length;
    app.send('   ');
    expect(app.entries).toHaveLength(before);
    app.send('hola');
    expect(app.entries).toHaveLength(before + 1);
    app.interrupt();
    const first = app.interactions[0].id;
    app.resolve(first);
    expect(app.interactions.some((i) => i.id === first)).toBe(false);
  });

  it('el modo frozen deja el streaming a medias con el bloque de código cerrado', () => {
    app.init('?stream=frozen&history=1');
    expect(app.streaming).toContain('```rust');
    expect(app.streaming).not.toContain('Los tres comparten');
    app.interrupt();
  });
});
