import { describe, expect, it } from 'vitest';
import { FACES, MASCOT_IDLE_MS, mascotRuns } from './aero-mascot.ts';
import { SCREENS } from './mascot-ascii.ts';
import type { MascotState } from './mascot.ts';

describe('mascota de la piel Aero', () => {
  it('solo anima con movimiento completo, ventana activa y uso reciente', () => {
    expect(mascotRuns('full', true, 0)).toBe(true);
    expect(mascotRuns('full', true, MASCOT_IDLE_MS - 1)).toBe(true);
    expect(mascotRuns('full', true, MASCOT_IDLE_MS)).toBe(false);
    expect(mascotRuns('full', false, 0)).toBe(false);
    expect(mascotRuns('subtle', true, 0)).toBe(false);
    expect(mascotRuns('none', true, 0)).toBe(false);
  });

  it('tiene cara para los mismos estados que el terminal del CRT (mascot.rs)', () => {
    expect(Object.keys(FACES).sort()).toEqual((Object.keys(SCREENS) as MascotState[]).sort());
  });

  it('cada estado se distingue por algo más que el color', () => {
    const faces = Object.values(FACES).map((f) => `${f.eyes}/${f.mouth}`);
    expect(new Set(faces).size).toBeGreaterThanOrEqual(5);
  });
});
