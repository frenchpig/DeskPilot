import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const verbos: ThemeManifest = {
  id: 'verbos',
  order: 17,
  family: 'alma',
  name: 'Verbos',
  tagline: 'Aventura gráfica de piratas: línea de frase, verbos y diálogos de colores.',
  scheme: 'dark',
  window: 'opaque',
  mascot: 'verbos-loro',
  mascots: [
    { kind: 'verbos-loro', name: 'Loro', narrates: true, load: figure },
    { kind: 'verbos-calavera', name: 'Calavera', narrates: true, load: figure },
    { kind: 'verbos-cangrejo', name: 'Cangrejo', narrates: true, load: figure },
  ],
  swatch: ['#030306', '#64f8f8', '#fe75e5'],
  effects: () => import('./effects.ts'),
};

export default verbos;
