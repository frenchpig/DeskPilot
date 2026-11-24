import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const consejo: ThemeManifest = {
  id: 'consejo',
  order: 19,
  family: 'alma',
  name: 'Consejo',
  tagline: 'Consejo Municipal a lo SimCity: ventanas grises, periódico y terreno isométrico.',
  scheme: 'light',
  window: 'opaque',
  mascot: 'consejo-alcalde',
  mascots: [
    { kind: 'consejo-alcalde', name: 'Alcalde', load: figure },
    { kind: 'consejo-semaforo', name: 'Semáforo', load: figure },
    { kind: 'consejo-torre', name: 'Torre', load: figure },
  ],
  swatch: ['#152e74', '#bec1c4', '#f2b705'],
  effects: () => import('./effects.ts'),
};

export default consejo;
