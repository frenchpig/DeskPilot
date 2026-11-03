// @vitest-environment happy-dom
/** `ThemedTitle`: texto por defecto, título propio de la piel y letras recortadas con el texto completo para lectores. */
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ThemeManifest } from './types.ts';

const voice = vi.hoisted(() => ({ current: {} as Partial<ThemeManifest['voice']> }));
vi.mock('./registry.ts', () => ({ themeById: () => ({ voice: voice.current }) }));
vi.mock('../stores/prefs.svelte.ts', () => ({ prefs: { skin: 'x' } }));

import ThemedTitle from './ThemedTitle.svelte';

let cmp: ReturnType<typeof mount> | null = null;

function render(props: { text: string; titleKey?: 'agents' | 'swarm' }): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  cmp = mount(ThemedTitle, { target: host, props });
  flushSync();
  return host;
}

afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  document.body.innerHTML = '';
});

describe('ThemedTitle', () => {
  it('sin voz propia muestra el texto tal cual', () => {
    voice.current = {};
    const host = render({ text: 'Swarm', titleKey: 'swarm' });
    expect(host.textContent).toBe('Swarm');
    expect(host.querySelector('.rn')).toBeNull();
  });

  it('usa voice.titles[clave] cuando la piel lo define', () => {
    voice.current = { titles: { swarm: 'Banda' } };
    expect(render({ text: 'Swarm', titleKey: 'swarm' }).textContent).toBe('Banda');
  });

  it('con decor ransom envuelve cada letra y deja el texto completo en sr-only', () => {
    voice.current = { decor: 'ransom' };
    const host = render({ text: 'Agente 1' });
    const letters = [...host.querySelectorAll('.rn')];
    expect(letters.map((l) => l.textContent).join('')).toBe('Agente1');
    expect(letters[0].className).toBe('rn rn-0');
    expect(letters[6].className).toBe('rn rn-1');
    expect(letters.every((l) => l.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(host.querySelector('.sr-only')?.textContent).toBe('Agente 1');
  });
});
