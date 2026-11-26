import { describe, expect, it } from 'vitest';
import { composerSize } from './composer-size.ts';

const LINE = 20;

describe('alto del compositor', () => {
  it('vacío o de una línea ocupa el mínimo de dos', () => {
    expect(composerSize(0, LINE)).toEqual({ height: 40, scrolls: false });
    expect(composerSize(LINE, LINE)).toEqual({ height: 40, scrolls: false });
  });

  it('crece con el contenido entre dos y seis líneas', () => {
    expect(composerSize(LINE * 4, LINE)).toEqual({ height: 80, scrolls: false });
    expect(composerSize(LINE * 6, LINE)).toEqual({ height: 120, scrolls: false });
  });

  it('pasadas seis líneas se queda en el tope y hace scroll', () => {
    expect(composerSize(LINE * 9, LINE)).toEqual({ height: 120, scrolls: true });
  });

  it('compacto: el mínimo baja a una línea y el tope sigue siendo seis', () => {
    expect(composerSize(0, LINE, 1)).toEqual({ height: 20, scrolls: false });
    expect(composerSize(LINE * 9, LINE, 1)).toEqual({ height: 120, scrolls: true });
  });

  it('un alto de línea inválido no rompe el cálculo', () => {
    expect(composerSize(10, 0)).toEqual({ height: 10, scrolls: false });
    expect(composerSize(10, Number.NaN)).toEqual({ height: 10, scrolls: false });
  });
});
