import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'steps',
  fonts: ['Playfair Display', 'Newsreader', 'Courier Prime'],
  ramBudgetMiB: 150,
  voice: {
    brand: 'Expediente 0214',
    prompt: '— ',
    assistant: 'Narrador',
    user: '¶',
    live: 'Atando cabos',
    idle: 'En reposo, sin pistas',
    waiting: 'Fumando, a la espera de tu palabra',
    titles: { agents: 'Voces interiores', context: 'Capacidad mental', sessions: 'Casos', swarm: 'Coro de voces' },
    moodLabels: {
      running: 'Atando cabos',
      waiting: 'A la espera de tu palabra',
      idle: 'Sin pistas',
      ok: 'Caso cerrado',
      error: 'Check fallido',
      killed: 'Expediente archivado',
    },
    ticker: {
      running: 'Una voz susurra: sigue el rastro.',
      waiting: 'El humo sube. Alguien tiene que decidir.',
      idle: 'Nada en el tablero. Silencio de comisaría.',
      ok: 'Éxito. Las piezas encajan.',
      error: 'Tirada fallida. Algo se rompió en la cadena.',
      killed: 'Interrumpido. El caso queda abierto.',
    },
    toolPrefix: { running: 'Tirada', ok: 'Éxito', error: 'Check fallido' },
  },
  mascotTexts: {
    'expediente-corbata': 'La corbata del detective: se afloja al trabajar, fuma esperando y se endereza al cerrar el caso.',
    'expediente-dado': 'Un dado de habilidad con cara: rueda en cada tirada y cae de lado cuando el check falla.',
    'expediente-placa': 'Placa de policía con un ojo que no duerme: escudriña, duda y se nubla ante el error.',
  },
  backdrops: ['#08131c', '#272217', '#05262e'],
};

export default detail;
