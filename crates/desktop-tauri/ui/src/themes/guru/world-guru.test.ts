import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { boingAt } from './world-fx.ts';
import { diskLift } from './world-root.ts';
import { GURU, bayer, rand, tri } from './world-tex.ts';
import { diskColor, stackCount } from './world-tower.ts';
import { createGuruWires, dashColor } from './world-wires.ts';

describe('guru mundo', () => {
  it('rand es determinista y está en [0,1)', () => {
    expect(rand(5)).toBe(rand(5));
    for (let i = 0; i < 50; i += 1) expect(rand(i)).toBeLessThan(1);
  });

  it('bayer y tri se mantienen en rango', () => {
    for (let i = 0; i < 16; i += 1) expect(bayer(i, i >> 2)).toBeGreaterThan(0);
    expect(tri(0)).toBe(0);
    expect(tri(1)).toBe(1);
    expect(tri(2)).toBeCloseTo(0);
  });

  it('stackCount acota entre 2 y 30 disquetes', () => {
    expect(stackCount(0.1)).toBe(2);
    expect(stackCount(1.5)).toBe(19);
    expect(stackCount(99)).toBe(30);
  });

  it('diskColor solo devuelve colores de la paleta sin rojo', () => {
    const allowed = new Set<number>([GURU.white, GURU.black, GURU.blue, GURU.orange]);
    for (let i = 0; i < 40; i += 1) expect(allowed.has(diskColor(1.3, i))).toBe(true);
  });

  it('boingAt bota entre el suelo y el máximo y queda dentro del tramo', () => {
    for (let s = 0; s < 400; s += 7) {
      const b = boingAt(s, 2);
      expect(b.lift).toBeGreaterThanOrEqual(0);
      expect(b.lift).toBeLessThanOrEqual(5);
      expect(Math.abs(b.x)).toBeLessThanOrEqual(18);
    }
    expect(boingAt(0, 0).lift).toBe(0);
  });

  it('diskLift: fallo expulsa, trabajo oscila en cuatro pasos y reposo respira', () => {
    expect(diskLift(3, false, true)).toBeGreaterThan(0.2);
    expect(diskLift(2, true, false)).toBe(diskLift(6, true, false));
    expect(diskLift(0, false, false)).toBeGreaterThan(0);
    expect(diskLift(8, false, false)).toBe(0);
  });

  it('dashColor: paquete naranja con trabajo, rojo y negro en fallo, sin rojo en el resto', () => {
    const cell = { path: 0, idx: 2, node: false };
    expect(dashColor(cell, 0, 2, 0, false)).toBe(GURU.orange);
    expect([GURU.white, GURU.black]).toContain(dashColor(cell, 5, -1, 0, false));
    expect([GURU.red, GURU.black]).toContain(dashColor(cell, 0, -1, 0, true));
    expect(dashColor({ path: 0, idx: 0, node: true }, 0, -1, 0, false)).toBe(GURU.white);
  });

  it('createGuruWires devuelve null sin trazado y un animador con trazado', () => {
    const args = { THREE, own: <T extends { dispose(): void }>(o: T) => o, group: new THREE.Group(), pal: {} as never };
    expect(createGuruWires({ ...args, paths: [] })).toBeNull();
    const fx = createGuruWires({ ...args, paths: [[[0, 0], [0, 2], [3, 2]]] });
    expect(fx).not.toBeNull();
    fx?.frame(1, false, 2, false);
    fx?.frame(2, true, 0, true);
  });
});
