import type { ThemeManifest } from '../../lib/theme/types.ts';

const ascii = () => import('../../features/shell/AsciiMascot.svelte');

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
    { kind: 'robot', name: 'Robot', load: ascii },
    { kind: 'owl', name: 'Búho', load: ascii },
    { kind: 'cassette', name: 'Casete', load: ascii },
  ],
  swatch: ['#070b09', '#d3efe2', '#00ff9c'],
  effects: () => import('./effects.ts'),
};

export default tui;
