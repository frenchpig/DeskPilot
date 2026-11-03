import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const manivela: ThemeManifest = {
  id: 'manivela',
  order: 12,
  family: 'alma',
  name: 'Manivela',
  tagline: 'Consola de bolsillo 1-bit: dos tintas, tramado y cuerda.',
  scheme: 'light',
  window: 'opaque',
  motionProfile: 'steps',
  fonts: ['Pixelify Sans', 'VT323'],
  ramBudgetMiB: 110,
  mascot: 'manivela-pato',
  mascots: [
    { kind: 'manivela-pato', name: 'Pato de cuerda', text: 'Un pato de píxeles que gira su manivela mientras trabaja.', load: figure },
    { kind: 'manivela-gato', name: 'Gato dormilón', text: 'Un gato de cuerda que ronronea, se duerme esperando y menea la cola al trabajar.', load: figure },
    { kind: 'manivela-robot', name: 'Robot de cuerda', text: 'Un robotito de hojalata: camina a saltos y le da vueltas a la llave de su espalda.', load: figure },
  ],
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
  swatch: ['#f0e4ab', '#15140e', '#f0e4ab'],
  // Un solo fondo: el papel. La pantalla invertida (mood `error`) intercambia las tintas y da el mismo contraste.
  backdrops: ['#f0e4ab'],
};

export default manivela;
