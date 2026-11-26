import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const turbo: ThemeManifest = {
  id: 'turbo',
  order: 18,
  family: 'alma',
  name: 'Turbo Azul',
  tagline: 'El IDE de DOS: escritorio azul, ventanas de marco doble y teclas F.',
  scheme: 'dark',
  window: 'opaque',
  mascot: 'turbo-bicho',
  mascots: [
    { kind: 'turbo-bicho', name: 'Bicho', load: figure },
    { kind: 'turbo-dialogo', name: 'Diálogo', load: figure },
    { kind: 'turbo-cursor', name: 'Cursor', load: figure },
  ],
  swatch: ['#0000aa', '#55ffff', '#aaaaaa'],
  effects: () => import('./effects.ts'),
};

export default turbo;
