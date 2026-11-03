import '@fontsource-variable/plus-jakarta-sans/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import type { ThemeManifest } from '../../lib/theme/types.ts';

const glass: ThemeManifest = {
  id: 'glass',
  order: 2,
  family: 'clasica',
  name: 'Neo Wiwo',
  tagline: 'Beige, azul y lima. El Thinking Orb habla por el estado.',
  scheme: 'light',
  window: 'mica',
  motionProfile: 'soft-spring',
  fonts: ['Plus Jakarta Sans', 'JetBrains Mono'],
  ramBudgetMiB: 140,
  mascot: 'orb',
  voice: {
    brand: 'agent team',
    prompt: '› ',
    assistant: 'Orquestador',
    user: '›',
    live: 'Trabajando',
    idle: 'Inactiva',
    waiting: 'Esperando respuesta',
  },
  swatch: ['#f4f3ee', '#4242ff', '#3bff00'],
  effects: () => import('./effects.ts'),
};

export default glass;
