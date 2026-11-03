import type { ThemeManifest } from '../../lib/theme/types.ts';

const aero: ThemeManifest = {
  id: 'aero',
  order: 3,
  family: 'clasica',
  name: 'Frutiger Aero',
  tagline: 'Cielo y agua, brillos de cristal y burbujas.',
  scheme: 'light',
  window: 'opaque',
  mascot: 'drop',
  mascots: [
    { kind: 'monitor', name: 'Monitor CRT', load: () => import('../../features/shell/MonitorMascot.svelte') },
    { kind: 'clip', name: 'Pinza asistente', narrates: true, load: () => import('../../features/shell/ClipMascot.svelte') },
    { kind: 'drop', name: 'Gota', load: () => import('../../features/shell/AeroMascot.svelte') },
  ],
  swatch: ['#a9dcf5', '#082640', '#4fc3f0'],
  effects: () => import('./effects.ts'),
};

export default aero;
