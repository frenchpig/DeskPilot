import { describe, expect, it } from 'vitest';
import { toggledPanel, visiblePanel, type TrayInput } from './tray.ts';

const FREE: TrayInput = { choice: null, terminal: false, locked: false, hasSwarm: true, hasQueue: true };

describe('panel visible de la bandeja', () => {
  it('sin elección no hay panel', () => {
    expect(visiblePanel(FREE)).toBeNull();
  });

  it('muestra lo elegido si su contenido existe', () => {
    expect(visiblePanel({ ...FREE, choice: 'swarm' })).toBe('swarm');
    expect(visiblePanel({ ...FREE, choice: 'queue' })).toBe('queue');
  });

  it('no muestra un panel sin contenido', () => {
    expect(visiblePanel({ ...FREE, choice: 'swarm', hasSwarm: false })).toBeNull();
    expect(visiblePanel({ ...FREE, choice: 'queue', hasQueue: false })).toBeNull();
  });

  it('la terminal manda sobre lo elegido', () => {
    expect(visiblePanel({ ...FREE, choice: 'queue', terminal: true })).toBe('terminal');
  });

  it('con una acción pendiente se pliega todo salvo la terminal que abre «Ejecutar yo»', () => {
    expect(visiblePanel({ ...FREE, choice: 'swarm', locked: true })).toBeNull();
    expect(visiblePanel({ ...FREE, choice: 'queue', locked: true })).toBeNull();
    expect(visiblePanel({ ...FREE, terminal: true, locked: true })).toBe('terminal');
  });
});

describe('chip pulsado', () => {
  it('abre el panel cerrado y cierra el que ya estaba abierto', () => {
    expect(toggledPanel(null, 'queue')).toBe('queue');
    expect(toggledPanel('queue', 'queue')).toBeNull();
  });

  it('pasar a otro chip sustituye el panel: solo uno abierto a la vez', () => {
    expect(toggledPanel('swarm', 'terminal')).toBe('terminal');
    expect(toggledPanel('terminal', 'swarm')).toBe('swarm');
  });
});
