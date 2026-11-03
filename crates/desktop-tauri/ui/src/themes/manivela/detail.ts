import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'steps',
  fonts: ['Pixelify Sans', 'VT323'],
  ramBudgetMiB: 110,
  voice: {
    brand: 'manivela',
    prompt: '> ',
    assistant: 'Juguete',
    user: '>',
    live: 'Dando cuerda…',
    idle: 'Cuerda en reposo',
    waiting: 'Pausa: dime si sigo',
    titles: { agents: 'Juguete', context: 'Cuerda', sessions: 'Cartuchos', swarm: 'Engranajes' },
    moodLabels: { running: 'dando cuerda', waiting: 'en pausa', idle: 'en reposo', ok: 'listo', error: 'se rompió', killed: 'sin cuerda' },
    ticker: { running: 'tic tac tic tac', waiting: 'zZz… ¿sigo?', idle: 'cuerda en reposo', ok: '¡ding! listo', error: 'pantalla invertida', killed: 'sin cuerda' },
    toolPrefix: { running: '» ', ok: '· ', error: '! ' },
  },
  mascotTexts: {
    'manivela-pato': 'Un pato de píxeles que gira su manivela mientras trabaja.',
    'manivela-gato': 'Un gato de cuerda que ronronea, se duerme esperando y menea la cola al trabajar.',
    'manivela-robot': 'Un robotito de hojalata: camina a saltos y le da vueltas a la llave de su espalda.',
  },
  // Un solo fondo: el papel. La pantalla invertida (mood `error`) intercambia las tintas y da el mismo contraste.
  backdrops: ['#f0e4ab'],
};

export default detail;
