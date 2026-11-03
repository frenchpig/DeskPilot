// @vitest-environment happy-dom
/** Ciclo de vida de una piel: `loadSkin` inyecta sus estilos y su detalle; `unloadSkin` los quita sin dejar rastro. */
import { afterEach, describe, expect, it } from 'vitest';
import { detailOf } from '../lib/theme/detail.svelte.ts';
import { loadSkin, unloadSkin } from './index.ts';

const styles = (id: string): number => document.head.querySelectorAll(`style[data-skin-style="${id}"]`).length;

afterEach(() => {
  unloadSkin('golpe');
  unloadSkin('crt');
});

describe('loadSkin / unloadSkin', () => {
  it('carga detalle y estilos de la piel y los quita al descargarla', async () => {
    await loadSkin('golpe');
    expect(detailOf('golpe')?.voice.brand).toBe('golpe de teatro');
    expect(styles('golpe')).toBeGreaterThan(0);

    unloadSkin('golpe');
    expect(styles('golpe')).toBe(0);
    expect(detailOf('golpe')).toBeUndefined();
  });

  it('solo deja los estilos de la piel que se pide, y puede recargarse tras descargarla', async () => {
    await loadSkin('golpe');
    await loadSkin('crt');
    unloadSkin('golpe');
    expect(styles('golpe')).toBe(0);
    expect(styles('crt')).toBeGreaterThan(0);
    expect(detailOf('crt')).toBeDefined();

    await loadSkin('golpe');
    expect(styles('golpe')).toBeGreaterThan(0);
  });

  it('cargar una vez no duplica los estilos', async () => {
    await Promise.all([loadSkin('crt'), loadSkin('crt')]);
    const once = styles('crt');
    await loadSkin('crt');
    expect(styles('crt')).toBe(once);
  });

  it('una piel sin archivos resuelve sin inyectar nada', async () => {
    await loadSkin('inexistente');
    expect(styles('inexistente')).toBe(0);
  });
});
