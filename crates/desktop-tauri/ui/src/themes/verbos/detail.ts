import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'steps',
  fonts: ['Jersey 15'],
  ramBudgetMiB: 150,
  voice: {
    brand: 'Agent Team',
    prompt: 'Decir: ',
    assistant: 'Loro',
    user: '»',
    live: 'Haciendo cosas…',
    idle: 'Sin hacer nada',
    waiting: '¿Y ahora qué?',
    titles: { agents: 'Personajes', context: 'Inventario', sessions: 'Escenas', swarm: 'En escena' },
    moodLabels: {
      running: 'Haciendo cosas…',
      waiting: '¿Y ahora qué?',
      idle: 'Sin hacer nada',
      ok: '¡Eso funcionó!',
      error: 'No puedo usar eso con eso',
      killed: 'Fin de la escena',
    },
    ticker: {
      running: 'Alguien camina por el muelle con prisa.',
      waiting: 'Silencio en el puerto. Te toca elegir un verbo.',
      idle: 'Sin hacer nada. La luna sigue en su sitio.',
      ok: 'Eso funcionó. Nadie sabe por qué.',
      error: 'No puedo usar eso con eso. Prueba otra cosa.',
      killed: 'Fin de la escena. Cae el telón.',
    },
    toolPrefix: { running: 'Usar', ok: 'Usé', error: 'No puedo usar' },
  },
  mascotTexts: {
    'verbos-loro': 'Un loro pirata de 20 píxeles: pasea por el escenario al trabajar, se rasca si no hay nada que hacer y levanta el ala si algo funciona.',
    'verbos-calavera': 'Una calavera parlanchina con pañuelo y pendiente: castañetea la mandíbula mientras trabaja y se queda boquiabierta al fallar.',
    'verbos-cangrejo': 'Un cangrejo de ojos saltones con sombrero de capitán: marcha de lado, chasquea las pinzas al acabar y encoge los ojos ante el error.',
  },
  backdrops: ['#030306', '#100f2e', '#10104a'],
};

export default detail;
