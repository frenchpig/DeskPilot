import { describe, expect, it } from 'vitest';
import { labScenario, labSearch } from './lab-url.ts';

describe('URL del Laboratorio', () => {
  it('conserva parámetros ajenos y fija piel, interfaz, vista, pregunta y enjambre', () => {
    const p = new URLSearchParams(labSearch('?ipc=mock&stream=off&skin=crt&q=1', { skin: 'aero', interfaceMode: 'world', layout: 'freecam', question: false, swarm: 8 }));
    expect(Object.fromEntries(p)).toEqual({ ipc: 'mock', stream: 'off', skin: 'aero', interface: 'world', layout: 'freecam', swarm: '8' });
  });

  it('lee el escenario y descarta enjambres inválidos', () => {
    expect(labScenario('?q=1&swarm=12')).toEqual({ question: true, swarm: 12 });
    expect(labScenario('?swarm=-3')).toEqual({ question: false, swarm: 0 });
    expect(labScenario('')).toEqual({ question: false, swarm: 0 });
  });
});
