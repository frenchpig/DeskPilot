import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'steps',
  fonts: ['IBM Plex Mono'],
  ramBudgetMiB: 110,
  voice: {
    brand: 'Turbo Agent 7.0',
    prompt: 'C:\\equipo> ',
    assistant: 'Turbo',
    user: '>',
    live: 'Compilando…',
    idle: 'Listo',
    waiting: 'Esperando tecla…',
    titles: { agents: 'Ventana activa', context: 'Memoria', sessions: 'Explorador', swarm: 'Ventanas' },
    moodLabels: {
      running: 'Compilando…',
      waiting: 'Esperando tecla…',
      idle: 'Listo',
      ok: 'Éxito: pulse una tecla',
      error: 'Error 42: sin enlace',
      killed: 'Programa detenido',
    },
    ticker: {
      running: 'Compilando… 1 archivo en la cola. No apague el equipo.',
      waiting: 'Esperando tecla. Pulse cualquier tecla para continuar.',
      idle: 'Listo. 640 KB de memoria convencional libres.',
      ok: 'Éxito: compilación terminada sin errores ni avisos.',
      error: 'Error 42: no se encuentra el servicio. Pulse Esc.',
      killed: 'Programa detenido. Ctrl+Pausa interrumpió la ejecución.',
    },
    toolPrefix: { running: 'Compilando', ok: 'Compilado', error: 'Error 42' },
  },
  mascotTexts: {
    'turbo-bicho': 'El bicho del depurador: sus patas marchan al compilar, mira de lado esperando una tecla y salta al terminar. En el error se hunde con la cinta roja.',
    'turbo-dialogo': 'Un diálogo de Turbo Vision con cara: su barra de progreso avanza al trabajar, el botón parpadea esperando tu respuesta y la barra de título se tiñe de verde o de rojo.',
    'turbo-cursor': 'El cursor de bloque del editor: el texto se escribe a su paso al compilar, parpadea lento esperando tecla y se desploma cuando falla.',
  },
  backdrops: ['#0000aa'],
};

export default detail;
