import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const expediente: ThemeManifest = {
  id: 'expediente',
  order: 10,
  family: 'alma',
  name: 'Expediente',
  tagline: 'Un detective cansado y sus voces interiores. Cada tirada, un dado.',
  scheme: 'dark',
  window: 'opaque',
  motionProfile: 'steps',
  fonts: ['Playfair Display', 'Newsreader', 'Courier Prime'],
  ramBudgetMiB: 150,
  mascot: 'expediente-corbata',
  mascots: [
    { kind: 'expediente-corbata', name: 'Corbata', text: 'La corbata del detective: se afloja al trabajar, fuma esperando y se endereza al cerrar el caso.', load: figure },
    { kind: 'expediente-dado', name: 'Dado', text: 'Un dado de habilidad con cara: rueda en cada tirada y cae de lado cuando el check falla.', load: figure },
    { kind: 'expediente-placa', name: 'Placa', text: 'Placa de policía con un ojo que no duerme: escudriña, duda y se nubla ante el error.', load: figure },
  ],
  voice: {
    brand: 'Expediente 0214',
    prompt: '— ',
    assistant: 'Narrador',
    user: '¶',
    live: 'Atando cabos',
    idle: 'En reposo, sin pistas',
    waiting: 'Fumando, a la espera de tu palabra',
    titles: { agents: 'Voces interiores', context: 'Capacidad mental', sessions: 'Casos', swarm: 'Coro de voces' },
    moodLabels: {
      running: 'Atando cabos',
      waiting: 'A la espera de tu palabra',
      idle: 'Sin pistas',
      ok: 'Caso cerrado',
      error: 'Check fallido',
      killed: 'Expediente archivado',
    },
    ticker: {
      running: 'Una voz susurra: sigue el rastro.',
      waiting: 'El humo sube. Alguien tiene que decidir.',
      idle: 'Nada en el tablero. Silencio de comisaría.',
      ok: 'Éxito. Las piezas encajan.',
      error: 'Tirada fallida. Algo se rompió en la cadena.',
      killed: 'Interrumpido. El caso queda abierto.',
    },
    toolPrefix: { running: 'Tirada', ok: 'Éxito', error: 'Check fallido' },
  },
  swatch: ['#08131c', '#e8b048', '#c74b43'],
  backdrops: ['#08131c', '#272217', '#05262e'],
};

export default expediente;
