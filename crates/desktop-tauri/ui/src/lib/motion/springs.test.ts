import { describe, expect, it } from 'vitest';
import { SPRINGS, compileSpring, settleTime, springPosition, springsCss } from './springs.ts';

describe('springs', () => {
  it('parte de 0 y termina en 1', () => {
    for (const cfg of Object.values(SPRINGS)) {
      expect(springPosition(cfg, 0)).toBeCloseTo(0, 6);
      expect(springPosition(cfg, 5)).toBeCloseTo(1, 3);
    }
  });

  it('soft no rebota y bounce pasa de largo', () => {
    expect(compileSpring(SPRINGS.soft).overshoot).toBeLessThan(0.01);
    expect(compileSpring(SPRINGS.bounce).overshoot).toBeGreaterThan(0.05);
  });

  it('genera linear() con puntos acotados y duración razonable', () => {
    for (const cfg of Object.values(SPRINGS)) {
      const c = compileSpring(cfg);
      expect(c.easing).toMatch(/^linear\((-?\d+(\.\d+)?, )+1\)$/);
      expect(c.easing.split(',').length).toBeLessThanOrEqual(49);
      expect(c.durationMs).toBeGreaterThan(100);
      expect(c.durationMs).toBeLessThanOrEqual(2500);
    }
  });

  it('cubre los regímenes crítico y sobreamortiguado', () => {
    const critical = { stiffness: 100, damping: 20, mass: 1 };
    const over = { stiffness: 100, damping: 40, mass: 1 };
    expect(springPosition(critical, 3)).toBeCloseTo(1, 3);
    expect(springPosition(over, 8)).toBeCloseTo(1, 3);
    expect(compileSpring(over).overshoot).toBe(0);
  });

  it('rechaza parámetros inválidos', () => {
    expect(() => settleTime({ stiffness: 0, damping: 10, mass: 1 })).toThrow(/stiffness/);
    expect(() => compileSpring({ stiffness: 100, damping: Number.NaN, mass: 1 })).toThrow(/damping/);
  });

  it('springsCss declara una variable por muelle dentro de la capa tokens', () => {
    const css = springsCss();
    expect(css).toContain('@layer tokens');
    for (const name of Object.keys(SPRINGS)) {
      expect(css).toContain(`--spring-${name}: linear(`);
      expect(css).toContain(`--spring-${name}-ms:`);
    }
  });
});
