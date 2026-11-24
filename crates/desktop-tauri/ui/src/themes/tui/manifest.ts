import type { ThemeManifest } from '../../lib/theme/types.ts';

/** Las tres figuras son de canvas (`Mascot.svelte`, con el ASCII de una línea solo en los huecos `xs`); se cargan con la piel activa. */
const figure = () => import('./Mascot.svelte');

const tui: ThemeManifest = {
  id: 'tui',
  order: 1,
  family: 'clasica',
  name: 'TUI simulada',
  tagline: 'Rejilla de celdas, líneas finas y cursor de bloque.',
  scheme: 'dark',
  window: 'opaque',
  mascot: 'robot',
  mascots: [
    { kind: 'robot', name: 'Robot', load: figure },
    { kind: 'owl', name: 'Búho', load: figure },
    { kind: 'cassette', name: 'Casete', load: figure },
  ],
  swatch: ['#070b09', '#d3efe2', '#00ff9c'],
  effects: () => import('./effects.ts'),
};

export default tui;
