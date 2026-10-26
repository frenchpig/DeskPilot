import type { Command } from '../../lib/keys/registry.ts';
import { MockIpc } from '../../lib/ipc/mock.ts';
import { palette, rt } from '../../lib/stores/index.ts';

/** Paleta: solo el comando de la maqueta que reinicia la conversación de ejemplo. */
export function commands(): Command[] {
  return [
    {
      id: 'demo.reset', title: 'Reiniciar la conversación de ejemplo', group: 'Sesión',
      run: () => {
        const { ipc } = rt();
        if (!(ipc instanceof MockIpc)) return false;
        ipc.reset();
        palette.say('Conversación de ejemplo reiniciada.');
      },
    },
  ];
}
