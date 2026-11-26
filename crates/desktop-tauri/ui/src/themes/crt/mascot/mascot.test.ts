// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ART, brush, hash, wave, type ArtKind, type ArtState, type Pose } from './art.ts';
import { createMascot, liveLoops } from './controller.ts';

/** Contexto 2D falso que cuenta lo que se pinta (happy-dom no dibuja). */
function fakeContext() {
  const calls = { rects: 0, images: 0 };
  const g = new Proxy({ imageSmoothingEnabled: false } as Record<string, unknown>, {
    get(target, key: string) {
      if (key === 'fillRect') return () => void calls.rects++;
      if (key === 'drawImage') return () => void calls.images++;
      if (key in target) return target[key];
      return () => undefined;
    },
    set(target, key: string, value) {
      target[key] = value;
      return true;
    },
  });
  return { g: g as unknown as CanvasRenderingContext2D, calls };
}

const STATES: ArtState[] = ['running', 'waiting', 'idle', 'error'];
const KINDS: ArtKind[] = ['terminal', 'owl', 'cassette'];

function poseOf(st: ArtState, s: number, extra: Partial<Pose> = {}): Pose {
  return { st, t: 1.37, n: 16, s, lid: 0.3, gx: 0.4, gy: -0.2, up: 0, happy: 0, by: 0, lift: 0, shakeX: 0, ...extra };
}

describe('arte de las mascotas CRT', () => {
  for (const kind of KINDS) {
    for (const st of STATES) {
      for (const s of [1, 2]) {
        it(`${kind} · ${st} · escala ${s} dibuja las tres capas sin fallar`, () => {
          const { g, calls } = fakeContext();
          const Z = brush(g, s);
          for (const extra of [{}, { happy: 0.6, up: 1 }, { lid: 1 }]) {
            ART[kind].ground(Z, poseOf(st, s, extra));
            ART[kind].body(Z, poseOf(st, s, extra));
            ART[kind].top(Z, poseOf(st, s, extra));
          }
          expect(calls.rects).toBeGreaterThan(50);
        });
      }
    }
  }

  it('el ruido y la onda son deterministas y acotados', () => {
    expect(hash(3)).toBe(hash(3));
    expect(hash(3)).toBeGreaterThanOrEqual(0);
    expect(hash(3)).toBeLessThan(1);
    expect(Math.abs(wave(0.37, 2, 0.1))).toBeLessThanOrEqual(1);
  });

  it('el pincel redondea a la rejilla escalada y respeta el desplazamiento', () => {
    const rects: number[][] = [];
    const g = { fillRect: (...a: number[]) => rects.push(a), set fillStyle(_v: string) {} } as unknown as CanvasRenderingContext2D;
    const Z = brush(g, 2);
    Z.oy = 1;
    Z.r(3, 4, 2, 0.5, '#fff');
    expect(rects).toEqual([[6, 10, 4, 1]]);
  });
});

describe('controlador de la mascota CRT', () => {
  beforeEach(() => {
    const { g } = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(g as unknown as RenderingContext);
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('registra un bucle al crearla y lo libera, con sus oyentes, al destruirla', () => {
    const cv = document.createElement('canvas');
    document.body.append(cv);
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const before = liveLoops();
    const mascot = createMascot(cv, { size: 'sm', kind: 'owl', state: 'idle', level: () => 'full' });
    expect(liveLoops()).toBe(before + 1);
    expect(cv.width).toBe(48);
    expect(cv.height).toBe(52);
    expect(add.mock.calls.some(([type]) => String(type) === 'pointermove')).toBe(true);
    mascot.destroy();
    expect(liveLoops()).toBe(before);
    expect(remove.mock.calls.some(([type]) => String(type) === 'pointermove')).toBe(true);
  });

  it('sin movimiento cambia de estado de golpe y sin animar', () => {
    const cv = document.createElement('canvas');
    document.body.append(cv);
    const mascot = createMascot(cv, { size: 'sm', kind: 'terminal', state: 'idle', level: () => 'none' });
    expect(() => {
      mascot.setState('error');
      mascot.boop();
    }).not.toThrow();
    mascot.destroy();
  });
});
