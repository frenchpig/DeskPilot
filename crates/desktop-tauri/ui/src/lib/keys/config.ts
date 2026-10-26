/**
 * Sección `[keys]` del config. Espejo de `KeysCfg` en `src/config.rs` y de sus valores por defecto.
 * Los nombres de campo son también los nombres de comando (`Cmd` en `src/keys.rs`).
 */

/** Comandos con atajo propio, en el orden de `Keymap::from_cfg` (el orden decide los mensajes de error). */
export const CMD_NAMES = [
  'new_session', 'close_tab', 'next_tab', 'prev_tab', 'next_project', 'prev_project', 'toggle_tree', 'chat_mode',
  'theme', 'quit', 'interrupt', 'perm_allow', 'perm_deny', 'perm_mode', 'restart', 'model', 'plans', 'docs', 'swarm',
  'worktrees', 'paste_image', 'copy_last', 'search', 'select_mode', 'chat_up', 'chat_down', 'panel_up', 'panel_down',
  'settings', 'team_menu', 'missions', 'team_send', 'rename_session',
] as const;

export type CmdName = (typeof CMD_NAMES)[number];

export type KeysCfg = Record<CmdName, string> & { goto_tab_modifier: string };

/** Valores por defecto (`impl Default for KeysCfg`, `src/config.rs`). Evitan los atajos de Zellij. */
export const DEFAULT_KEYS: Readonly<KeysCfg> = Object.freeze({
  new_session: 'f2',
  close_tab: 'ctrl+w',
  next_tab: 'f6',
  prev_tab: 'f5',
  next_project: 'shift+f6',
  prev_project: 'shift+f5',
  toggle_tree: 'alt+p',
  chat_mode: 'f3',
  theme: 'alt+t',
  quit: 'f10',
  interrupt: 'ctrl+c',
  perm_allow: 'alt+y',
  perm_deny: 'alt+d',
  perm_mode: 'shift+tab',
  restart: 'f4',
  model: 'f7',
  plans: 'f8',
  docs: 'f1',
  swarm: 'f12',
  worktrees: 'alt+w',
  paste_image: 'alt+v',
  copy_last: 'alt+c',
  search: 'ctrl+f',
  select_mode: 'f9',
  chat_up: 'pageup',
  chat_down: 'pagedown',
  panel_up: 'alt+pageup',
  panel_down: 'alt+pagedown',
  settings: 'alt+s',
  team_menu: 'shift+f2',
  missions: 'alt+m',
  team_send: 'ctrl+shift+enter',
  rename_session: 'ctrl+r',
  goto_tab_modifier: 'alt',
});
