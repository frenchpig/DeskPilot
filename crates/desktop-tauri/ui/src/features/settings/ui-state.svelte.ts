/** Id de la entrada «Instalación» del menú de ajustes (no es una sección del catálogo). */
export const INSTALL_SECTION = 'install';
/** Id de la entrada «Permisos» del menú de ajustes (reglas de los agentes, fuera del catálogo). */
export const PERMISSIONS_SECTION = 'permissions';

/** Estado de navegación de la vista de ajustes que comparten la vista y sus comandos. */
class SettingsUi {
  /** Sección abierta: un id del catálogo, `PERMISSIONS_SECTION` o `INSTALL_SECTION`. */
  section = $state('sessions');
}

export const settingsUi = new SettingsUi();
