/**
 * Vistas de serie del shell. Una feature las sustituye (o añade otras) declarando el mismo `id` en su `views.ts`.
 * Se cargan bajo demanda: ni el chat ni las demás entran en el JS inicial, y los módulos que solo necesitan los
 * títulos (comandos, paleta, pruebas) no arrastran los componentes.
 *
 * El chat es del shell. Uso, documentación y apariencia pertenecen a otras features y su archivo puede cambiar de
 * carpeta: se enlazan con `import.meta.glob` (si el archivo no existe, la vista de serie simplemente no se registra
 * y la feature aporta la suya).
 */
import BookOpenText from 'phosphor-svelte/lib/BookOpenText';
import ChartDonut from 'phosphor-svelte/lib/ChartDonut';
import ChatCircleText from 'phosphor-svelte/lib/ChatCircleText';
import Palette from 'phosphor-svelte/lib/Palette';
import type { Loader, ViewDef } from './registry.ts';

const optional = import.meta.glob<{ default: never }>([
  '/src/features/settings/UsageView.svelte',
  '/src/features/panels/UsageView.svelte',
  '/src/features/library/DocsView.svelte',
  '/src/features/settings/AppearanceView.svelte',
]);

/** Primer archivo existente de la lista, como cargador diferido. */
function firstExisting(...paths: string[]): Loader | undefined {
  const found = paths.find((p) => p in optional);
  return found ? (optional[found] as unknown as Loader) : undefined;
}

type MaybeLoaded = Omit<ViewDef, 'load'> & { load: Loader | undefined };

const SERIES: MaybeLoaded[] = [
  { id: 'usage', title: 'Uso', icon: ChartDonut, order: 20, load: firstExisting('/src/features/panels/UsageView.svelte', '/src/features/settings/UsageView.svelte') },
  { id: 'docs', title: 'Docs', icon: BookOpenText, order: 30, load: firstExisting('/src/features/library/DocsView.svelte'), command: false },
  { id: 'appearance', title: 'Apariencia', icon: Palette, order: 40, load: firstExisting('/src/features/settings/AppearanceView.svelte') },
];

export const BUILTIN_VIEWS: ViewDef[] = [
  { id: 'chat', title: 'Chat', icon: ChatCircleText, order: 10, load: () => import('../chat/ChatView.svelte'), sideLoad: () => import('../panels/SidePanel.svelte') },
  ...SERIES.flatMap((v): ViewDef[] => (v.load ? [{ ...v, load: v.load }] : [])),
];
