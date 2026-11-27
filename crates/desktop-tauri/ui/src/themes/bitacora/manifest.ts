import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const bitacora: ThemeManifest = {
  id: 'bitacora',
  order: 11,
  family: 'alma',
  name: 'Bitácora',
  tagline: 'Ship Log de exploradores: rumores conectados, papel, madera y noche estelar.',
  scheme: 'dark',
  window: 'opaque',
  mascot: 'bitacora-malvavisco',
  mascots: [
    { kind: 'bitacora-malvavisco', name: 'Malvavisco', load: figure },
    { kind: 'bitacora-sonda', name: 'Sonda', load: figure },
    { kind: 'bitacora-fogata', name: 'Fogata', load: figure },
  ],
  swatch: ['#080717', '#ff9d36', '#faca4b'],
  effects: () => import('./effects.ts'),
};

export default bitacora;
