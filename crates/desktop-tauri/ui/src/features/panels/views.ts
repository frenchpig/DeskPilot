/**
 * Vistas que esta feature ofrece al shell (se descubre con `import.meta.glob('/src/features/*\/views.ts')`),
 * con la misma forma que `features/missions/views.ts`.
 *
 * - `usage`: vista de la zona central (`settings.view === 'usage'`). No tiene atajo propio, así que `key` va vacío.
 * - El panel lateral no es una vista de navegación: el shell lo monta como columna `side` con
 *   `import SidePanel from '../panels/SidePanel.svelte'` (ocupa `grid-area: side` y se pinta como `aside.side`; `panel_up`
 *   y `panel_down` cambian de pestaña). `SidePanel` monta sus propios diálogos de swarm y worktrees.
 */
import type { Component } from 'svelte';
import ChartDonut from 'phosphor-svelte/lib/ChartDonut';

/** Vista registrada por una feature (misma forma que la de misiones). */
export interface ViewEntry {
  id: string;
  label: string;
  /** Atajo configurable (`[keys]`) que la abre; vacío si no tiene. */
  key: string;
  icon: Component<{ size?: number; weight?: 'regular' | 'fill' | 'bold'; 'aria-hidden'?: 'true' }>;
  /** Carga diferida: la vista no entra en el JS inicial. */
  load: () => Promise<{ default: Component<any> }>;
}

export const views: ViewEntry[] = [{ id: 'usage', label: 'Uso', key: '', icon: ChartDonut as ViewEntry['icon'], load: () => import('./UsageView.svelte') }];
