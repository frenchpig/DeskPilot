import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { VGA, css, dimmed, rand, textW } from './world-pix.ts';
import { createTurboWires } from './world-wires.ts';
import { turboBodyH } from './world-build.ts';

describe('turbo pix', () => {
  it('rand es determinista y está en [0,1)', () => {
    expect(rand(3)).toBe(rand(3));
    for (let i = 0; i < 50; i += 1) expect(rand(i)).toBeLessThan(1);
  });

  it('css formatea con seis dígitos', () => {
    expect(css(0x0000aa)).toBe('#0000aa');
  });

  it('dimmed devuelve siempre un color de la paleta VGA', () => {
    const vga = new Set<number>(Object.values(VGA));
    for (const c of vga) expect(vga.has(dimmed(c))).toBe(true);
  });

  it('textW usa 4 píxeles por carácter y escala', () => {
    expect(textW('ABC')).toBe(12);
    expect(textW('ABC', 2)).toBe(24);
  });

  it('turboBodyH tiene un mínimo', () => {
    expect(turboBodyH(0.1)).toBe(0.55);
    expect(turboBodyH(2)).toBeCloseTo(1.8);
  });

  it('createTurboWires devuelve null sin trazado y un animador con trazado', () => {
    const args = { THREE, own: <T extends { dispose(): void }>(o: T) => o, group: new THREE.Group() };
    expect(createTurboWires({ ...args, pal: {} as never, paths: [] })).toBeNull();
    const fx = createTurboWires({ ...args, pal: {} as never, paths: [[[0, 0], [0, 2], [3, 2]]] });
    expect(fx).not.toBeNull();
    fx?.frame(1, false, 2, false);
    fx?.frame(2, true, 0, true);
  });
});
