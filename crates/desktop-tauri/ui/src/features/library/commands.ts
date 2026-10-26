import type { Command } from '../../lib/keys/registry.ts';
import { library, rt, sessions } from '../../lib/stores/index.ts';
import { goToView } from '../../lib/stores/nav.ts';

/** Documentación (F1) y planes (F8). */
export function commands(): Command[] {
  const open = (kind: 'docs' | 'plans') => (): void => {
    library.openKind = kind;
    library.setScope(sessions.active?.cwd);
    void (kind === 'docs' ? library.loadDocs(rt().ipc) : library.loadPlans(rt().ipc));
    void goToView('docs');
  };
  return [
    { id: 'library.docs', title: 'Abrir la documentación', group: 'Vista', key: 'docs', run: open('docs') },
    { id: 'library.plans', title: 'Abrir los planes', group: 'Vista', key: 'plans', run: open('plans') },
  ];
}
