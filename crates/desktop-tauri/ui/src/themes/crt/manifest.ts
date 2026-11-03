import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/700.css';
import type { ThemeManifest } from '../../lib/theme/types.ts';

const crt: ThemeManifest = {
  id: 'crt',
  order: 0,
  family: 'clasica',
  name: 'CRT naranja',
  tagline: 'Fósforo ámbar, scanlines y glow solo en acentos.',
  scheme: 'dark',
  window: 'opaque',
  motionProfile: 'phosphor',
  fonts: ['IBM Plex Mono'],
  ramBudgetMiB: 130,
  mascot: 'terminal',
  voice: {
    brand: '[ AGENT-TEAM ]',
    prompt: '> ',
    assistant: '> AGENT',
    user: '>',
    live: '[ACTIVO]',
    idle: '[LIBRE]',
    waiting: '[ESPERA]',
  },
  swatch: ['#0d0900', '#ffcc66', '#ffb000'],
  effects: () => import('./effects.ts'),
};

export default crt;
