import type { ThemeManifest } from '../../lib/theme/types.ts';

/** Las tres figuras son de canvas (`Mascot.svelte`, con el ASCII de una línea solo en los huecos `xs`); se cargan con la piel activa. */
const figure = () => import('./Mascot.svelte');

const crt: ThemeManifest = {
  id: 'crt',
  order: 0,
  family: 'clasica',
  name: 'CRT naranja',
  tagline: 'Fósforo ámbar, scanlines y glow solo en acentos.',
  scheme: 'dark',
  window: 'opaque',
  mascot: 'terminal',
  mascots: [
    { kind: 'terminal', name: 'Terminal VT100', load: figure },
    { kind: 'owl', name: 'Búho', load: figure },
    { kind: 'cassette', name: 'Casete', load: figure },
  ],
  swatch: ['#0d0900', '#ffcc66', '#ffb000'],
  effects: () => import('./effects.ts'),
};

export default crt;
