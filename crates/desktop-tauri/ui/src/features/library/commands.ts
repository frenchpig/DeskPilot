import type { Command } from '../../lib/keys/registry.ts';
import { library } from '../../lib/stores/index.ts';
import type { LibraryKind } from '../../lib/stores/library.svelte.ts';
import { goToView } from '../../lib/stores/nav.ts';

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
  ];
}
