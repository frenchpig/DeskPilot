import type { ThemeManifest } from '../../lib/theme/types.ts';

const mascara = () => import('./Mascot.svelte');

const golpe: ThemeManifest = {
  id: 'golpe',
  order: 13,
  family: 'alma',
  name: 'Golpe de Teatro',
  tagline: 'Rojo, negro y blanco. Paneles cortados, letras de nota de rescate.',
  scheme: 'dark',
  window: 'opaque',
  mascot: 'golpe-mascara',
  mascots: [
    { kind: 'golpe-mascara', name: 'Máscara', load: mascara },
    { kind: 'golpe-tarjeta', name: 'Tarjeta de aviso', load: mascara },
    { kind: 'golpe-cuervo', name: 'Cuervo con antifaz', load: mascara },
  ],
  swatch: ['#090707', '#dd0011', '#f9f8f5'],
  effects: () => import('./effects.ts'),
};

export default golpe;
