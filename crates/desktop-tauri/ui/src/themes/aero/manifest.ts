import '@fontsource-variable/open-sans/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import type { ThemeManifest } from '../../lib/theme/types.ts';

const aero: ThemeManifest = {
  id: 'aero',
  name: 'Frutiger Aero',
  tagline: 'Cielo y agua, brillos de cristal y burbujas.',
  scheme: 'light',
  window: 'opaque',
  motionProfile: 'bounce-spring',
  fonts: ['Segoe UI', 'Open Sans'],
  ramBudgetMiB: 145,
  voice: {
    brand: 'Agent Team',
    prompt: '› ',
    assistant: 'Orquestador',
    user: '›',
    live: 'Trabajando',
    idle: 'En espera',
    waiting: 'Esperando respuesta',
  },
  swatch: ['#a9dcf5', '#082640', '#4fc3f0'],
  effects: () => import('./effects.ts'),
};

export default aero;
