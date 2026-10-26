import { describe, expect, it, vi } from 'vitest';
import { THEMES } from './registry.ts';
import { applyWindowFx } from './window-fx.ts';

describe('efecto de ventana', () => {
  it('devuelve lo que informa el núcleo y le pasa el tipo de ventana', async () => {
    const call = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await applyWindowFx(call, 'mica')).toBe(true);
    expect(await applyWindowFx(call, 'opaque')).toBe(false);
    expect(call.mock.calls).toEqual([['mica'], ['opaque']]);
  });

  it('un fallo del núcleo cuenta como no aplicado', async () => {
    expect(await applyWindowFx(() => Promise.reject(new Error('sin ventana')), 'acrylic')).toBe(false);
  });

  it('solo la piel Glass pide un efecto translúcido', () => {
    expect(Object.fromEntries(THEMES.map((t) => [t.id, t.window]))).toEqual({ crt: 'opaque', tui: 'opaque', glass: 'mica', aero: 'opaque' });
  });
});
