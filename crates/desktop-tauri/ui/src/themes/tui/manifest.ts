import '@fontsource-variable/jetbrains-mono/wght.css';
import type { ThemeManifest } from '../../lib/theme/types.ts';

const ascii = () => import('../../features/shell/AsciiMascot.svelte');

const tui: ThemeManifest = {
  id: 'tui',
  order: 1,
  family: 'clasica',
  name: 'TUI simulada',
  tagline: 'Rejilla de celdas, líneas finas y cursor de bloque.',
  scheme: 'dark',
  window: 'opaque',
  motionProfile: 'steps',
  fonts: ['Cascadia Mono', 'JetBrains Mono'],
  ramBudgetMiB: 120,
  mascot: 'robot',
  mascots: [
    { kind: 'robot', name: 'Robot', text: 'El robot de siempre, con teclado.', load: ascii },
    { kind: 'owl', name: 'Búho', text: 'Gira la cabeza y parpadea.', load: ascii },
    { kind: 'cassette', name: 'Casete', text: 'Las bobinas giran mientras trabaja.', load: ascii },
  ],
  voice: {
    brand: '▓▒░ AGENT://TEAM ░▒▓',
    prompt: 'root@orquestador:~$ ',
    assistant: '◀ orquestador ::',
    user: '❯',
    live: '[ACTIVO]',
    idle: '[REPOSO]',
    waiting: '[ESPERA]',
  },
  swatch: ['#070b09', '#d3efe2', '#00ff9c'],
};

export default tui;
