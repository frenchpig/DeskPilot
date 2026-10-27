import type { Component } from 'svelte';
import BookOpenText from 'phosphor-svelte/lib/BookOpenText';

/** Vista que el shell puede mostrar en su zona central. */
export interface ViewEntry {
  id: string;
  title: string;
  icon: Component<any>;
  /** Carga diferida: la vista no entra en el JS inicial. */
  load: () => Promise<{ default: Component<any> }>;
}

/** Biblioteca: documentación (F1) y planes (F8) comparten vista con dos pestañas. */
export const views: ViewEntry[] = [{ id: 'docs', title: 'Biblioteca', icon: BookOpenText, load: () => import('./DocsView.svelte') }];
