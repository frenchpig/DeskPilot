import type { Component } from 'svelte';
import AppearanceView from './AppearanceView.svelte';
import { APPEARANCE_VIEW, SETTINGS_VIEW, STARTUP_VIEW } from './ids.ts';
import SettingsView from './SettingsView.svelte';
import StartupView from './StartupView.svelte';

/** Vista que el shell puede mostrar en su zona central. */
export interface ViewEntry {
  id: string;
  title: string;
  component: Component;
}

/** Vistas de ajustes: Alt+S abre los ajustes del servicio, Alt+T la apariencia y la instalación sale de la paleta. */
export const views: ViewEntry[] = [
  { id: SETTINGS_VIEW, title: 'Ajustes', component: SettingsView },
  { id: APPEARANCE_VIEW, title: 'Apariencia', component: AppearanceView },
  { id: STARTUP_VIEW, title: 'Instalación', component: StartupView },
];
