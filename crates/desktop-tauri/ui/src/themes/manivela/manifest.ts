import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const manivela: ThemeManifest = {
  id: 'manivela',
  order: 12,
  family: 'alma',
  name: 'Manivela',
  tagline: 'Consola de bolsillo 1-bit: dos tintas, tramado y cuerda.',
  scheme: 'light',
  window: 'opaque',
  mascot: 'manivela-pato',
  mascots: [
    { kind: 'manivela-pato', name: 'Pato de cuerda', load: figure },
    { kind: 'manivela-gato', name: 'Gato dormilón', load: figure },
    { kind: 'manivela-robot', name: 'Robot de cuerda', load: figure },
  ],
  swatch: ['#f0e4ab', '#15140e', '#f0e4ab'],
  effects: () => import('./effects.ts'),
};

export default manivela;
