import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const guru: ThemeManifest = {
  id: 'guru',
  order: 16,
  family: 'alma',
  name: 'Gurú',
  tagline: 'Amiga Workbench 1.3: cuatro colores, ventanas de borde blanco y un recuadro rojo.',
  scheme: 'dark',
  window: 'opaque',
  mascot: 'guru-boing',
  mascots: [
    { kind: 'guru-boing', name: 'Boing', load: figure },
    { kind: 'guru-disquete', name: 'Disquete', load: figure },
    { kind: 'guru-puntero', name: 'Puntero', load: figure },
  ],
  swatch: ['#0055aa', '#ff8800', '#ffffff'],
  effects: () => import('./effects.ts'),
};

export default guru;
