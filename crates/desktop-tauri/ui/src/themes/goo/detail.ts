import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'soft-spring',
  fonts: ['Michroma', 'Figtree', 'JetBrains Mono'],
  ramBudgetMiB: 120,
  voice: {
    brand: 'taller goo',
    prompt: '◦ ',
    assistant: 'Gota',
    user: '◦',
    live: 'Amasando…',
    idle: 'Pulida, en reposo',
    waiting: 'Suspendida: espera tu gesto',
    titles: { agents: 'Esferas', context: 'Nivel', sessions: 'Taller', swarm: 'Lentes' },
    moodLabels: {
      running: 'Amasando',
      waiting: 'Suspendida',
      idle: 'Pulida',
      ok: 'Asentada',
      error: 'Quebrada',
      killed: 'Enfriada',
    },
    ticker: {
      running: 'Amasando la esfera: la forma cambia mientras trabajo.',
      waiting: 'Suspendida en el aire. Espera tu gesto.',
      idle: 'Esfera pulida en reposo.',
      ok: 'Forma asentada, brillo intacto.',
      error: 'La esfera se quebró: asoma la arcilla bajo el cromo.',
      killed: 'Enfriada: el mercurio dejó de moverse.',
    },
    toolPrefix: { running: '◦', ok: '●', error: '✕' },
  },
  mascotTexts: {
    'goo-gota': 'Una gota de mercurio: se amasa mientras trabaja, brota gotitas con cada subagente, levita al esperar y se resquebraja al fallar.',
    'goo-perilla': 'Una perilla de cromo estriada: gira su marca al trabajar, queda a medio giro esperando y vuelve al cero al terminar.',
    'goo-mojon': 'Un mojón de tres guijarros pulidos: el de arriba rueda al trabajar, se equilibra esperando y se derrumba al error.',
  },
  backdrops: ['#08080b', '#101015'],
};

export default detail;
