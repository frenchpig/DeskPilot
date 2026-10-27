/** Id de la entrada «Instalación» del menú de ajustes (no es una sección del catálogo). */
export const INSTALL_SECTION = 'install';

/** Estado de navegación de la vista de ajustes que comparten la vista y sus comandos. */
class SettingsUi {
  /** Sección abierta: un id del catálogo o `INSTALL_SECTION`. */
  section = $state('sessions');
}

export const settingsUi = new SettingsUi();
