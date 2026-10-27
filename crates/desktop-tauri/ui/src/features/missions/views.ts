import type { Component } from 'svelte';
import ListChecks from 'phosphor-svelte/lib/ListChecks';

/** Vista registrada por una feature: el shell reúne los `views.ts` de todas las features con `import.meta.glob`. */
export interface ViewEntry {
  /** Identificador de la vista (el mismo que usa la navegación). */
  id: string;
  /** Texto del botón de navegación. */
  label: string;
  /** Atajo configurable (`[keys]`) que la abre. */
  key: string;
  icon: Component<{ size?: number; weight?: 'regular' | 'fill' | 'bold'; 'aria-hidden'?: 'true' }>;
  /** Carga diferida: la vista no entra en el JS inicial. */
  load: () => Promise<{ default: Component<any> }>;
}

export const views: ViewEntry[] = [{ id: 'missions', label: 'Misiones', key: 'missions', icon: ListChecks, load: () => import('./MissionsView.svelte') }];
