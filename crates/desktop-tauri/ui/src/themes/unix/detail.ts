import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'soft-spring',
  fonts: ['Archivo', 'IBM Plex Mono'],
  ramBudgetMiB: 140,
  voice: {
    brand: 'Indigo Magic',
    prompt: '% ',
    assistant: 'Lex',
    user: '%',
    live: 'Corriendo · load alto',
    idle: 'Sin carga · load 0.00',
    waiting: 'Espera tu permiso (sudo)',
    titles: { agents: 'Procesos', context: 'Memoria', sessions: 'Sistema de archivos', swarm: 'Demonios' },
    moodLabels: {
      running: 'Corriendo · load alto',
      waiting: 'Espera tu permiso (sudo)',
      idle: 'Sin carga · load 0.00',
      ok: 'exit 0',
      error: 'Segmentation fault',
      killed: 'Killed',
    },
    ticker: {
      running: 'Es un sistema Unix: yo sé cómo funciona.',
      waiting: 'sudo: se requiere tu contraseña para continuar.',
      idle: 'up 3 days, load average: 0.00, 0.00, 0.00',
      ok: 'Proceso terminado con exit 0.',
      error: 'Segmentation fault (core dumped)',
      killed: 'Killed. El proceso recibió SIGKILL.',
    },
    toolPrefix: { running: '$', ok: '$', error: '$' },
  },
  mascotTexts: {
    'unix-cubo': 'El cubo de SGI con cara: gira despacio en reposo, los bloques orbitan al trabajar, flota con un «?» esperando y encaja una pieza dorada al terminar. En el error se desarma en polígonos rojos.',
    'unix-torre': 'Una torre del navegador FSN: crece al trabajar, parpadea su tapa ámbar esperando tu permiso y se parte en tres tramos al fallar.',
    'unix-demonio': 'Un pequeño demonio (daemon) con tridente: vigila al trabajar, se sienta con un «?» a la espera y cae tachado cuando el proceso se cuelga.',
  },
  backdrops: ['#c2c9d6'],
};

export default detail;
