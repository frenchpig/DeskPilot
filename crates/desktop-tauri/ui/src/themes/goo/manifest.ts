import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const goo: ThemeManifest = {
  id: 'goo',
  order: 20,
  family: 'alma',
  name: 'Goo',
  tagline: 'Taller de esferas de mercurio sobre piedra pulida y luz fría de lente.',
  scheme: 'dark',
  window: 'opaque',
  mascot: 'goo-gota',
  mascots: [
    { kind: 'goo-gota', name: 'Gota', load: figure },
    { kind: 'goo-perilla', name: 'Perilla', load: figure },
    { kind: 'goo-mojon', name: 'Mojón', load: figure },
  ],
  swatch: ['#1b1b21', '#5addeb', '#ebedf2'],
  effects: () => import('./effects.ts'),
};

export default goo;
