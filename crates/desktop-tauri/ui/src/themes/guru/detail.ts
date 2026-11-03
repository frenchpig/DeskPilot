import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'steps',
  fonts: ['VT323'],
  ramBudgetMiB: 120,
  voice: {
    brand: 'AgentTeam:',
    prompt: '1> ',
    assistant: 'Guru',
    user: '1>',
    live: 'Multitarea en curso',
    idle: 'Disco en reposo',
    waiting: 'Inserta tu respuesta en DF0:',
    titles: { agents: 'Tareas', context: 'Sistema', sessions: 'Cajón', swarm: 'Procesos' },
    moodLabels: {
      running: 'Multitarea en curso',
      waiting: 'Inserta tu respuesta en DF0:',
      idle: 'Disco en reposo',
      ok: 'Tarea terminada',
      error: 'Software Failure',
      killed: 'Proceso abortado',
    },
    ticker: {
      running: 'La unidad lee: no apagues la máquina.',
      waiting: 'Please insert volume DF0: in any drive.',
      idle: 'Disco en reposo. 512 KB libres.',
      ok: 'Tarea terminada. Volviendo al Workbench.',
      error: 'Software Failure. Guru Meditation #8000000B.0000AAC4',
      killed: 'Proceso abortado. Reinicia con Ctrl+Amiga+Amiga.',
    },
    toolPrefix: { running: 'Run', ok: 'Run', error: 'Run' },
  },
  mascotTexts: {
    'guru-boing': 'La bola Boing: rebota al trabajar, flota esperando tu respuesta con sus Zz y destella al terminar. En el error queda tras el recuadro rojo.',
    'guru-disquete': 'Un disquete de 3,5 pulgadas: la ventanilla se abre al leer, el LED parpadea ocupado y la etiqueta se tacha al fallar.',
    'guru-puntero': 'El puntero del Workbench: se agita al trabajar, se vuelve la nube Zz de «ocupado» al esperar y cae tachado cuando el sistema se cuelga.',
  },
  backdrops: ['#000000'],
};

export default detail;
