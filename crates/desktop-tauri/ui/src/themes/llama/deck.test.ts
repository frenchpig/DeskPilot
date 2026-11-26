import { describe, expect, it } from 'vitest';
import { advance, clockText, elapsedMs, projectName } from './deck.ts';

describe('llama deck', () => {
  it('el cronómetro corre solo mientras la sesión trabaja y conserva lo acumulado', () => {
    const started = advance(undefined, true, 1000);
    expect(started).toEqual({ acc: 0, since: 1000 });
    expect(elapsedMs(started, 4000)).toBe(3000);
    const paused = advance(started, false, 4000);
    expect(paused).toEqual({ acc: 3000, since: null });
    expect(elapsedMs(paused, 9000)).toBe(3000);
    expect(advance(paused, true, 9000)).toEqual({ acc: 3000, since: 9000 });
  });

  it('seguir trabajando no reinicia el origen y una pista nueva en pausa empieza en cero', () => {
    expect(advance({ acc: 5, since: 10 }, true, 99)).toEqual({ acc: 5, since: 10 });
    expect(advance(undefined, false, 99)).toEqual({ acc: 0, since: null });
  });

  it('el texto del reloj es MM:SS y pasa a H:MM después de 99 minutos', () => {
    expect(clockText(0)).toBe('00:00');
    expect(clockText(194_000)).toBe('03:14');
    expect(clockText(-5)).toBe('00:00');
    expect(clockText(99 * 60_000 + 59_000)).toBe('99:59');
    expect(clockText(125 * 60_000)).toBe('2:05');
  });

  it('el proyecto es el último tramo de la ruta', () => {
    expect(projectName('/home/wiwo/vacio/agent-team-claude')).toBe('agent-team-claude');
    expect(projectName('/home/wiwo/x/')).toBe('x');
    expect(projectName('')).toBe('');
  });
});
