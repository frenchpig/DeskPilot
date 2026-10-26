import type { Command } from '../../lib/keys/registry.ts';
import { MOTION_LEVELS, type MotionLevel } from '../../lib/motion/engine.ts';
import { prefs } from '../../lib/stores/index.ts';
import { goToView } from '../../lib/stores/nav.ts';
import type { View } from '../../lib/stores/settings.svelte.ts';
import { SKIN_ORDER, THEMES, type SkinId } from '../../lib/theme/registry.ts';
import { soon } from '../../lib/stores/soon.ts';
import { SIZES, SIZE_COPY } from './appearance.ts';
import { sizePref } from './appearance.svelte.ts';
import { SETTINGS_VIEW } from './ids.ts';
import { INSTALL_SECTION, settingsUi } from './ui-state.svelte.ts';

const MOTION_TITLES: Record<MotionLevel, string> = { full: 'Movimiento completo', subtle: 'Movimiento sutil', none: 'Sin movimiento' };

/**
 * Apariencia, ajustes e instalación.
 *
 * `settings.open` conserva su id histórico y abre la apariencia (Alt+T, `[keys] theme`); los ajustes del
 * servicio (Alt+S, `[keys] settings`) son `config.open`.
 */
export function commands(): Command[] {
  const skins: Command[] = THEMES.map((t) => ({
    id: `skin.${t.id}`, title: `Piel ${t.name}`, group: 'Piel', run: () => prefs.setSkin(t.id as SkinId),
  }));
  const motion: Command[] = MOTION_LEVELS.map((m) => ({
    id: `motion.${m}`, title: MOTION_TITLES[m], group: 'Movimiento', run: () => prefs.setMotion(m),
  }));
  const sizes: Command[] = SIZES.map((s) => ({
    id: `size.${s}`, title: `Tamaño ${SIZE_COPY[s].name.toLowerCase()}`, group: 'Tamaño', run: () => sizePref.set(s),
  }));
  return [
    ...skins,
    ...motion,
    ...sizes,
    { id: 'skin.next', title: 'Siguiente piel', group: 'Piel', run: () => prefs.setSkin(SKIN_ORDER[(SKIN_ORDER.indexOf(prefs.skin) + 1) % SKIN_ORDER.length]) },
    { id: 'settings.open', title: 'Abrir la apariencia', group: 'Vista', key: 'theme', run: () => void goToView('appearance') },
    { id: 'config.open', title: 'Abrir los ajustes', group: 'Vista', key: 'settings', run: () => void goToView(SETTINGS_VIEW as View) },
    {
      id: 'config.install', title: 'Verificar la instalación', group: 'Vista',
      run: () => {
        settingsUi.section = INSTALL_SECTION;
        void goToView(SETTINGS_VIEW as View);
      },
    },
    { id: 'app.quit', title: 'Salir', group: 'Sesión', key: 'quit', run: soon('Salir de la aplicación', '3') },
  ];
}
