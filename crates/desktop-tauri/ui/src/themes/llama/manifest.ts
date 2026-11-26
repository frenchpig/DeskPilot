import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const llama: ThemeManifest = {
  id: 'llama',
  order: 14,
  family: 'alma',
  name: 'Llama',
  tagline: 'Reproductor de 1999: metal cepillado, pantallas LCD y cada agente, una pista.',
  scheme: 'dark',
  window: 'opaque',
  mascot: 'llama-llama',
  mascots: [
    { kind: 'llama-llama', name: 'Llama', load: figure },
    { kind: 'llama-disco', name: 'Disco', load: figure },
    { kind: 'llama-auriculares', name: 'Auriculares', load: figure },
  ],
  swatch: ['#023e40', '#5af87f', '#fcc53f'],
  effects: () => import('./effects.ts'),
};

export default llama;
