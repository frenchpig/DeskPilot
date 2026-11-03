import { describe, expect, it } from 'vitest';
import { CLIP_FACES, CLIP_LINES, clipLine } from './clip-mascot.ts';
import { MascotChoice } from './mascot-choice.svelte.ts';
import { isMascotKind, MASCOT_KEY, mascotKind, mascotOf, mascotsOf, narratesTool, parseSkinMascot, SKIN_MASCOTS } from './mascot-choice.ts';
import type { MascotPose, MascotState } from './mascot.ts';

const STATES: readonly MascotState[] = ['idle', 'running', 'waiting', 'ok', 'error', 'killed'];
const POSES: readonly Exclude<MascotPose, 'ready'>[] = ['search', 'edit', 'shell', 'spawn', 'web', 'think'];

function memory(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
}

describe('elección de mascota por piel', () => {
  it('cada piel ofrece al menos tres figuras distintas', () => {
    for (const [skin, catalog] of Object.entries(SKIN_MASCOTS)) {
      expect(catalog.length, skin).toBeGreaterThanOrEqual(3);
      expect(new Set(catalog).size, skin).toBe(catalog.length);
    }
    expect(SKIN_MASCOTS.aero).toEqual(['monitor', 'clip', 'drop']);
  });

  it('el catálogo sale del manifiesto y cada figura trae nombre, texto y cargador', () => {
    for (const skin of Object.keys(SKIN_MASCOTS)) {
      for (const m of mascotsOf(skin)) {
        expect(m.name.length, m.kind).toBeGreaterThan(0);
        expect(m.text.length, m.kind).toBeGreaterThan(0);
        expect(typeof m.load, m.kind).toBe('function');
        expect(isMascotKind(m.kind)).toBe(true);
      }
    }
    expect(isMascotKind('dragon')).toBe(false);
    expect(mascotOf('glass', 'prism').name).toBe('Thinking Orb (marca)');
  });

  it('una piel sin catálogo cae a la mascota de la piel por defecto', () => {
    expect(mascotsOf('inexistente').map((m) => m.kind)).toEqual(SKIN_MASCOTS.crt);
    expect(parseSkinMascot('inexistente', 'dragon', 'robot')).toBe('terminal');
  });

  it('manda la elección de esa piel y ignora la de las demás', () => {
    expect(mascotKind('aero', 'drop', { aero: 'monitor' })).toBe('monitor');
    expect(mascotKind('aero', 'drop', { aero: 'clip' })).toBe('clip');
    expect(mascotKind('glass', 'orb', { aero: 'clip', glass: 'prism' })).toBe('prism');
    expect(mascotKind('crt', 'terminal', { aero: 'monitor', crt: 'owl' })).toBe('owl');
    expect(mascotKind('tui', 'robot', { tui: 'cassette' })).toBe('cassette');
    expect(mascotKind('glass', 'orb', { glass: 'dragon' as never })).toBe('orb');
  });

  it('solo la pinza narra la herramienta en el pie del árbol', () => {
    expect(narratesTool('clip')).toBe(true);
    for (const kind of ['monitor', 'drop', 'orb', 'prism', 'lens', 'terminal', 'robot', 'owl', 'cassette'] as const) {
      expect(narratesTool(kind)).toBe(false);
    }
  });

  it('lee lo guardado por piel y lo guarda al cambiar', () => {
    const storage = memory({ [MASCOT_KEY]: JSON.stringify({ aero: 'clip', crt: 'owl' }) });
    const choice = new MascotChoice();
    choice.init('', storage);
    expect(choice.of('aero', 'drop')).toBe('clip');
    expect(choice.of('crt', 'terminal')).toBe('owl');
    choice.set('tui', 'cassette');
    expect(JSON.parse(storage.data[MASCOT_KEY])).toEqual({ aero: 'clip', crt: 'owl', tui: 'cassette' });
  });

  it('?mascot= con ?skin= manda sobre lo guardado y no se persiste', () => {
    const storage = memory({ [MASCOT_KEY]: JSON.stringify({ aero: 'drop' }) });
    const choice = new MascotChoice();
    choice.init('?skin=aero&mascot=monitor', storage);
    expect(choice.of('aero', 'drop')).toBe('monitor');
    choice.set('aero', 'clip');
    expect(storage.data[MASCOT_KEY]).toBe(JSON.stringify({ aero: 'drop' }));
  });

  it('?mascot= de otra piel no sustituye la figura', () => {
    const choice = new MascotChoice();
    choice.init('?skin=glass&mascot=monitor', memory());
    expect(choice.of('glass', 'orb')).toBe('orb');
  });

  it('un valor corrupto, inválido o un almacenamiento que falla no rompen', () => {
    const choice = new MascotChoice();
    choice.init('', memory({ [MASCOT_KEY]: '{no json' }));
    expect(choice.of('aero', 'drop')).toBe('drop');
    choice.init('', memory({ [MASCOT_KEY]: JSON.stringify({ aero: 'dragon' }) }));
    expect(choice.of('aero', 'drop')).toBe('drop');
    choice.init('', { getItem: () => null, setItem: () => { throw new Error('lleno'); } });
    expect(() => choice.set('aero', 'clip')).not.toThrow();
    expect(choice.of('aero', 'drop')).toBe('clip');
    choice.init('', undefined);
    expect(() => choice.set('aero', 'monitor')).not.toThrow();
  });

  it('parseSkinMascot valida contra el catálogo de la piel', () => {
    expect(parseSkinMascot('aero', 'clip', 'drop')).toBe('clip');
    expect(parseSkinMascot('aero', 'dragon', 'drop')).toBe('drop');
    expect(parseSkinMascot('aero', undefined, 'monitor')).toBe('monitor');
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
