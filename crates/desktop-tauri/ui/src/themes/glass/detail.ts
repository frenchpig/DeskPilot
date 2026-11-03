import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'soft-spring',
  fonts: ['Plus Jakarta Sans', 'JetBrains Mono'],
  ramBudgetMiB: 140,
  voice: {
    brand: 'agent team',
    prompt: '› ',
    assistant: 'Orquestador',
    user: '›',
    live: 'Trabajando',
    idle: 'Inactiva',
    waiting: 'Esperando respuesta',
  },
  mascotTexts: {
    orb: 'La mascota de Neo Wiwo. El orbe del login de ops.',
    prism: 'El mismo orbe, a la presencia del acceso.',
    lens: 'El mismo orbe, más chico en cabecera y chat.',
  },
};

export default detail;
