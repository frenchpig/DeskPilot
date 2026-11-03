import '@fontsource-variable/open-sans/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import type { ThemeManifest } from '../../lib/theme/types.ts';

const aero: ThemeManifest = {
  id: 'aero',
  order: 3,
  family: 'clasica',
  name: 'Frutiger Aero',
  tagline: 'Cielo y agua, brillos de cristal y burbujas.',
  scheme: 'light',
  window: 'opaque',
  motionProfile: 'bounce-spring',
  fonts: ['Segoe UI', 'Open Sans'],
  ramBudgetMiB: 145,
  mascot: 'drop',
  voice: {
    brand: 'Agent Team',
    prompt: '› ',
    assistant: 'Orquestador',
    user: '›',
    live: 'Trabajando',
    idle: 'Inactiva',
    waiting: 'Esperando respuesta',
  },
  swatch: ['#a9dcf5', '#082640', '#4fc3f0'],
  effects: () => import('./effects.ts'),
};

export default aero;
