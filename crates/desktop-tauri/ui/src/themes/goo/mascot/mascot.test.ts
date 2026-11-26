import { describe, expect, it } from 'vitest';
import { MAX_PIECES, burst, hop, makeState, moodOf, onMood, pieces, react, snapTo, step } from './model.ts';

describe('goo: mascotas de mercurio (modelo)', () => {
  it('reduce los seis estados de la app a los cuatro del taller', () => {
    expect(moodOf('running')).toBe('running');
    expect(moodOf('waiting')).toBe('waiting');
    expect(moodOf('error')).toBe('error');
    expect(moodOf('killed')).toBe('error');
    expect(moodOf('ok')).toBe('idle');
    expect(moodOf('idle')).toBe('idle');
  });

  it('arranca en la postura del estado y la dormida solo en reposo', () => {
    expect(makeState('idle', 'gota').asleep).toBe(true);
    expect(makeState('running', 'gota').asleep).toBe(false);
    expect(makeState('waiting', 'mojon').spr.sy.x).toBeCloseTo(1.16, 5);
  });

  it('cada figura produce esferas finitas y dentro del tope en todos los estados', () => {
    for (const kind of ['gota', 'perilla', 'mojon'] as const) {
      for (const mood of ['running', 'waiting', 'idle', 'error'] as const) {
        const st = makeState(mood, kind);
        snapTo(st, mood);
        const out = pieces(st, 1.2, 0.016, true, true);
        expect(out.length).toBeGreaterThan(0);
        expect(out.length).toBeLessThanOrEqual(MAX_PIECES + 12);
        for (const p of out) {
          expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.r), `${kind} ${mood}`).toBe(true);
          expect(p.r).toBeGreaterThan(0);
        }
      }
    }
  });

  it('el salto despega tras la anticipación y vuelve al suelo con un anillo', () => {
    const st = makeState('idle', 'gota');
    hop(st, 1.5);
    expect(st.pend).toBeGreaterThan(0);
    let t = 0;
    let peak = 0;
    let rings = 0;
    for (let i = 0; i < 120; i++) {
      t += 1 / 60;
      step(st, 'idle', t, 1 / 60, 0);
      peak = Math.max(peak, st.jump.y);
      rings = Math.max(rings, st.rings.length);
    }
    expect(peak).toBeGreaterThan(0.05);
    expect(st.jump.y).toBe(0);
    expect(rings).toBeGreaterThan(0);
  });

  it('despertar la dormida con un gesto y que en error solo tiemble', () => {
    const st = makeState('idle', 'perilla');
    react(st, 0.9, 3);
    expect(st.asleep).toBe(false);
    expect(st.awake).toBe(3);
    const bad = makeState('error', 'gota');
    react(bad, 0.9, 3);
    expect(bad.shiver).toBeGreaterThan(0);
    expect(bad.pend).toBe(0);
  });

  it('el cambio de estado suelta perlas y las partículas caducan', () => {
    const st = makeState('idle', 'gota');
    onMood(st, 'waiting');
    expect(st.part.length).toBe(7);
    burst(st, 3);
    for (let i = 0; i < 120; i++) step(st, 'waiting', i / 60, 1 / 60, 0);
    expect(st.part.length).toBeLessThan(10);
  });
});
