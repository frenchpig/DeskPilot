import '@fontsource-variable/geist/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import type { ThemeManifest } from '../../lib/theme/types.ts';

const glass: ThemeManifest = {
  id: 'glass',
  name: 'Glassmorphism',
  tagline: 'Superficies translúcidas sobre un degradado, estilo Mica.',
  scheme: 'dark',
  window: 'mica',
  motionProfile: 'soft-spring',
  fonts: ['Geist', 'JetBrains Mono'],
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
  swatch: ['#0f1c22', '#eef4f6', '#ff8f70'],
  effects: () => import('./effects.ts'),
};

export default glass;
