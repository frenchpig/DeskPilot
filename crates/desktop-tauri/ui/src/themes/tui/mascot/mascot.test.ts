// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOTION } from '../motion.config.ts';
import { Grid, MASCOTS, REST, SIZES, buildGrid, compose, hash, type ArtKind, type ArtSize, type ArtState } from './art.ts';
import { PHRASES, createBubble, scrambled } from './bubble.ts';
import { createMascot, liveLoops, paletteOf } from './controller.ts';
import { artKindOf, artStateOf } from '../Mascot.svelte';

const KINDS = Object.keys(MASCOTS) as ArtKind[];
const MOODS: ArtState[] = ['running', 'waiting', 'idle', 'error'];
const SIZE_NAMES: ArtSize[] = ['small', 'big'];

/** Contexto 2D falso: happy-dom no dibuja; cuenta los glifos pintados. */
function fakeContext() {
  const calls = { text: 0 };
  const g = new Proxy({} as Record<string, unknown>, {
    get(target, key: string) {
      if (key === 'fillText') return () => void calls.text++;
      if (key === 'measureText') return () => ({ width: 6 });
      return key in target ? target[key] : () => undefined;
    },
    set(target, key: string, value) {
      target[key] = value;
      return true;
    },
  });
  return { g: g as unknown as CanvasRenderingContext2D, calls };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('arte de las mascotas TUI', () => {
  for (const kind of KINDS) {
    for (const mood of MOODS) {
      for (const size of SIZE_NAMES) {
        it(`${kind} · ${mood} · ${size}: rejilla completa, con figura y con las poses de ojos`, () => {
          for (const extra of [{}, { blink: 1 }, { poke: 0.8, hop: -1, hover: 1 }, { peek: 1, gx: -1, gy: 1 }]) {
            const g = buildGrid(kind, size, { ...REST, mood, t: 1.37, f: 16, breath: 0.6, ...extra });
            const S = SIZES[size];
            expect(g.c).toHaveLength(S.cols * S.rows);
            expect(g.c.filter((c) => c !== ' ').length).toBeGreaterThan(size === 'big' ? 60 : 12);
            expect(g.m.every((m) => m === mood)).toBe(true);
          }
        });
      }
    }
  }

  it('la rejilla descarta lo que cae fuera y `put` no pisa con espacios', () => {
    const g = new Grid(4, 2, 'idle');
    g.set(-1, 0, 'x');
    g.set(4, 0, 'x');
    g.set(0, 2, 'x');
    g.put(0, 0, 'a b');
    g.put(0, 0, ' z');
    g.solid(0, 1, 'q q', 'a');
    expect(g.c.join('')).toBe('azb q q ');
    expect(g.r[4]).toBe('a');
  });

  it('el ruido es determinista y la mezcla llega a sus dos extremos', () => {
    expect(hash(3, 4)).toBe(hash(3, 4));
    expect(hash(3, 4)).toBeGreaterThanOrEqual(0);
    expect(hash(3, 4)).toBeLessThan(1);
    const a = buildGrid('terminal', 'small', { ...REST, mood: 'idle' });
    const b = buildGrid('owl', 'small', { ...REST, mood: 'running' });
    expect(compose(a, b, 1.3).c).toEqual(b.c);
    expect(compose(a, b, -0.3).c).toEqual(a.c);
    const half = compose(a, b, 0.5);
    expect(half.mood).toBe('running');
    expect(half.c.some((c) => '░▒▓▚▞'.includes(c))).toBe(true);
  });

  it('en reposo la pose es la misma siempre (la que se pinta con movimiento «ninguno»)', () => {
    const one = buildGrid('cassette', 'big', { ...REST, mood: 'waiting' });
    const two = buildGrid('cassette', 'big', { ...REST, mood: 'waiting' });
    expect(one.c).toEqual(two.c);
  });

  it('el ánimo de la interfaz y el `kind` del manifiesto se traducen al arte', () => {
    expect(artStateOf('ok')).toBe('idle');
    expect(artStateOf('killed')).toBe('error');
    expect(artStateOf('running')).toBe('running');
    expect(artKindOf('robot')).toBe('terminal');
    expect(artKindOf('owl')).toBe('owl');
    expect(artKindOf('cassette')).toBe('cassette');
    expect(artKindOf(undefined)).toBe('terminal');
  });
});

describe('paleta y globo', () => {
  it('cada estado toma su color base del tema y cae a blanco si falta', () => {
    const css = (name: string): string => ({ '--accent': '#00ff9c', '--danger': '#ff5577' })[name] ?? '';
    expect(paletteOf('running', css).base).toBe('#00ff9c');
    expect(paletteOf('error', css).b).toEqual(['#ff5577', 1]);
    expect(paletteOf('idle', css).base).toBe('#fff');
    expect(paletteOf('running', css).d[1]).toBeLessThan(paletteOf('running', css).b[1]);
  });

  it('el descifrado conserva la longitud y los espacios, y llega a la frase', () => {
    const text = PHRASES.running;
    expect(scrambled(text, 0)).toHaveLength(text.length);
    expect(scrambled('a b', 0)[1]).toBe(' ');
    expect(scrambled(text, 1)).toBe(text);
    expect(scrambled(text, 0.5, 3)).toBe(scrambled(text, 0.5, 3));
    expect(scrambled(text, 0.5).slice(0, Math.floor(text.length / 2))).toBe(text.slice(0, Math.floor(text.length / 2)));
  });

  it('el globo aparece de golpe sin movimiento y se oculta pasado el tiempo', () => {
    vi.useFakeTimers();
    const el = document.createElement('span');
    el.hidden = true;
    const bubble = createBubble(el, () => 'none');
    bubble.say('hola');
    expect(el.hidden).toBe(false);
    expect(el.textContent).toBe('hola');
    vi.advanceTimersByTime(MOTION.bubble.hold + 1);
    expect(el.hidden).toBe(true);
    bubble.say('otra');
    bubble.dispose();
    expect(el.hidden).toBe(true);
  });
});

describe('controlador de la mascota', () => {
  it('sin contexto 2D devuelve un manejador inerte', () => {
    const cv = document.createElement('canvas');
    cv.getContext = () => null;
    const h = createMascot(cv, { size: 'small', font: 10, kind: 'terminal', state: 'idle', level: () => 'full' });
    expect(() => {
      h.setState('running');
      h.poke();
      h.destroy();
    }).not.toThrow();
    expect(liveLoops()).toBe(0);
  });

  it('pinta una pose quieta con movimiento «ninguno», cambia de estado y libera el bucle', () => {
    const { g, calls } = fakeContext();
    const cv = document.createElement('canvas');
    cv.getContext = (() => g) as unknown as typeof cv.getContext;
    document.body.append(cv);
    const bubble = document.createElement('span');
    bubble.hidden = true;
    const h = createMascot(cv, { size: 'small', font: 10, kind: 'owl', state: 'idle', level: () => 'none', bubble });
    expect(liveLoops()).toBe(1);
    expect(calls.text).toBeGreaterThan(10);
    expect(cv.style.width).not.toBe('');
    const before = calls.text;
    h.setState('running');
    expect(bubble.textContent).toBe(PHRASES.running);
    h.setState('running');
    expect(bubble.hidden).toBe(false);
    h.destroy();
    expect(liveLoops()).toBe(0);
    expect(bubble.hidden).toBe(true);
    expect(before).toBeGreaterThan(0);
  });
});
