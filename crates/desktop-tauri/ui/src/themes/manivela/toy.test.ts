import { describe, expect, it } from 'vitest';
import { MOTION } from './motion.config.ts';
import { composeToy, squash, toyKind, toyMood, TOY_GRID } from './toy-canvas.ts';
import type { ToyKind, ToyMood } from './toy-figures.ts';
import { Grid, hash, inkOn } from './toy-grid.ts';

const KINDS: ToyKind[] = ['pato', 'gato', 'robot'];
const MOODS: ToyMood[] = ['running', 'waiting', 'idle', 'error'];

/** Cuenta las celdas no vacías de una rejilla. */
function filled(g: Grid): number {
  let n = 0;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.get(x, y)) n++;
  return n;
}

/** Firma de una rejilla para comparar fotogramas. */
const sig = (g: Grid): string => g.cells.map((r) => r.join('')).join('/');

describe('juguetes de manivela en canvas: rejilla', () => {
  it('descarta lo que cae fuera y respeta el origen', () => {
    const g = new Grid(4, 4);
    g.put(-1, 0, 2);
    g.put(4, 0, 2);
    g.put(0, 9, 2);
    expect(filled(g)).toBe(0);
    g.ox = 1;
    g.put(0, 0, 2);
    expect(g.get(1, 0)).toBe(2);
  });

  it('el contorno rodea el relleno de tinta y no toca el interior', () => {
    const g = new Grid(5, 5);
    g.rect(1, 1, 3, 3, 1);
    const ring = g.outline();
    expect(ring.length).toBe(12);
    expect(g.get(0, 2)).toBe(2);
    expect(g.get(2, 2)).toBe(1);
  });

  it('el tramado alterna tinta y papel según la celda', () => {
    expect(inkOn(2, 0, 0)).toBe(true);
    expect(inkOn(1, 0, 0)).toBe(false);
    expect(inkOn(3, 0, 0)).toBe(true);
    expect(inkOn(3, 1, 0)).toBe(false);
    expect(inkOn(5, 2, 2)).toBe(true);
    expect(inkOn(5, 1, 2)).toBe(false);
    expect(inkOn(6, 1, 0)).toBe(true);
  });

  it('el hash es determinista', () => {
    expect(hash(7, 3)).toBe(hash(7, 3));
    expect(hash(7, 3)).not.toBe(hash(8, 3));
  });
});

describe('juguetes de manivela en canvas: figuras', () => {
  it('traduce los seis estados a cuatro ánimos', () => {
    expect((['running', 'waiting', 'idle', 'ok', 'error', 'killed'] as const).map(toyMood)).toEqual(['running', 'waiting', 'idle', 'idle', 'error', 'error']);
  });

  it('resuelve la figura y cae en el pato con un kind desconocido', () => {
    expect(toyKind('manivela-gato')).toBe('gato');
    expect(toyKind('manivela-robot')).toBe('robot');
    expect(toyKind('manivela-pato')).toBe('pato');
    expect(toyKind('otra')).toBe('pato');
    expect(toyKind(undefined)).toBe('pato');
  });

  it('cada figura dibuja algo distinto en cada ánimo y en los dos tamaños', () => {
    for (const kind of KINDS) {
      for (const size of ['md', 'sm'] as const) {
        const seen = new Set(MOODS.map((m) => sig(composeToy(size, kind, m, 3, false))));
        expect(seen.size, `${kind} ${size}`).toBe(MOODS.length);
        for (const m of MOODS) expect(filled(composeToy(size, kind, m, 3, false))).toBeGreaterThan(40);
      }
    }
  });

  it('con movimiento cambian los fotogramas; en reposo (t=0) son iguales', () => {
    for (const kind of KINDS) {
      expect(sig(composeToy('sm', kind, 'running', 1, false))).not.toBe(sig(composeToy('sm', kind, 'running', 2, false)));
      expect(sig(composeToy('sm', kind, 'running', 0, false))).toBe(sig(composeToy('sm', kind, 'running', 0, false)));
    }
  });

  it('la rejilla respeta el tamaño y nada pinta fuera de ella', () => {
    expect(TOY_GRID.md).toEqual([48, 44]);
    const g = composeToy('md', 'robot', 'error', 5, true);
    expect([g.w, g.h]).toEqual([48, 44]);
    expect(g.cells.every((r) => r.length === 48)).toBe(true);
  });
});

describe('juguetes de manivela en canvas: salto', () => {
  it('se agacha, salta estirado y acaba asentado', () => {
    expect(squash(0.1).sy).toBeLessThan(1);
    const air = squash(0.375);
    expect(air.dy).toBeLessThan(0);
    expect(air.dy).toBeGreaterThanOrEqual(-MOTION.toy.hop);
    expect(squash(0.9)).toEqual({ dy: 0, sx: 1, sy: 1, early: false });
  });

  it('dibuja el ánimo anterior solo al principio', () => {
    expect(squash(0.2).early).toBe(true);
    expect(squash(0.4).early).toBe(false);
  });
});
