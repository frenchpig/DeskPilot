import type { Component } from 'svelte';
import Gear from 'phosphor-svelte/lib/Gear';
import Palette from 'phosphor-svelte/lib/Palette';
import { APPEARANCE_VIEW, SETTINGS_VIEW, STARTUP_VIEW } from './ids.ts';

/** Vista que el shell puede mostrar en su zona central. */
export interface ViewEntry {
  id: string;
  title: string;
  /** Icono de la navegación (la instalación solo se abre por paleta y no lo necesita). */
  icon?: Component<any>;
  /** Carga diferida: la vista no entra en el JS inicial. */
  load: () => Promise<{ default: Component<any> }>;
}

/** Vistas de ajustes: Alt+S abre los ajustes del servicio, Alt+T la apariencia y la instalación sale de la paleta. */
export const views: ViewEntry[] = [
  { id: SETTINGS_VIEW, title: 'Ajustes', icon: Gear, load: () => import('./SettingsView.svelte') },
  { id: APPEARANCE_VIEW, title: 'Apariencia', icon: Palette, load: () => import('./AppearanceView.svelte') },
  { id: STARTUP_VIEW, title: 'Instalación', load: () => import('./StartupView.svelte') },
];
