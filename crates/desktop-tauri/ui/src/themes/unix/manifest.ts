import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const unix: ThemeManifest = {
  id: 'unix',
  order: 21,
  family: 'alma',
  name: 'Es un sistema Unix',
  tagline: 'SGI IRIX con Indigo Magic y un navegador de archivos en 3D.',
  scheme: 'light',
  window: 'opaque',
  mascot: 'unix-cubo',
  mascots: [
    { kind: 'unix-cubo', name: 'Cubo', load: figure },
    { kind: 'unix-torre', name: 'Torre', load: figure },
    { kind: 'unix-demonio', name: 'Demonio', load: figure },
  ],
  swatch: ['#2b4a8c', '#c2c9d6', '#3a5266'],
  effects: () => import('./effects.ts'),
};

export default unix;
