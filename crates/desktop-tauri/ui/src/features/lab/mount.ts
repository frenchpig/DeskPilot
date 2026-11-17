import { mount } from 'svelte';
import DevLab from './DevLab.svelte';

/** Monta el Laboratorio visual en su propio nodo, fuera del árbol de la app (no hereda layout ni piel). */
export function mountLab(): void {
  const host = document.createElement('div');
  host.dataset.lab = '';
  document.body.append(host);
  mount(DevLab, { target: host });
}
