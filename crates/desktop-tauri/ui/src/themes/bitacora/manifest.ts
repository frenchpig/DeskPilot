import type { ThemeManifest } from '../../lib/theme/types.ts';

const figure = () => import('./Mascot.svelte');

const bitacora: ThemeManifest = {
  id: 'bitacora',
  order: 11,
  family: 'alma',
  name: 'Bitácora',
  tagline: 'Ship Log de exploradores: rumores conectados, papel, madera y noche estelar.',
  scheme: 'dark',
  window: 'opaque',
  motionProfile: 'soft-spring',
  fonts: ['Courier Prime', 'Space Mono', 'Caveat'],
  ramBudgetMiB: 140,
  mascot: 'bitacora-malvavisco',
  mascots: [
    { kind: 'bitacora-malvavisco', name: 'Malvavisco', text: 'Se tuesta en su palo junto a la fogata.', load: figure },
    { kind: 'bitacora-sonda', name: 'Sonda', text: 'Sonda exploradora con lente que escanea el rumor.', load: figure },
    { kind: 'bitacora-fogata', name: 'Fogata', text: 'La fogata del campamento: arde con el trabajo.', load: figure },
  ],
  voice: {
    brand: 'Bitácora del campamento',
    prompt: '▸ ',
    assistant: 'Explorador',
    user: '»',
    live: 'Siguiendo el rumor',
    idle: 'En el campamento',
    waiting: 'El bucle espera (22 min)',
    titles: { agents: 'Rumores', context: 'Brújula', sessions: 'Rumores', swarm: 'Constelación' },
    moodLabels: { running: 'Explorando', waiting: 'Bucle en espera', idle: 'En la fogata', ok: 'Rumor cerrado', error: 'Supernova', killed: 'Sonda apagada' },
    ticker: { running: 'Siguiendo el rumor…', waiting: 'El bucle de 22 min sigue corriendo', idle: 'Todo en calma junto al fuego', ok: 'Nueva entrada en la bitácora', error: 'El sol se fue en supernova', killed: 'Expedición detenida' },
    toolPrefix: { running: '↳', ok: '✓', error: '✺' },
  },
  swatch: ['#080717', '#ff9d36', '#faca4b'],
  backdrops: ['#080717', '#111125', '#1c0f32', '#04142b'],
};

export default bitacora;
