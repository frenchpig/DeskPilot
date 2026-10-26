import type { Component } from 'svelte';
import DocsView from './DocsView.svelte';

/** Vista que el shell puede mostrar en su zona central. */
export interface ViewEntry {
  id: string;
  title: string;
  component: Component;
}

/** Biblioteca: documentación (F1) y planes (F8) comparten vista con dos pestañas. */
export const views: ViewEntry[] = [{ id: 'docs', title: 'Biblioteca', component: DocsView }];
