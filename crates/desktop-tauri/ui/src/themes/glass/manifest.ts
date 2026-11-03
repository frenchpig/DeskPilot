import type { ThemeManifest } from '../../lib/theme/types.ts';

const orb = () => import('../../features/shell/GlassMascot.svelte');

const glass: ThemeManifest = {
  id: 'glass',
  order: 2,
  family: 'clasica',
  name: 'Neo Wiwo',
  tagline: 'Beige, azul y lima. El Thinking Orb habla por el estado.',
  scheme: 'light',
  window: 'mica',
  mascot: 'orb',
  mascots: [
    { kind: 'orb', name: 'Thinking Orb', load: orb },
    { kind: 'prism', name: 'Thinking Orb (marca)', load: orb },
    { kind: 'lens', name: 'Thinking Orb (compacto)', load: orb },
  ],
  swatch: ['#f4f3ee', '#4242ff', '#3bff00'],
  effects: () => import('./effects.ts'),
};

export default glass;
