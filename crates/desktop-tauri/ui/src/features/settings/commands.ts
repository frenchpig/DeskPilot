import { MOTION_LEVELS, type MotionLevel } from '../../lib/motion/engine.ts';
import type { Command } from '../../lib/keys/registry.ts';
import { goToView } from '../../lib/stores/nav.ts';
import { prefs } from '../../lib/stores/index.ts';
import { THEMES, SKIN_ORDER, type SkinId } from '../../lib/theme/registry.ts';
import { soon } from '../../lib/stores/soon.ts';

const MOTION_TITLES: Record<MotionLevel, string> = { full: 'Movimiento completo', subtle: 'Movimiento sutil', none: 'Sin movimiento' };

/** Apariencia, ajustes y salida. */
export function commands(): Command[] {
  const skins: Command[] = THEMES.map((t) => ({
    id: `skin.${t.id}`, title: `Piel ${t.name}`, group: 'Piel', run: () => prefs.setSkin(t.id as SkinId),
  }));
  const motion: Command[] = MOTION_LEVELS.map((m) => ({
    id: `motion.${m}`, title: MOTION_TITLES[m], group: 'Movimiento', run: () => prefs.setMotion(m),
  }));
  return [
    ...skins,
    ...motion,
    { id: 'skin.next', title: 'Siguiente piel', group: 'Piel', key: 'theme', run: () => prefs.setSkin(SKIN_ORDER[(SKIN_ORDER.indexOf(prefs.skin) + 1) % SKIN_ORDER.length]) },
    { id: 'settings.open', title: 'Abrir los ajustes de apariencia', group: 'Vista', key: 'settings', run: () => void goToView('appearance') },
    { id: 'app.quit', title: 'Salir', group: 'Sesión', key: 'quit', run: soon('Salir de la aplicación', '3') },
  ];
}
