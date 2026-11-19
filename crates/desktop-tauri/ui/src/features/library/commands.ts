import type { Command } from '../../lib/keys/registry.ts';
import { library, palette, rt, sessions } from '../../lib/stores/index.ts';
import type { LibraryKind } from '../../lib/stores/library.svelte.ts';
import { goToView } from '../../lib/stores/nav.ts';
import { openGraph } from './docs.ts';

/** Abre el grafo de graphify del proyecto visible y avisa del resultado en la paleta. */
async function showGraph(): Promise<void> {
  const outcome = await openGraph(rt().ipc, sessions.active?.cwd ?? null);
  palette.say(outcome.ok ? 'Grafo abierto en el navegador.' : outcome.message);
}

/** Documentación (F1) y planes (F8): una sola vista, Biblioteca, con dos pestañas que cargan lo suyo al montarse. */
export function commands(): Command[] {
  const open = (kind: LibraryKind) => (): void => {
    if (library.openKind !== kind) {
      library.openKind = kind;
      library.openPath = null;
    }
    void goToView('docs');
  };
  return [
    { id: 'library.docs', title: 'Abrir la documentación', group: 'Vista', key: 'docs', run: open('docs') },
    { id: 'library.plans', title: 'Abrir los planes', group: 'Vista', key: 'plans', run: open('plans') },
    { id: 'library.graph', title: 'Abrir el grafo de código (graphify)', group: 'Vista', run: showGraph },
  ];
}
