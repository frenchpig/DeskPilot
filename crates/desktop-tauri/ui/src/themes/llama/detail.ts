import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'steps',
  fonts: ['Rajdhani', 'VT323', 'DSEG7 Classic'],
  ramBudgetMiB: 125,
  voice: {
    brand: "llama '99",
    prompt: '» ',
    assistant: 'Llama',
    user: '»',
    live: 'Reproduciendo',
    idle: 'Parada',
    waiting: 'Pausa: espero tu orden',
    titles: { agents: 'Pista en curso', context: 'Nivel de entrada', sessions: 'Lista de reproducción', swarm: 'Pistas en paralelo' },
    moodLabels: {
      running: 'REPRO',
      waiting: 'PAUSA',
      idle: 'PARADA',
      ok: 'FIN',
      error: 'ERROR',
      killed: 'EXPULSADO',
    },
    ticker: {
      running: '>> REPRODUCIENDO · lanzando pistas en paralelo · 44.1 kHz ESTÉREO',
      waiting: '|| PAUSA · esperando tu visto bueno para seguir',
      idle: '■ PARADA · lista de reproducción en espera de orden',
      ok: '** FIN DE LISTA · todas las pistas terminaron sin errores',
      error: '!! ERROR · se perdió la señal, reintentando',
      killed: '■ EXPULSADO · la sesión se detuvo, saca el disco',
    },
    toolPrefix: { running: '>>', ok: '**', error: '!!' },
  },
  mascotTexts: {
    'llama-llama': 'La llama rumia con cara de pocos amigos, marca el ritmo ante un espectro de barras, se agacha en PAUSA y escupe cuando algo falla.',
    'llama-disco': 'Un CD con cara: gira mientras suena, se queda quieto con un cartel de pausa y se parte con una grieta si el enlace falla.',
    'llama-auriculares': 'Unos auriculares que escuchan: sus pupilas se vuelven ecualizador al trabajar, se cierran en pausa y se desconectan del cable al fallar.',
  },
  backdrops: ['#023e40', '#002d30'],
};

export default detail;
