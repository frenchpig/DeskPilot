import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const expediente: ThemeManifest = {
  id: 'expediente',
  order: 10,
  family: 'alma',
  name: 'Expediente',
  tagline: 'Un detective cansado y sus voces interiores. Cada tirada, un dado.',
  scheme: 'dark',
  window: 'opaque',
  mascot: 'expediente-corbata',
  mascots: [
    { kind: 'expediente-corbata', name: 'Corbata', load: figure },
    { kind: 'expediente-dado', name: 'Dado', load: figure },
    { kind: 'expediente-placa', name: 'Placa', load: figure },
  ],
  swatch: ['#08131c', '#e8b048', '#c74b43'],
  effects: () => import('./effects.ts'),};

export default expediente;
