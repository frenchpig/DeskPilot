import { app, type View } from '../../lib/app.svelte.ts';
import { MOTION_LEVELS, type MotionLevel } from '../../lib/motion/engine.ts';
import { prefs } from '../../lib/theme/prefs.svelte.ts';
import { THEMES } from '../../lib/theme/registry.ts';

export interface Command {
  id: string;
  title: string;
  group: 'Vista' | 'Piel' | 'Movimiento' | 'Sesión';
  run: () => void;
}

const VIEW_TITLES: Record<View, string> = { chat: 'Ir al chat', usage: 'Ir a uso', appearance: 'Ir a apariencia' };
const MOTION_TITLES: Record<MotionLevel, string> = { full: 'Movimiento completo', subtle: 'Movimiento sutil', none: 'Sin movimiento' };

/**
 * Comandos de la paleta. En producción cada `features/*` aporta su `commands.ts`
 * y la paleta los reúne; en la maqueta están todos aquí.
 *
 * @returns lista de comandos con su acción.
 */
export function buildCommands(): Command[] {
  const views = (Object.keys(VIEW_TITLES) as View[]).map((v) => ({
    id: `view.${v}`, title: VIEW_TITLES[v], group: 'Vista' as const, run: () => void prefs.switchView(() => (app.view = v)),
  }));
  const skins = THEMES.map((t) => ({
    id: `skin.${t.id}`, title: `Piel ${t.name}`, group: 'Piel' as const, run: () => prefs.setSkin(t.id as typeof prefs.skin),
  }));
  const motion = MOTION_LEVELS.map((m) => ({
    id: `motion.${m}`, title: MOTION_TITLES[m], group: 'Movimiento' as const, run: () => prefs.setMotion(m),
  }));
  const session: Command[] = [
    { id: 'side.toggle', title: 'Mostrar u ocultar el panel lateral', group: 'Sesión', run: () => (app.sideOpen = !app.sideOpen) },
    { id: 'demo.reset', title: 'Reiniciar la conversación de ejemplo', group: 'Sesión', run: () => app.reset() },
  ];
  return [...views, ...skins, ...motion, ...session];
}

/**
 * Filtra comandos por texto sin distinguir mayúsculas ni tildes.
 *
 * @param commands lista completa.
 * @param query texto escrito; vacío devuelve todo.
 * @returns comandos cuyo título o grupo contienen cada palabra de la consulta.
 */
export function filterCommands(commands: Command[], query: string): Command[] {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return commands;
  return commands.filter((c) => {
    const hay = fold(`${c.group} ${c.title}`);
    return words.every((w) => hay.includes(w));
  });
}
