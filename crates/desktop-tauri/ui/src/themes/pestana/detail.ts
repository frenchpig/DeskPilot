import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'steps',
  fonts: ['Libre Franklin', 'Courier Prime'],
  ramBudgetMiB: 120,
  voice: {
    brand: 'Deskbar',
    prompt: '~> ',
    assistant: 'Tracker',
    user: '~>',
    live: 'Hilos en marcha',
    idle: 'Hilo en reposo',
    waiting: 'Alerta: espera tu respuesta',
    titles: { agents: 'Agentes', context: 'Contexto', sessions: 'Ventanas', swarm: 'Hilos' },
    moodLabels: {
      running: 'Hilos en marcha',
      waiting: 'Alerta: espera tu respuesta',
      idle: 'Hilo en reposo',
      ok: 'Hilo terminado',
      error: 'Debugger: el hilo cayó',
      killed: 'Hilo detenido',
    },
    ticker: {
      running: 'Pulse: los hilos corren, uno por tarea.',
      waiting: 'Alerta: una ventana espera tu respuesta.',
      idle: 'Deskbar en calma. Sin hilos activos.',
      ok: 'Listo: la ventana cerró su hilo sin errores.',
      error: 'Debugger: un hilo falló. Revisa la ventana roja.',
      killed: 'Hilo detenido. La ventana queda en pausa.',
    },
    toolPrefix: { running: 'Hilo', ok: 'Listo', error: 'Debugger' },
  },
  mascotTexts: {
    'pestana-ventana': 'Una ventana con pestaña amarilla: las letras Be son sus ojos y los LED de abajo marcan el ritmo de los hilos.',
    'pestana-caja': 'La caja del escritorio, con dos columnas de LED que miden la carga: se enciende al trabajar y se apaga al detenerse.',
    'pestana-pila': 'Una pila de pestañas apiladas, una por hilo: se escalonan al trabajar y se desparraman si algo falla.',
  },
  backdrops: ['#d8d8d8', '#fafafa', '#bebebe'],
};

export default detail;
