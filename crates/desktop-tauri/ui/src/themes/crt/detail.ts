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
    moodLabels: { running: 'Trabajando', waiting: 'Te espera', idle: 'Libre', ok: 'Hecho', error: 'Falló', killed: 'Interrumpida' },
    ticker: { running: 'agente trabajando', waiting: 'el agente espera tu decisión', idle: 'terminal en calma', ok: 'tarea terminada', error: 'fallo en la última orden', killed: 'sesión interrumpida' },
  },
  mascotTexts: {
    terminal: 'Pantalla ámbar que teclea comandos.',
    owl: 'Gira la cabeza y parpadea.',
    cassette: 'Las bobinas giran mientras trabaja.',
  },
};

export default detail;
