import { describe, expect, it } from 'vitest';
import { BEAD_INSET, BEAD_SIZE, beadFrames, beadPos } from './bead.ts';
import { toneKey } from './bg.ts';
import { SPARK_BARS, appearanceText, clockText, sparkLevels, stateText } from './deskbar.ts';
import { easeToward } from './effects.ts';
import { SLABS, STONE_VARS, hash, stoneValue } from './stone.ts';

describe('goo: luz de lente', () => {
  it('se acerca al cursor una fracción por fotograma y converge', () => {
    let p = { x: 0, y: 0 };
    p = easeToward(p, { x: 100, y: 50 }, 0.1);
    expect(p).toEqual({ x: 10, y: 5 });
    for (let i = 0; i < 200; i++) p = easeToward(p, { x: 100, y: 50 }, 0.1);
    expect(p.x).toBeCloseTo(100, 3);
    expect(p.y).toBeCloseTo(50, 3);
  });
});

describe('goo: perla del árbol', () => {
  it('se centra en vertical y se pega al borde izquierdo de la fila, relativa al panel', () => {
    const pos = beadPos({ left: 120, top: 300, height: 31 }, { left: 100, top: 200 });
    expect(pos.x).toBe(20 + BEAD_INSET);
    expect(pos.y).toBe(100 + (31 - BEAD_SIZE) / 2);
  });

  it('el viaje empieza en la salida y termina en reposo sobre la llegada', () => {
    const frames = beadFrames({ x: 8, y: 10 }, { x: 8, y: 90 });
    expect(frames[0]!.transform).toBe('translate(8px, 10px) scale(1, 1)');
    expect(frames.at(-1)!.transform).toBe('translate(8px, 90px) scale(1, 1)');
  });
});

describe('goo: barra del escritorio', () => {
  it('el reloj lleva segundos solo con movimiento completo', () => {
    const t = new Date(2026, 10, 24, 13, 5, 9);
    expect(clockText(t, 'full').split(':')).toHaveLength(3);
    expect(clockText(t, 'none').split(':')).toHaveLength(2);
  });

  it('rotula el estado y cae en «Listo» sin dato', () => {
    expect(stateText(undefined)).toBe('Listo');
    expect(stateText('permiso')).toBe('Permiso');
    expect(stateText('otro')).toBe('otro');
    expect(appearanceText('goo', 'none')).toBe('Apariencia: goo · Sin movimiento');
  });

  it('el medidor es determinista y siempre devuelve alturas en 0..1', () => {
    const a = sparkLevels('trabajando', 3);
    expect(a).toEqual(sparkLevels('trabajando', 3));
    expect(a).toHaveLength(SPARK_BARS);
    for (const v of [...a, ...sparkLevels('vacio', 7)]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});

describe('goo: fondo y piedra', () => {
  it('toneKey agrupa los estados de la sesión en un tono', () => {
    expect(toneKey('permiso')).toBe('waiting');
    expect(toneKey('plan')).toBe('waiting');
    expect(toneKey('trabajando')).toBe('running');
    expect(toneKey('error')).toBe('error');
    expect(toneKey('terminada')).toBe('ok');
    expect(toneKey(null)).toBe('idle');
  });

  it('la piedra es determinista y publica tres baldosas', () => {
    expect(STONE_VARS).toHaveLength(3);
    expect(hash(3, 5, 9)).toBe(hash(3, 5, 9));
    expect(hash(3, 5, 9)).toBeGreaterThanOrEqual(0);
    expect(hash(3, 5, 9)).toBeLessThan(1);
    const spec = SLABS['--stone'];
    const v = stoneValue(10, 20, spec.size, spec.l, spec.seed);
    expect(v).toBe(stoneValue(10, 20, spec.size, spec.l, spec.seed));
    expect(Number.isFinite(v)).toBe(true);
  });
});
