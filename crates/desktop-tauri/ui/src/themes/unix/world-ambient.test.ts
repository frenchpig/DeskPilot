import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createAmbient, type AmbientCtx } from './world-ambient.ts';
import { UNIX_WORLD, type WorldForm, type WorldPalette } from './world-palette.ts';

const FORMS: WorldForm[] = ['crt', 'tui', 'aero', 'manivela', 'llama', 'turbo'];
const own = <T extends { dispose(): void }>(o: T): T => o;
const palette = (form: WorldForm): WorldPalette => ({ ...UNIX_WORLD, form });
const ctx = (over: Partial<AmbientCtx> = {}): AmbientCtx => ({ busy: 0, error: false, calm: false, ...over });

function positions(root: THREE.Object3D): number[] {
  const out: number[] = [];
  root.traverse((o) => out.push(o.position.x, o.position.y, o.position.z, o.scale.x, o.scale.y, o.scale.z, o.rotation.y));
  return out;
}

describe('createAmbient', () => {
  it('FSN no tiene ambiente propio', () => {
    expect(createAmbient(THREE, palette('fsn'), new THREE.Group(), own)).toBeNull();
  });

  for (const form of FORMS) {
    it(`${form}: decora la escena y anima sin valores inválidos`, () => {
      const root = new THREE.Group();
      const ambient = createAmbient(THREE, palette(form), root, own);
      expect(ambient).not.toBeNull();
      expect(root.children.length).toBeGreaterThan(0);
      for (let i = 0; i < 240; i += 1) {
        ambient?.frame(1 / 60, i / 60, ctx({ busy: i % 5, error: i > 120 }));
      }
      expect(positions(root).every(Number.isFinite)).toBe(true);
    });

    it(`${form}: en modo calmado no se mueve`, () => {
      const root = new THREE.Group();
      const ambient = createAmbient(THREE, palette(form), root, own);
      ambient?.frame(1 / 60, 0, ctx({ calm: true }));
      const before = positions(root);
      ambient?.frame(1 / 60, 7.3, ctx({ calm: true, busy: 3 }));
      expect(positions(root)).toEqual(before);
    });
  }
});
