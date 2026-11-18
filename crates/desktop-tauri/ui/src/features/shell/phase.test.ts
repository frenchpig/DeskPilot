import { afterEach, describe, expect, it } from 'vitest';
import type { ConnectionStatus } from '../../lib/ipc/types.ts';
import { connection } from '../../lib/stores/index.ts';
import { pendingCount, phaseOf, shownPhase } from './phase.ts';

describe('fase de la sesión', () => {
  it('con algo pendiente una sesión ocupada o inactiva espera', () => {
    expect(phaseOf('busy', 1)).toBe('waiting');
    expect(phaseOf('idle', 2)).toBe('waiting');
    expect(phaseOf('starting', 1)).toBe('waiting');
  });

  it('una sesión ocupada solo por subagentes sigue ocupada, y esperar a la persona gana a ocupada', () => {
    expect(phaseOf('busy', 0)).toBe('busy');
    expect(phaseOf('busy', 1)).toBe('waiting');
  });

  it('sin nada pendiente conserva el estado del servicio', () => {
    for (const s of ['starting', 'idle', 'busy', 'waiting', 'interrupted', 'ended'] as const) expect(phaseOf(s, 0)).toBe(s);
  });

  it('una sesión terminada o interrumpida no vuelve a esperar por una interacción vieja', () => {
    expect(phaseOf('ended', 1)).toBe('ended');
    expect(phaseOf('interrupted', 3)).toBe('interrupted');
  });

  it('una sesión que espera sin datos cargados cuenta como una pendiente', () => {
    expect(pendingCount(0, 'waiting')).toBe(1);
    expect(pendingCount(0, 'busy')).toBe(0);
    expect(pendingCount(0, undefined)).toBe(0);
    expect(pendingCount(3, 'busy')).toBe(3);
  });
});

describe('fase mostrada con el enlace', () => {
  const link = (state: ConnectionStatus['state']): ConnectionStatus => ({ state, transport: 'mock', features: [], latency_ms: null, attempt: 0, message: null });
  afterEach(() => connection.set(link('connected')));

  it('con el enlace caído lo vivo se atenúa como unknown y lo terminado se conserva', () => {
    connection.set(link('reconnecting'));
    expect(shownPhase('s1', 'busy')).toBe('unknown');
    expect(shownPhase('s1', 'ended')).toBe('ended');
    connection.set(link('offline'));
    expect(shownPhase('s1', 'busy')).toBe('unknown');
    expect(shownPhase('s1', 'interrupted')).toBe('interrupted');
  });

  it('conectado no cambia la fase y al volver el enlace la confirma', () => {
    connection.set(link('connected'));
    expect(shownPhase('s1', 'busy')).toBe('busy');
    connection.set(link('reconnecting'));
    connection.set(link('connected'));
    expect(shownPhase('s1', 'busy')).toBe('busy');
  });
});
