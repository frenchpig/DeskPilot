import type { ThemeManifest } from '../../lib/theme/types.ts';

const ascii = () => import('../../features/shell/AsciiMascot.svelte');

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
    { kind: 'terminal', name: 'Terminal VT100', load: ascii },
    { kind: 'owl', name: 'Búho', load: ascii },
    { kind: 'cassette', name: 'Casete', load: ascii },
  ],
  swatch: ['#0d0900', '#ffcc66', '#ffb000'],
  effects: () => import('./effects.ts'),
};

export default crt;
