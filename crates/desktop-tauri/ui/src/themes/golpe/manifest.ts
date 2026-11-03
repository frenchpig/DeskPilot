import type { ThemeManifest } from '../../lib/theme/types.ts';

const mascara = () => import('./Mascot.svelte');

const golpe: ThemeManifest = {
  id: 'golpe',
  order: 13,
  family: 'alma',
  name: 'Golpe de Teatro',
  tagline: 'Rojo, negro y blanco. Paneles cortados, letras de nota de rescate.',
  scheme: 'dark',
  window: 'opaque',
  motionProfile: 'steps',
  fonts: ['Anton', 'Archivo', 'JetBrains Mono', 'Abril Fatface', 'Special Elite', 'Bungee', 'Playfair Display', 'Rubik Mono One'],
  ramBudgetMiB: 130,
  mascot: 'golpe-mascara',
  mascots: [
    { kind: 'golpe-mascara', name: 'Máscara', text: 'Máscara de gato de la banda: se mueve entre cortes de papel.', load: mascara },
    { kind: 'golpe-tarjeta', name: 'Tarjeta de aviso', text: 'La «calling card» con antifaz: llega volando y se rompe si algo falla.', load: mascara },
    { kind: 'golpe-cuervo', name: 'Cuervo con antifaz', text: 'Cuervo negro de azotea: bate las alas mientras trabaja.', load: mascara },
  ],
  voice: {
    brand: 'golpe de teatro',
    prompt: '▶ ',
    assistant: 'Cómplice',
    user: '★',
    live: 'Ejecutando el golpe',
    idle: 'En el escondite',
    waiting: 'Tómate tu tiempo',
    titles: { agents: 'La banda', context: 'El plan', sessions: 'Escondites', swarm: 'Los cómplices' },
    moodLabels: { running: 'robando corazones', waiting: 'tómate tu tiempo', idle: 'en el escondite', ok: 'golpe limpio', error: 'nos descubrieron', killed: 'golpe abortado' },
    ticker: { running: 'Ejecutando el golpe…', waiting: 'Tómate tu tiempo', idle: 'Nadie sospecha nada', ok: 'Corazón robado', error: 'Alarma activada', killed: 'Plan abortado' },
    toolPrefix: { running: '▶ ', ok: '★ ', error: '✕ ' },
    decor: 'ransom',
  },
  swatch: ['#090707', '#dd0011', '#f9f8f5'],
  backdrops: ['#090707', '#22110f'],
};

export default golpe;
