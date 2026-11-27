/**
 * Menús y teclas F de Turbo Azul. Es solo datos y funciones puras: los comandos reales los reúne `deskbar.ts` con el
 * registro de la aplicación, así que cada entrada ejecuta lo mismo que la paleta o el atajo.
 */

/** Un menú de la barra superior: su rótulo, la letra resaltada y los comandos que agrupa (por id del registro). */
export interface MenuSpec {
  id: string;
  label: string;
  /** Posición de la letra de acceso resaltada en rojo dentro de `label`. */
  hot: number;
  commands: readonly string[];
}

/** Menús del IDE (`MENUS` del prototipo) sobre los comandos de la aplicación; los ids que no existan se omiten. */
export const MENUS: readonly MenuSpec[] = [
  { id: 'sistema', label: '≡', hot: -1, commands: ['settings.open', 'config.open', 'config.permissions', 'skin.next', 'ui.reload', 'app.quit'] },
  { id: 'archivo', label: 'Archivo', hot: 0, commands: ['tab.new', 'project.open', 'project.add', 'project.github', 'tab.rename', 'tab.close', 'chat.export'] },
  { id: 'editar', label: 'Editar', hot: 0, commands: ['chat.copy', 'chat.paste', 'chat.search', 'chat.select'] },
  { id: 'ejecutar', label: 'Ejecutar', hot: 2, commands: ['chat.interrupt', 'chat.allow', 'chat.deny', 'chat.mode', 'chat.model', 'chat.compact', 'chat.restart'] },
  { id: 'agentes', label: 'Agentes', hot: 2, commands: ['missions.open', 'team.menu', 'swarm.open', 'worktrees.open', 'analysis.open', 'macro.edit'] },
  { id: 'ventana', label: 'Ventana', hot: 0, commands: ['view.chat', 'view.conversations', 'view.usage', 'view.missions', 'view.docs', 'tree.toggle', 'side.toggle', 'chat.layout', 'chat.terminal', 'tab.prev', 'tab.next'] },
  { id: 'ayuda', label: 'Ayuda', hot: 1, commands: ['library.docs', 'library.plans', 'library.graph'] },
];

/** Una tecla F de la barra inferior: la tecla, su rótulo corto y el comando que dispara. */
export interface FKeySpec {
  key: string;
  label: string;
  command: string;
}

/** Las diez teclas F de la aplicación, con los atajos por defecto de `[keys]` (F1 docs … F10 salir). */
export const FKEYS: readonly FKeySpec[] = [
  { key: 'F1', label: 'Docs', command: 'library.docs' },
  { key: 'F2', label: 'Nueva', command: 'tab.new' },
  { key: 'F3', label: 'Marcos', command: 'chat.layout' },
  { key: 'F4', label: 'Retomar', command: 'chat.restart' },
  { key: 'F5', label: '◄Pest', command: 'tab.prev' },
  { key: 'F6', label: 'Pest►', command: 'tab.next' },
  { key: 'F7', label: 'Modelo', command: 'chat.model' },
  { key: 'F8', label: 'Planes', command: 'library.plans' },
  { key: 'F9', label: 'Selec', command: 'chat.select' },
  { key: 'F10', label: 'Salir', command: 'app.quit' },
];

/** Etiqueta del estado de la sesión en el chip de la barra («TRABAJANDO 3:12»), por `data-mood` de la raíz. */
export const MOOD_CHIP: Readonly<Record<string, string>> = {
  running: 'TRABAJANDO',
  waiting: 'ESPERANDO',
  idle: 'LISTO',
  ok: 'TERMINADO',
  error: 'ERROR',
  killed: 'DETENIDO',
};

/**
 * Da forma legible a un atajo del config.
 *
 * @param spec atajo como lo guarda `[keys]` (`f2`, `ctrl+w`, `alt+pageup`).
 * @returns el atajo para mostrar (`F2`, `Ctrl+W`, `Alt+PgUp`); vacío si no hay.
 */
export function keyLabel(spec: string | undefined): string {
  if (!spec) return '';
  return spec
    .split('+')
    .map((p) => {
      if (/^f\d+$/.test(p)) return p.toUpperCase();
      if (p === 'pageup') return 'PgUp';
      if (p === 'pagedown') return 'PgDn';
      if (p === 'enter') return 'Intro';
      return p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1);
    })
    .join('+');
}

/**
 * Formatea el tiempo que lleva la sesión en el estado actual como `m:ss`.
 *
 * @param ms milisegundos transcurridos (los negativos cuentan como 0).
 * @returns el cronómetro, p. ej. `3:12`.
 */
export function stopwatch(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Parte un rótulo en antes / letra de acceso / después para resaltar la letra.
 *
 * @param label texto del menú.
 * @param hot posición de la letra; fuera de rango o negativa no resalta nada.
 * @returns las tres partes (la del medio vacía si no hay letra).
 */
export function splitHot(label: string, hot: number): [string, string, string] {
  if (hot < 0 || hot >= label.length) return [label, '', ''];
  return [label.slice(0, hot), label[hot], label.slice(hot + 1)];
}
