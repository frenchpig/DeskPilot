import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'phosphor',
  fonts: ['IBM Plex Mono', 'VT323'],
  ramBudgetMiB: 130,
  voice: {
    brand: '[ AGENT-TEAM ]',
    prompt: '> ',
    assistant: '> AGENT',
    user: '>',
    live: '[ACTIVO]',
    idle: '[LIBRE]',
    waiting: '[ESPERA]',
  },
  mascotTexts: {
    terminal: 'Pantalla ámbar que teclea comandos.',
    owl: 'Gira la cabeza y parpadea.',
    cassette: 'Las bobinas giran mientras trabaja.',
  },
};

export default detail;
