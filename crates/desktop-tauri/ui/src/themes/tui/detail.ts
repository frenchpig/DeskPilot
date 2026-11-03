import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'steps',
  fonts: ['Cascadia Mono', 'JetBrains Mono'],
  ramBudgetMiB: 120,
  voice: {
    brand: '▓▒░ AGENT://TEAM ░▒▓',
    prompt: 'root@orquestador:~$ ',
    assistant: '◀ orquestador ::',
    user: '❯',
    live: '[ACTIVO]',
    idle: '[REPOSO]',
    waiting: '[ESPERA]',
  },
  mascotTexts: {
    robot: 'El robot de siempre, con teclado.',
    owl: 'Gira la cabeza y parpadea.',
    cassette: 'Las bobinas giran mientras trabaja.',
  },
};

export default detail;
