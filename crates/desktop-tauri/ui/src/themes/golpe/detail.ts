import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'steps',
  fonts: ['Anton', 'Archivo', 'JetBrains Mono', 'Abril Fatface', 'Special Elite', 'Bungee', 'Playfair Display', 'Rubik Mono One'],
  ramBudgetMiB: 130,
  voice: {
    brand: 'golpe de teatro',
    prompt: '▶ ',
    assistant: 'Cómplice',
    user: '★',
    live: 'Ejecutando el golpe',
    idle: 'En el escondite',
    waiting: 'Tómate tu tiempo',
    titles: { agents: 'La banda', context: 'El plan', sessions: 'Escondites', swarm: 'Los cómplices' },
    moodLabels: { running: 'robando corazones', waiting: 'tómate tu tiempo', idle: 'en el escondite', ok: 'golpe limpio', error: 'nos descubrieron', killed: 'golpe abortado' },
    ticker: { running: 'Ejecutando el golpe…', waiting: 'Tómate tu tiempo', idle: 'Nadie sospecha nada', ok: 'Corazón robado', error: 'Alarma activada', killed: 'Plan abortado' },
    toolPrefix: { running: '▶ ', ok: '★ ', error: '✕ ' },
    decor: 'ransom',
  },
  mascotTexts: {
    'golpe-mascara': 'Máscara de gato de la banda: se mueve entre cortes de papel.',
    'golpe-tarjeta': 'La «calling card» con antifaz: llega volando y se rompe si algo falla.',
    'golpe-cuervo': 'Cuervo negro de azotea: bate las alas mientras trabaja.',
  },
  backdrops: ['#090707', '#22110f'],
};

export default detail;
