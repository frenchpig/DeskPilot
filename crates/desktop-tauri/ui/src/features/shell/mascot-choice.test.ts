import { describe, expect, it } from 'vitest';
import { CLIP_FACES, CLIP_LINES, clipLine } from './clip-mascot.ts';
import { MascotChoice } from './mascot-choice.svelte.ts';
import { AERO_MASCOTS, DEFAULT_AERO_MASCOT, MASCOT_KEY, mascotKind, narratesTool, parseAeroMascot } from './mascot-choice.ts';
import type { MascotPose, MascotState } from './mascot.ts';

const STATES: readonly MascotState[] = ['idle', 'running', 'waiting', 'ok', 'error', 'killed'];
const POSES: readonly Exclude<MascotPose, 'ready'>[] = ['search', 'edit', 'shell', 'spawn', 'web', 'think'];

function memory(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
}

describe('elección de la mascota de Aero', () => {
  it('ofrece monitor, pinza y la gota original, que sigue por defecto', () => {
    expect([...AERO_MASCOTS]).toEqual(['monitor', 'clip', 'drop']);
    expect(DEFAULT_AERO_MASCOT).toBe('drop');
    expect(parseAeroMascot('clip')).toBe('clip');
    expect(parseAeroMascot('dragon')).toBe('drop');
    expect(parseAeroMascot(undefined, 'monitor')).toBe('monitor');
  });

  it('solo en Aero manda la elección; las demás pieles traen la suya', () => {
    expect(mascotKind('aero', 'drop', 'monitor')).toBe('monitor');
    expect(mascotKind('aero', 'drop', 'clip')).toBe('clip');
    expect(mascotKind('glass', 'orb', 'clip')).toBe('orb');
    expect(mascotKind('crt', 'terminal', 'monitor')).toBe('terminal');
  });

  it('solo la pinza narra la herramienta en el pie del árbol', () => {
    expect(narratesTool('clip')).toBe(true);
    for (const kind of ['monitor', 'drop', 'orb', 'terminal', 'robot'] as const) expect(narratesTool(kind)).toBe(false);
  });

  it('lee lo guardado y lo guarda al cambiar', () => {
    const storage = memory({ [MASCOT_KEY]: JSON.stringify({ aero: 'clip' }) });
    const choice = new MascotChoice();
    choice.init('', storage);
    expect(choice.aero).toBe('clip');
    choice.set('monitor');
    expect(JSON.parse(storage.data[MASCOT_KEY])).toEqual({ aero: 'monitor' });
  });

  it('?mascot= manda sobre lo guardado y no se persiste', () => {
    const storage = memory({ [MASCOT_KEY]: JSON.stringify({ aero: 'drop' }) });
    const choice = new MascotChoice();
    choice.init('?mascot=monitor', storage);
    expect(choice.aero).toBe('monitor');
    choice.set('clip');
    expect(storage.data[MASCOT_KEY]).toBe(JSON.stringify({ aero: 'drop' }));
  });

  it('un valor corrupto, inválido o un almacenamiento que falla no rompen', () => {
    const choice = new MascotChoice();
    choice.init('', memory({ [MASCOT_KEY]: '{no json' }));
    expect(choice.aero).toBe('drop');
    choice.init('', memory({ [MASCOT_KEY]: JSON.stringify({ aero: 'dragon' }) }));
    expect(choice.aero).toBe('drop');
    choice.init('', { getItem: () => null, setItem: () => { throw new Error('lleno'); } });
    expect(() => choice.set('clip')).not.toThrow();
    expect(choice.aero).toBe('clip');
    choice.init('', undefined);
    expect(() => choice.set('monitor')).not.toThrow();
  });
});

describe('pinza asistente', () => {
  it('tiene frase y expresión para los seis estados', () => {
    expect(Object.keys(CLIP_LINES.state).sort()).toEqual([...STATES].sort());
    expect(Object.keys(CLIP_FACES).sort()).toEqual([...STATES].sort());
  });

  it('con una herramienta en curso habla de la herramienta; sin ella, del estado', () => {
    for (const pose of POSES) expect(clipLine('running', pose)).toBe(CLIP_LINES.pose[pose]);
    expect(clipLine('running', null)).toBe(CLIP_LINES.state.running);
    expect(clipLine('running', 'ready')).toBe(CLIP_LINES.state.running);
    expect(clipLine('waiting', 'edit')).toBe(CLIP_LINES.state.waiting);
    expect(clipLine('ok', null)).toBe(CLIP_LINES.state.ok);
  });

  it('las frases son cortas para no tapar contenido', () => {
    for (const text of [...Object.values(CLIP_LINES.state), ...Object.values(CLIP_LINES.pose)]) {
      expect(text.length).toBeGreaterThan(0);
      expect(text.length).toBeLessThanOrEqual(44);
    }
  });

  it('cada estado se distingue por algo más que el color', () => {
    const faces = Object.values(CLIP_FACES).map((f) => `${f.eyes}/${f.mouth}/${f.brows.join()}`);
    expect(new Set(faces).size).toBe(STATES.length);
  });
});
