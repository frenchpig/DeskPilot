import type { ThemeDetail } from '../../lib/theme/types.ts';

const detail: ThemeDetail = {
  motionProfile: 'soft-spring',
  fonts: ['Courier Prime', 'Space Mono', 'Caveat'],
  ramBudgetMiB: 140,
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
  mascotTexts: {
    'bitacora-malvavisco': 'Se tuesta en su palo junto a la fogata.',
    'bitacora-sonda': 'Sonda exploradora con lente que escanea el rumor.',
    'bitacora-fogata': 'La fogata del campamento: arde con el trabajo.',
  },
  backdrops: ['#080717', '#111125', '#1c0f32', '#04142b'],
};

export default detail;
